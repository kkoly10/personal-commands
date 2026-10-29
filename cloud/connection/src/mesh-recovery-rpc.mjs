import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import path from 'node:path';
import WebSocket from 'ws';
import {deriveMeshRecoveryKey} from './mesh-recovery-key.mjs';
import {assertNoUnmanagedMeshInstall} from './windows-installer-guard.mjs';

const fail=(code,effectOutcome='not_started')=>Object.assign(Error(code),{code,effectOutcome});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const requestIdPattern=/^[A-Za-z0-9_-]{8,128}$/;
const principalPattern=/^[a-f0-9]{64}$/;
const toolPattern=/^[a-z][a-z0-9_.]{1,79}$/;
const errorCode=/^[A-Z][A-Z0-9_]{1,79}$/;
const RECOVERY_PORT=48790,KVM_PORT=48791,REQUEST_LIMIT=64*1024,RESPONSE_LIMIT=2*1024*1024;
const IMAGE_ASSEMBLY_LIMIT=2*1024*1024,IMAGE_PAGE_BYTES=65536;
const meshNode=/^node\/\/[A-Za-z0-9@$]{64}$/;

// Byte-for-byte match for agent/src/utils.mjs jsonStable. The native worker
// verifies a proof over these exact fields before it invokes AgentRuntime.
export function meshJsonStable(value){
 if(Array.isArray(value))return `[${value.map(meshJsonStable).join(',')}]`;
 if(value&&typeof value==='object')return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${meshJsonStable(value[key])}`).join(',')}}`;
 return JSON.stringify(value);
}
export function meshRpcProof(credential,request){
 const {version,requestId,deviceId,principal,tool,args}=request;
 return createHmac('sha256',credential).update(meshJsonStable({version,requestId,deviceId,principal,tool,args})).digest('base64url');
}
export function meshLocateProof(credential,request,response=false){
 const {version,kind,deviceId,nonce}=request;
 return createHmac('sha256',credential).update((response?'pc-mesh-locate-response-v1:':'pc-mesh-locate-v1:')+meshJsonStable({version,kind,deviceId,nonce})).digest('base64url');
}
function meshHeaders(username,password){
 return {'x-meshauth':Buffer.from(username).toString('base64')+','+Buffer.from(password).toString('base64')};
}
function verifyReply(value,deviceId,requestId){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||value.deviceId!==deviceId||value.requestId!==requestId)throw fail('MESH_RPC_REPLY_UNVERIFIED','unknown');
 const keys=Object.keys(value).sort().join(',');
 if(value.effectOutcome==='completed'&&keys==='deviceId,effectOutcome,requestId,result,version')return value;
 if(['unknown','not_started'].includes(value.effectOutcome)&&keys==='deviceId,effectOutcome,error,requestId,version'&&
  value.error&&typeof value.error==='object'&&!Array.isArray(value.error)&&Object.keys(value.error).join(',')==='code'&&errorCode.test(value.error.code))return value;
 throw fail('MESH_RPC_REPLY_UNVERIFIED','unknown');
}
function validInlineImage(result){
 if(!result||typeof result!=='object'||Array.isArray(result)||typeof result.data!=='string'||typeof result.mimeType!=='string'||
  !/^[A-Za-z0-9+/]+={0,2}$/.test(result.data)||result.data.length>RESPONSE_LIMIT)return false;
 const bytes=Buffer.from(result.data,'base64');if(!bytes.length||bytes.toString('base64')!==result.data)return false;
 if(result.imageBytes!==undefined&&result.imageBytes!==bytes.length||result.bytes!==undefined&&result.preview===false&&result.bytes!==bytes.length||
  result.preview===false&&result.sha256!==undefined&&createHash('sha256').update(bytes).digest('hex')!==result.sha256)return false;
 if(result.mimeType==='image/png')return bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
 if(result.mimeType==='image/jpeg')return bytes.length>=3&&bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'));
 if(result.mimeType==='image/gif')return ['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii'));
 if(result.mimeType==='image/webp')return bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP';
 return false;
}
// The independent KVM sidecar creates captures beneath the Windows owner's
// PersonalCommands directory. A path omitted by the caller is acceptable only
// for that generated artifact shape; a legacy caller-supplied path must still
// match byte-for-byte. The target additionally limits readback to its live,
// digest-bound capture records.
export function sidecarCapturePath(value){
 if(typeof value!=='string'||value.length>1024||value.includes('/')||!path.win32.isAbsolute(value)||
  !/^[A-Za-z]:\\$/.test(path.win32.parse(value).root)||path.win32.normalize(value)!==value)return false;
 const parts=value.slice(3).split('\\');
 if(parts.length<4||parts.some(part=>!part||part==='.'||part==='..'||/[<>:"|?*\u0000]/.test(part)||/[. ]$/.test(part)))return false;
 return parts.at(-3)==='PersonalCommands'&&parts.at(-2)==='mesh-kvm-captures'&&
  /^mesh-kvm-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.png$/.test(parts.at(-1));
}
function validateArgs(args){
 let count=0;const seen=new Set(),stack=[[args,0]];
 while(stack.length){
  const [value,depth]=stack.pop();if(++count>10000||depth>32)throw fail('MESH_RPC_INPUT_TOO_LARGE');
  if(value&&typeof value==='object'){
   if(seen.has(value))throw fail('MESH_RPC_INPUT_INVALID');seen.add(value);
   for(const item of Array.isArray(value)?value:Object.values(value))stack.push([item,depth+1]);
  }else if(!['string','number','boolean'].includes(typeof value)&&value!==null||typeof value==='number'&&!Number.isFinite(value))throw fail('MESH_RPC_INPUT_INVALID');
 }
 let bytes;try{bytes=Buffer.byteLength(JSON.stringify(args));}catch{throw fail('MESH_RPC_INPUT_INVALID');}
 if(bytes>60000)throw fail('MESH_RPC_INPUT_TOO_LARGE');
}

export class MeshRpcTransport {
 constructor({origin,username,password,port=RECOVERY_PORT,webSocketFactory=(url,options)=>new WebSocket(url,options),timeoutMs=90000,listTimeoutMs=15000}){
  let url;try{url=new URL(origin);}catch{throw fail('MESH_RPC_CONFIG_INVALID');}
  if(url.protocol!=='https:'||url.origin!==origin||url.pathname!=='/'||url.search||url.hash||url.username||url.password||
   typeof username!=='string'||!username||typeof password!=='string'||!password||
   ![RECOVERY_PORT,KVM_PORT].includes(port)||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>105000||!Number.isInteger(listTimeoutMs)||listTimeoutMs<1000||listTimeoutMs>30000)throw fail('MESH_RPC_CONFIG_INVALID');
  this.origin=url.origin;this.username=username;this.password=password;this.port=port;this.webSocketFactory=webSocketFactory;this.timeoutMs=timeoutMs;this.listTimeoutMs=listTimeoutMs;this.activeTargets=new Set();
 }
 options(timeoutMs){return {headers:meshHeaders(this.username,this.password),rejectUnauthorized:true,maxPayload:RESPONSE_LIMIT+4096,handshakeTimeout:timeoutMs};}
 async listNodes(groupId,{strict=true}={}){
  const responseid=randomUUID(),ws=this.webSocketFactory(this.origin.replace(/^https:/,'wss:')+'/control.ashx',this.options(this.listTimeoutMs));
  try{return await new Promise((resolve,reject)=>{
   let settled=false;const timer=setTimeout(()=>done(fail('MESH_NODE_CHECK_TIMEOUT')),this.listTimeoutMs);
   const done=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
   ws.once('open',()=>{try{ws.send(JSON.stringify({action:'nodes',meshid:groupId,responseid}),error=>{if(error)done(fail('MESH_NODE_CHECK_UNAVAILABLE'));});}catch{done(fail('MESH_NODE_CHECK_UNAVAILABLE'));}});
   ws.on('message',chunk=>{let value;try{value=JSON.parse(chunk.toString());}catch{return;}
    if(value.action!=='nodes'||value.responseid!==responseid)return;
    const nodes=value.nodes?.[groupId];if(value.result&&value.result!=='ok'||!Array.isArray(nodes))return done(fail('MESH_NODE_SCOPE_UNVERIFIED'));
    if(strict&&(nodes.length>256||nodes.some(node=>!meshNode.test(node?._id??''))||new Set(nodes.map(node=>node._id)).size!==nodes.length))return done(fail('MESH_NODE_SCOPE_UNVERIFIED'));
    done(null,nodes.filter(node=>meshNode.test(node?._id??'')).map(node=>({nodeId:node._id,online:(node.conn&1)===1})));
   });
   ws.once('error',()=>done(fail('MESH_NODE_CHECK_UNAVAILABLE')));
   ws.once('close',()=>done(fail('MESH_NODE_CHECK_UNAVAILABLE')));
  });}finally{ws.terminate?.();}
 }
 async verifyNode(groupId,nodeId){
  const matches=(await this.listNodes(groupId,{strict:false})).filter(node=>node.nodeId===nodeId);
  if(matches.length!==1)throw fail('MESH_NODE_SCOPE_UNVERIFIED');
  if(!matches[0].online)throw fail('MESH_NODE_OFFLINE');
  return true;
 }
 async locate({groupId,deviceId,credential}){
  if(!uuid.test(deviceId??'')||typeof credential!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(credential))throw fail('MESH_RPC_CONFIG_INVALID');
  const nodes=(await this.listNodes(groupId)).filter(node=>node.online);
  const matches=[];let inconclusive=false;
  // A locator has no tool name or arguments and never enters AgentRuntime.
  // Probe every ONLINE node before dispatch, so a cloned pairing cannot make
  // the cloud silently choose one of two apparently identical computers.
  for(let offset=0;offset<nodes.length;offset+=16){
   const batch=await Promise.all(nodes.slice(offset,offset+16).map(async node=>{
    try{return await this.probeNode(node.nodeId,deviceId,credential);}catch{return null;}
   }));
   for(let index=0;index<batch.length;index++)if(batch[index])matches.push(nodes[offset+index].nodeId);
   if(batch.includes(null))inconclusive=true;
   if(matches.length>1)throw fail('MESH_DEVICE_AMBIGUOUS');
  }
  // A timed-out online candidate may be another copy of the pairing.
  if(inconclusive)throw fail('MESH_DISCOVERY_UNAVAILABLE');
  if(matches.length!==1)throw fail('MESH_DEVICE_NOT_ENROLLED');
  return matches[0];
 }
 async probeNode(nodeId,deviceId,credential){
  const nonce=randomUUID(),request={version:1,kind:'locate',deviceId,nonce};request.proof=meshLocateProof(credential,request);
  const url=new URL(this.origin.replace(/^https:/,'wss:')+'/meshrelay.ashx');
  url.searchParams.set('nodeid',nodeId);url.searchParams.set('tcpport',String(this.port));url.searchParams.set('tcpaddr','127.0.0.1');url.searchParams.set('p','14');
  const probeMs=Math.min(this.listTimeoutMs,6000),ws=this.webSocketFactory(url.toString(),this.options(probeMs));
  try{return await new Promise((resolve,reject)=>{
   let settled=false,ready=false,bytes=0,chunks=[];
   const done=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
   const timer=setTimeout(()=>done(fail('MESH_LOCATE_TIMEOUT')),probeMs);
   ws.on('message',(chunk,isBinary)=>{
    if(settled)return;
    if(!ready){if(isBinary||!['c','cr'].includes(chunk.toString()))return done(fail('MESH_LOCATE_UNVERIFIED'));
     ready=true;try{ws.send(Buffer.from(JSON.stringify(request)+'\n'),{binary:true},error=>{if(error)done(fail('MESH_LOCATE_UNAVAILABLE'));});}catch{done(fail('MESH_LOCATE_UNAVAILABLE'));}return;}
    if(!isBinary)return done(fail('MESH_LOCATE_UNVERIFIED'));
    bytes+=chunk.length;if(bytes>4096)return done(fail('MESH_LOCATE_UNVERIFIED'));
    chunks.push(Buffer.from(chunk));const joined=Buffer.concat(chunks),newline=joined.indexOf(10);if(newline<0)return;
    if(joined.subarray(newline+1).length)return done(fail('MESH_LOCATE_UNVERIFIED'));
    let value;try{value=JSON.parse(joined.subarray(0,newline).toString('utf8'));}catch{return done(fail('MESH_LOCATE_UNVERIFIED'));}
    if(value?.version!==1||value.kind!=='locate'||value.nonce!==nonce||typeof value.matched!=='boolean')return done(fail('MESH_LOCATE_UNVERIFIED'));
    if(value.matched===false)return done(null,false);
    const expected=Buffer.from(meshLocateProof(credential,request,true),'base64url'),actual=typeof value.proof==='string'?Buffer.from(value.proof,'base64url'):Buffer.alloc(0);
    if(value.deviceId!==deviceId||Object.keys(value).sort().join(',')!=='deviceId,kind,matched,nonce,proof,version'||actual.length!==expected.length||!timingSafeEqual(actual,expected))return done(fail('MESH_LOCATE_UNVERIFIED'));
    done(null,true);
   });
   ws.once('error',()=>done(fail('MESH_LOCATE_UNAVAILABLE')));
   ws.once('close',()=>done(fail('MESH_LOCATE_UNAVAILABLE')));
  });}finally{ws.terminate?.();}
 }
 async call({groupId,nodeId,request}){
  if(this.activeTargets.has(nodeId))throw fail('MESH_TARGET_BUSY');
  this.activeTargets.add(nodeId);
  try{
   await this.verifyNode(groupId,nodeId);
   const url=new URL(this.origin.replace(/^https:/,'wss:')+'/meshrelay.ashx');
   url.searchParams.set('nodeid',nodeId);url.searchParams.set('tcpport',String(this.port));url.searchParams.set('tcpaddr','127.0.0.1');url.searchParams.set('p','14');
   const payload=Buffer.from(JSON.stringify(request)+'\n','utf8');if(payload.length>REQUEST_LIMIT)throw fail('MESH_RPC_REQUEST_TOO_LARGE');
   const ws=this.webSocketFactory(url.toString(),this.options(this.timeoutMs));let sent=false;
   try{return await new Promise((resolve,reject)=>{
    let settled=false,ready=false,bytes=0,chunks=[];
    const done=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
    const timer=setTimeout(()=>done(fail('MESH_RPC_TIMEOUT',sent?'unknown':'not_started')),this.timeoutMs);
    ws.on('message',(chunk,isBinary)=>{
     if(settled)return;
     if(!ready){
      if(isBinary||!['c','cr'].includes(chunk.toString()))return done(fail('MESH_RELAY_NOT_READY'));
      ready=true;sent=true;
      try{ws.send(payload,{binary:true},error=>{if(error)done(fail('MESH_RPC_SEND_UNCERTAIN','unknown'));});}catch{done(fail('MESH_RPC_SEND_UNCERTAIN','unknown'));}
      return;
     }
     if(!isBinary)return done(fail('MESH_RPC_REPLY_UNVERIFIED','unknown'));
     bytes+=chunk.length;if(bytes>RESPONSE_LIMIT)return done(fail('MESH_RPC_REPLY_TOO_LARGE','unknown'));
     chunks.push(Buffer.from(chunk));const joined=Buffer.concat(chunks),newline=joined.indexOf(10);
     if(newline<0)return;
     if(joined.subarray(newline+1).length)return done(fail('MESH_RPC_REPLY_UNVERIFIED','unknown'));
     let response;try{response=JSON.parse(joined.subarray(0,newline).toString('utf8'));response=verifyReply(response,request.deviceId,request.requestId);}catch{return done(fail('MESH_RPC_REPLY_UNVERIFIED','unknown'));}
     done(null,response);
    });
    ws.once('error',()=>done(fail('MESH_RPC_TRANSPORT_UNAVAILABLE',sent?'unknown':'not_started')));
    ws.once('close',()=>done(fail('MESH_RPC_TRANSPORT_CLOSED',sent?'unknown':'not_started')));
   });}finally{ws.terminate?.();}
  }finally{this.activeTargets.delete(nodeId);}
 }
}

export function createMeshRpcService({config,transport,master}){
 return {async call({deviceId,requestId,principal,tool,args={}}){
  const id=deviceId?.toLowerCase();
  if(!config||!uuid.test(id??'')||!requestIdPattern.test(requestId??'')||!principalPattern.test(principal??'')||!toolPattern.test(tool??'')||
   !args||typeof args!=='object'||Array.isArray(args))throw fail('MESH_RPC_INPUT_INVALID');
  validateArgs(args);
  assertNoUnmanagedMeshInstall(tool,args);
  if(config.disabledDevices?.includes(id))throw fail('MESH_DEVICE_DISABLED');
  const credential=deriveMeshRecoveryKey(master,id);
  // Already installed agents keep their exact mapping. Newly paired agents
  // prove their identity through Mesh inventory without editing this config.
  const nodeId=config.devices[id]?.nodeId??(typeof transport.locate==='function'?await transport.locate({groupId:config.groupId,deviceId:id,credential}):null);
  if(!nodeId)throw fail('MESH_DEVICE_NOT_ENROLLED');
  const invoke=async(nativeTool,nativeArgs,nativeRequestId)=>{
   const request={version:1,requestId:nativeRequestId,deviceId:id,principal,tool:nativeTool,args:nativeArgs};
   request.proof=meshRpcProof(credential,request);
   try{return await transport.call({groupId:config.groupId,nodeId,request});}
   catch(error){if(error?.effectOutcome==='unknown')Object.assign(error,{requestId:nativeRequestId,deviceId:id});throw error;}
  };
  // A large original PNG can exceed the native reply budget. Capture once,
  // then read that exact saved file in digest-bound pages; never recapture to
  // recover a missing image or retry an uncertain capture.
  const capturePages=tool==='screen.capture'&&args.returnBase64===true;
  const nativeArgs=capturePages?{...args,returnBase64:false}:args;
  const response=await invoke(tool,nativeArgs,requestId);
  if(response.error)return {deviceId:id,requestId,tool,error:response.error,effectOutcome:response.effectOutcome,retrySafe:false,targetReplyVerified:true,reconciliation:'Inspect the exact target and its existing operation receipt; do not submit a new effect from a lost reply.'};
  if(response.result?.error)return {deviceId:id,requestId,tool,error:response.result.error,effectOutcome:response.result.effectOutcome??'completed_result_unavailable',retrySafe:false,targetReplyVerified:true};
  if(capturePages){
   const capture=response.result;
   if(!capture||(args.path===undefined?!sidecarCapturePath(capture.path):capture.path!==args.path)||
    capture.mimeType!=='image/png'||capture.inlineAvailable!==false||capture.data!==undefined||
    !Number.isSafeInteger(capture.bytes)||capture.bytes<1||!/^[a-f0-9]{64}$/.test(capture.sha256??''))
    return {deviceId:id,requestId,tool,error:{code:'MESH_IMAGE_RESULT_INVALID'},effectOutcome:'completed_result_unavailable',retrySafe:false};
   const continuation={tool:'filesystem.read',args:{path:capture.path,encoding:'base64',byteOffset:0,byteLength:IMAGE_PAGE_BYTES,expectedSha256:capture.sha256}};
   if(capture.bytes>IMAGE_ASSEMBLY_LIMIT)return {deviceId:id,requestId,tool,result:{...capture,continuation,imageDelivered:false,imageDelivery:'DIGEST_BOUND_CONTINUATION',visualObservationVerified:false},effectOutcome:'completed',transport:'meshcentral_loopback',targetReplyVerified:true};
   const chunks=[];let offset=0;
   try{
    while(offset<capture.bytes){
     const pageReply=await invoke('filesystem.read',{...continuation.args,byteOffset:offset},randomUUID());
     if(pageReply.error||pageReply.result?.error)throw fail(pageReply.error?.code??pageReply.result.error.code,'completed_result_unavailable');
     const page=pageReply.result,bytes=typeof page?.data==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(page.data)?Buffer.from(page.data,'base64'):null;
     if(!bytes||!bytes.length||bytes.toString('base64')!==page.data||page.path!==capture.path||page.encoding!=='base64'||
      page.size!==capture.bytes||page.sourceSha256!==capture.sha256||page.byteOffset!==offset||page.bytesReturned!==bytes.length||
      bytes.length>IMAGE_PAGE_BYTES||offset+bytes.length>capture.bytes||page.nextByteOffset!==(offset+bytes.length<capture.bytes?offset+bytes.length:null)||
      page.truncated!==(offset+bytes.length<capture.bytes))throw fail('MESH_IMAGE_PAGE_UNVERIFIED','completed_result_unavailable');
     chunks.push(bytes);offset+=bytes.length;
    }
    const image=Buffer.concat(chunks);
    if(image.length!==capture.bytes||createHash('sha256').update(image).digest('hex')!==capture.sha256||
     !image.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))throw fail('MESH_IMAGE_DIGEST_MISMATCH','completed_result_unavailable');
    return {deviceId:id,requestId,tool,result:{...capture,data:image.toString('base64'),inlineAvailable:true,imageBytes:image.length,
     imageDelivered:true,imageDelivery:'HASH_VERIFIED_MESH_CONTINUATION',visualObservationVerified:true},effectOutcome:'completed',transport:'meshcentral_loopback',targetReplyVerified:true};
   }catch(error){return {deviceId:id,requestId,tool,error:{code:'MESH_IMAGE_READBACK_UNAVAILABLE'},readbackReasonCode:error?.code??'MESH_IMAGE_READBACK_UNAVAILABLE',
    effectOutcome:'completed_result_unavailable',retrySafe:false,capture:{...capture,continuation,imageDelivered:false,visualObservationVerified:false}};}
  }
  if(['screen.capture','remote.desktop.observe'].includes(tool)&&response.result?.data!==undefined&&!validInlineImage(response.result))return {deviceId:id,requestId,tool,error:{code:'MESH_IMAGE_RESULT_INVALID'},effectOutcome:'completed_result_unavailable',retrySafe:false};
  return {deviceId:id,requestId,tool,result:response.result,effectOutcome:response.effectOutcome,transport:'meshcentral_loopback',targetReplyVerified:true};
 }};
}
