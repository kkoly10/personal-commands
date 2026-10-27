import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import sharp from 'sharp';
import {MeshKvmPacketDecoder,MeshKvmFrame,meshKvmMouse,meshKvmKey} from '../src/mesh-kvm-codec.mjs';

const packet=(command,body,pad=false)=>{
 const bytes=Buffer.alloc(4+body.length);bytes.writeUInt16BE(command,0);bytes.writeUInt16BE(bytes.length,2);body.copy(bytes,4);
 return pad?Buffer.concat([bytes,Buffer.alloc((8-bytes.length%8)%8)]):bytes;
};
const size=(width,height)=>packet(7,Buffer.from([width>>8,width&255,height>>8,height&255]));
const tile=(x,y,jpeg,pad=false)=>packet(3,Buffer.concat([Buffer.from([x>>8,x&255,y>>8,y&255]),jpeg]),pad);
const jumboTile=(x,y,jpeg)=>{
 const inner=Buffer.alloc(8+jpeg.length);inner.writeUInt16BE(3,0);inner.writeUInt16BE(0,2);inner.writeUInt16BE(x,4);inner.writeUInt16BE(y,6);jpeg.copy(inner,8);
 const wrapper=Buffer.alloc(8);wrapper.writeUInt16BE(27,0);wrapper.writeUInt16BE(8,2);wrapper.writeUInt32BE(inner.length,4);
 return Buffer.concat([wrapper,inner]);
};
const jpeg=async(width,height,color)=>sharp({create:{width,height,channels:3,background:color}}).jpeg({quality:95}).toBuffer();
const pixel=async(result,x,y)=>{
 const {data,info}=await sharp(result.data).raw().toBuffer({resolveWithObject:true});
 const offset=(y*info.width+x)*info.channels;return [...data.subarray(offset,offset+3)];
};

test('framed JPEG tiles assemble only after complete screen coverage and preserve later changes',async()=>{
 const decoder=new MeshKvmPacketDecoder(),frame=new MeshKvmFrame();
 await frame.accept(decoder.push(size(8,4)));
 const red=await jpeg(4,4,'#ff0000'),blue=await jpeg(4,4,'#0000ff');
 const first=tile(0,0,red,true);
 assert.equal(decoder.push(first.subarray(0,11)),null);
 await frame.accept(decoder.push(first.subarray(11)));
 await assert.rejects(frame.snapshot(),{code:'MESH_KVM_FRAME_INCOMPLETE'});
 const r=await frame.accept(decoder.push(tile(4,0,blue)));
 assert.equal(r.complete,true);
 let image=await frame.snapshot();assert.equal(image.mimeType,'image/jpeg');assert.equal(image.width,8);assert.equal(image.height,4);assert.equal(image.complete,true);
 assert((await pixel(image,1,1))[0]>180);assert((await pixel(image,6,1))[2]>180);
 await frame.accept(decoder.push(tile(4,0,red)));
 image=await frame.snapshot();assert((await pixel(image,6,1))[0]>180);
});

test('a size change invalidates old tiles and a partial new screen is never reported complete',async()=>{
 const d=new MeshKvmPacketDecoder(),f=new MeshKvmFrame(),red=await jpeg(2,2,'#ff0000');
 await f.accept(d.push(size(2,2)));await f.accept(d.push(tile(0,0,red)));assert((await f.snapshot()).complete);
 await f.accept(d.push(size(4,2)));await f.accept(d.push(tile(0,0,red)));
 await assert.rejects(f.snapshot(),{code:'MESH_KVM_FRAME_INCOMPLETE'});
});

test('negative tile coordinates cannot claim complete coverage of an unseen screen',async()=>{
 const red=await jpeg(2,2,'#ff0000');
 for(const [x,y] of [[-1,0],[0,-1]]){
  const f=new MeshKvmFrame();await f.accept({type:'size',width:2,height:2});
  await assert.rejects(f.accept({type:'tile',x,y,jpeg:red}),{code:'MESH_KVM_TILE_INVALID'});
  await assert.rejects(f.snapshot(),{code:'MESH_KVM_FRAME_FAILED'});
 }
});

test('bounded parser rejects corrupt framing, nonzero padding, invalid JPEG and giant dimensions',async()=>{
 const red=await jpeg(2,2,'#ff0000');
 assert.throws(()=>new MeshKvmPacketDecoder().push(Buffer.from([0,7,0,3])),{code:'MESH_KVM_PACKET_INVALID'});
 assert.throws(()=>new MeshKvmPacketDecoder().push(Buffer.from([0,27,0,9,0,0,0,8])),{code:'MESH_KVM_PACKET_INVALID'});
 assert.throws(()=>new MeshKvmPacketDecoder().push(Buffer.concat([size(2,2),Buffer.from([1])])),{code:'MESH_KVM_PACKET_TRAILING_DATA'});
 assert.throws(()=>new MeshKvmPacketDecoder().push(size(5000,5000)),{code:'MESH_KVM_SIZE_INVALID'});
 assert.throws(()=>new MeshKvmPacketDecoder().push(tile(0,0,Buffer.from('not jpeg'))),{code:'MESH_KVM_TILE_INVALID'});
 const d=new MeshKvmPacketDecoder(),f=new MeshKvmFrame();await f.accept(d.push(size(2,2)));
 await assert.rejects(f.accept(d.push(tile(1,0,red))),{code:'MESH_KVM_TILE_INVALID'});
 await assert.rejects(f.accept(d.push(tile(0,0,red))),{code:'MESH_KVM_FRAME_FAILED'});
});

test('jumbo wrapper and fragmented messages yield one bounded tile',async()=>{
 const red=await jpeg(2,2,'#ff0000'),inner=tile(0,0,red);
 const jumbo=Buffer.alloc(8);jumbo.writeUInt16BE(27,0);jumbo.writeUInt16BE(8,2);jumbo.writeUInt32BE(inner.length,4);
 const d=new MeshKvmPacketDecoder(),bytes=Buffer.concat([jumbo,inner]);
 assert.equal(d.push(bytes.subarray(0,5)),null);
 assert.equal(d.push(bytes.subarray(5,12)),null);
 const event=d.push(bytes.subarray(12));assert.equal(event.type,'tile');assert.equal(event.x,0);assert.equal(event.y,0);assert(event.jpeg.equals(red));
});

test('named input encoders have exact bounded packet bytes and reject arbitrary actions',()=>{
 assert.deepEqual(meshKvmMouse({x:10,y:20}),[
  Buffer.from([0,2,0,10,0,2,0,10,0,20]),Buffer.from([0,2,0,10,0,4,0,10,0,20])]);
 assert.deepEqual(meshKvmMouse({x:10,y:20,action:'move'}),[Buffer.from([0,2,0,10,0,0,0,10,0,20])]);
 assert.deepEqual(meshKvmKey({virtualKey:65,action:'down'}),Buffer.from([0,1,0,6,0,65]));
 assert.deepEqual(meshKvmKey({virtualKey:65,action:'up',extended:true}),Buffer.from([0,1,0,6,3,65]));
 assert.throws(()=>meshKvmMouse({x:-1,y:0}),{code:'MESH_KVM_INPUT_INVALID'});
 assert.throws(()=>meshKvmMouse({x:1,y:1,action:'raw'}),{code:'MESH_KVM_INPUT_INVALID'});
 assert.throws(()=>meshKvmKey({virtualKey:256,action:'down'}),{code:'MESH_KVM_INPUT_INVALID'});
});

test('noisy complete display over output budget fails closed rather than returning a truncated frame',{timeout:15000},async()=>{
 const d=new MeshKvmPacketDecoder(),f=new MeshKvmFrame();await f.accept(d.push(size(2048,2048)));
 for(const [x,y] of [[0,0],[1024,0],[0,1024],[1024,1024]]){
  const data=randomBytes(1024*1024*3),image=await sharp(data,{raw:{width:1024,height:1024,channels:3}}).jpeg({quality:95}).toBuffer();
  assert(image.length<2*1024*1024);await f.accept(d.push(jumboTile(x,y,image)));
 }
 await assert.rejects(f.snapshot(),{code:'MESH_KVM_FRAME_TOO_LARGE'});
 await assert.rejects(f.snapshot(),{code:'MESH_KVM_FRAME_FAILED'});
});
