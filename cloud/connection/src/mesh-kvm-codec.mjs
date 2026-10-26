import {createHash} from 'node:crypto';
import sharp from 'sharp';

// A protocol codec, not an authorization path. Deliberately not registered as
// an MCP tool: MeshCentral's desktop stream does not enforce the Personal
// Commands Stop and Private controls while AgentRuntime is unavailable.
const fail=code=>Object.assign(Error(code),{code});
const MAX_PACKET_BYTES=2*1024*1024;
const MAX_PIXELS=3840*2160;
const MAX_PENDING_TILES=64;
const MAX_PENDING_BYTES=4*1024*1024;
const MAX_SNAPSHOT_BYTES=2*1024*1024;
const JPEG_START=Buffer.from([0xff,0xd8]);
const JPEG_END=Buffer.from([0xff,0xd9]);

function packet(buffer){
 if(buffer.length<4)return null;
 const outerCommand=buffer.readUInt16BE(0),outerSize=buffer.readUInt16BE(2);
 let size=outerSize,offset=0,command=outerCommand;
 if(outerCommand===27){
  if(outerSize!==8)throw fail('MESH_KVM_PACKET_INVALID');
  if(buffer.length<8)return null;
  // MeshCentral's jumbo wrapper carries a 32-bit embedded packet size.
  size=buffer.readUInt32BE(4);offset=8;
  if(size<4||size>MAX_PACKET_BYTES)throw fail('MESH_KVM_PACKET_INVALID');
  if(buffer.length<offset+4)return null;
  command=buffer.readUInt16BE(offset);
 }else if(size<4||size>MAX_PACKET_BYTES)throw fail('MESH_KVM_PACKET_INVALID');
 if(buffer.length<offset+size)return null;
 const extra=buffer.subarray(offset+size);
 // Agent packets may be padded to an eight-byte boundary. This decoder
 // accepts only one packet per WebSocket message and only zero padding.
 if(extra.length>7||extra.some(byte=>byte!==0))throw fail('MESH_KVM_PACKET_TRAILING_DATA');
 const body=buffer.subarray(offset,offset+size);
 if(command===7){
  if(body.length!==8)throw fail('MESH_KVM_SIZE_INVALID');
  const width=body.readUInt16BE(4),height=body.readUInt16BE(6);
  if(!width||!height||width*height>MAX_PIXELS)throw fail('MESH_KVM_SIZE_INVALID');
  return {type:'size',width,height};
 }
 if(command===3){
  if(body.length<12)throw fail('MESH_KVM_TILE_INVALID');
  const x=body.readUInt16BE(4),y=body.readUInt16BE(6),jpeg=Buffer.from(body.subarray(8));
  if(!jpeg.subarray(0,2).equals(JPEG_START)||!jpeg.subarray(-2).equals(JPEG_END))throw fail('MESH_KVM_TILE_INVALID');
  return {type:'tile',x,y,jpeg};
 }
 // Other status/control messages must never be interpreted as image data.
 return {type:'ignored',command};
}

export class MeshKvmPacketDecoder {
 constructor(){this.pending=Buffer.alloc(0);}
 push(message){
  if(!Buffer.isBuffer(message)||!message.length||message.length>MAX_PACKET_BYTES+16)throw fail('MESH_KVM_PACKET_INVALID');
  if(this.pending.length+message.length>MAX_PACKET_BYTES+16){this.pending=Buffer.alloc(0);throw fail('MESH_KVM_PACKET_TOO_LARGE');}
  this.pending=Buffer.concat([this.pending,message]);
  let result;
  try{result=packet(this.pending);}catch(error){this.pending=Buffer.alloc(0);throw error;}
  if(result)this.pending=Buffer.alloc(0);
  return result;
 }
}

function word(value){if(!Number.isInteger(value)||value<0||value>65535)throw fail('MESH_KVM_INPUT_INVALID');const b=Buffer.alloc(2);b.writeUInt16BE(value);return b;}
function inputPacket(command,body){return Buffer.concat([word(command),word(body.length+4),body]);}

// Only named, bounded input is encoded; callers cannot supply arbitrary
// MeshCentral protocol bytes. A future cloud tool must add a target-local
// per-frame/per-input owner-control guard before these can be sent.
export function meshKvmMouse({x,y,button='left',action='click'}){
 const buttons={left:2,right:8,middle:32};
 if(!(button in buttons)||!['click','move'].includes(action))throw fail('MESH_KVM_INPUT_INVALID');
 const xy=Buffer.concat([word(x),word(y)]);
 if(action==='move')return [inputPacket(2,Buffer.concat([Buffer.from([0,0]),xy]))];
 return [inputPacket(2,Buffer.concat([Buffer.from([0,buttons[button]]),xy])),
  inputPacket(2,Buffer.concat([Buffer.from([0,buttons[button]*2]),xy]))];
}
export function meshKvmKey({virtualKey,action,extended=false}){
 if(!Number.isInteger(virtualKey)||virtualKey<1||virtualKey>255||!['down','up'].includes(action)||typeof extended!=='boolean')throw fail('MESH_KVM_INPUT_INVALID');
 const state=extended?(action==='down'?4:3):(action==='down'?0:1);
 return inputPacket(1,Buffer.from([state,virtualKey]));
}

export class MeshKvmFrame {
 constructor(){
  this.width=0;this.height=0;this.coverage=null;this.covered=0;
  this.base=null;this.tiles=[];this.pendingBytes=0;this.failed=false;
  this.sequence=0;this.chain=Promise.resolve();
 }
 accept(event){const job=this.chain.then(()=>this.#accept(event));this.chain=job.catch(()=>{});return job;}
 snapshot(){const job=this.chain.then(()=>this.#snapshot());this.chain=job.catch(()=>{});return job;}
 async #accept(event){
  if(this.failed)throw fail('MESH_KVM_FRAME_FAILED');
  try{
   if(event?.type==='size'){
    if(!Number.isInteger(event.width)||!Number.isInteger(event.height)||event.width<1||event.height<1||event.width*event.height>MAX_PIXELS)throw fail('MESH_KVM_SIZE_INVALID');
    this.width=event.width;this.height=event.height;this.coverage=new Uint8Array(this.width*this.height);
    this.covered=0;this.base=null;this.tiles=[];this.pendingBytes=0;this.sequence++;
    return {width:this.width,height:this.height,sequence:this.sequence,complete:false};
   }
   if(event?.type==='ignored')return {ignored:true};
   if(event?.type!=='tile'||!this.coverage||!Number.isInteger(event.x)||!Number.isInteger(event.y)||event.x<0||event.y<0||!Buffer.isBuffer(event.jpeg)||event.jpeg.length<4||event.jpeg.length>MAX_PACKET_BYTES)throw fail('MESH_KVM_TILE_INVALID');
   const info=await sharp(event.jpeg,{failOn:'error',limitInputPixels:MAX_PIXELS}).metadata();
   if(info.format!=='jpeg'||!Number.isInteger(info.width)||!Number.isInteger(info.height)||!info.width||!info.height||
    event.x+info.width>this.width||event.y+info.height>this.height)throw fail('MESH_KVM_TILE_INVALID');
   for(let y=event.y;y<event.y+info.height;y++)for(let x=event.x;x<event.x+info.width;x++){
    const pos=y*this.width+x;if(!this.coverage[pos]){this.coverage[pos]=1;this.covered++;}
   }
   this.tiles.push({input:event.jpeg,left:event.x,top:event.y});this.pendingBytes+=event.jpeg.length;
   if(this.tiles.length>=MAX_PENDING_TILES||this.pendingBytes>=MAX_PENDING_BYTES)await this.#flush();
   return {width:this.width,height:this.height,sequence:this.sequence,complete:this.covered===this.width*this.height,coveragePixels:this.covered};
  }catch(error){this.failed=true;this.tiles=[];this.base=null;throw error;}
 }
 async #flush(){
  if(!this.tiles.length)return;
  const source=this.base?sharp(this.base,{limitInputPixels:MAX_PIXELS}):
   sharp({create:{width:this.width,height:this.height,channels:3,background:'#000000'}});
  this.base=await source.composite(this.tiles).png().toBuffer();
  this.tiles=[];this.pendingBytes=0;
 }
 async #snapshot(){
  if(this.failed)throw fail('MESH_KVM_FRAME_FAILED');
  if(!this.coverage||this.covered!==this.width*this.height)throw fail('MESH_KVM_FRAME_INCOMPLETE');
  try{await this.#flush();
   const image=await sharp(this.base,{limitInputPixels:MAX_PIXELS}).jpeg({quality:75}).toBuffer();
   if(image.length>MAX_SNAPSHOT_BYTES)throw fail('MESH_KVM_FRAME_TOO_LARGE');
   return {mimeType:'image/jpeg',data:image,width:this.width,height:this.height,bytes:image.length,
    sha256:createHash('sha256').update(image).digest('hex'),sequence:this.sequence,complete:true};
  }catch(error){this.failed=true;this.base=null;throw error;}
 }
}
