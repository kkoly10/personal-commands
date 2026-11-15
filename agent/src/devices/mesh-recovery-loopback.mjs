import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {jsonStable} from '../utils.mjs';
import {publicTransportOutput} from '../output-boundary.mjs';
import {cloudResult} from './worker.mjs';
import {MESH_RECOVERY_PORT} from './mesh-recovery-key.mjs';

const REQUEST_LIMIT=64*1024, RESPONSE_LIMIT=2*1024*1024, RECEIVE_TIMEOUT_MS=5000, EXECUTION_REPLY_MS=65000, CLOSE_DRAIN_MS=5000;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const requestIdPattern=/^[A-Za-z0-9_-]{8,128}$/;
const principalPattern=/^[a-f0-9]{64}$/;
const toolPattern=/^[a-z][a-z0-9_.]{1,79}$/;
const keyPattern=/^[A-Za-z0-9_-]{43,128}$/;
const fail=code=>{throw Object.assign(Error(code),{code});};
const hash=value=>createHash('sha256').update(value).digest('hex');

export function meshRecoveryProof(credential,request){
 const {version,requestId,deviceId,principal,tool,args}=request;
 return createHmac('sha256',credential).update(jsonStable({version,requestId,deviceId,principal,tool,args})).digest('base64url');
}

// Discovery is deliberately separate from a tool invocation. The cloud can
// locate a newly paired device in its owner's Mesh group without executing a
// command on every candidate node or keeping a hand-edited device map.
export function meshLocateProof(credential,request,response=false){
 const {version,kind,deviceId,nonce}=request;
 return createHmac('sha256',credential).update((response?'pc-mesh-locate-response-v1:':'pc-mesh-locate-v1:')+jsonStable({version,kind,deviceId,nonce})).digest('base64url');
}

function locateReply(value,deviceId,credential){
 const shape=value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')==='deviceId,kind,nonce,proof,version';
 const nonce=shape&&typeof value.nonce==='string'&&uuid.test(value.nonce)?value.nonce:null;
 if(!nonce)return {version:1,kind:'locate',nonce:null,matched:false};
 const target=shape&&value.version===1&&value.kind==='locate'&&value.deviceId===deviceId&&typeof value.proof==='string'&&keyPattern.test(value.proof);
 if(!target)return {version:1,kind:'locate',nonce,matched:false};
 const expected=Buffer.from(meshLocateProof(credential,value),'base64url'),actual=Buffer.from(value.proof,'base64url');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return {version:1,kind:'locate',nonce,matched:false};
 return {version:1,kind:'locate',deviceId,nonce,matched:true,proof:meshLocateProof(credential,value,true)};
}

function validateRequest(value,deviceId,credential){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='args,deviceId,principal,proof,requestId,tool,version'||value.version!==1||
  !uuid.test(value.deviceId)||value.deviceId!==deviceId||!requestIdPattern.test(value.requestId)||!principalPattern.test(value.principal)||!toolPattern.test(value.tool)||
  !value.args||typeof value.args!=='object'||Array.isArray(value.args)||typeof value.proof!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value.proof))fail('MESH_RECOVERY_REQUEST_INVALID');
 const expected=Buffer.from(meshRecoveryProof(credential,value),'base64url'),actual=Buffer.from(value.proof,'base64url');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))fail('MESH_RECOVERY_AUTHENTICATION_FAILED');
 return value;
}

async function reserveRequest(stateDir,request){
 const folder=path.join(stateDir,'mesh-recovery-requests');await fs.mkdir(folder,{recursive:true,mode:0o700});
 // NTFS is normally case insensitive. Hash the exact ID bytes so distinct
 // signed IDs never alias one journal entry on Windows.
 const file=path.join(folder,hash(request.requestId)+'.json'),fingerprint=hash(jsonStable({deviceId:request.deviceId,principal:request.principal,tool:request.tool,args:request.args}));
 let handle;
 try{handle=await fs.open(file,'wx',0o600);}catch(error){
  if(error.code!=='EEXIST')throw error;
  let record;try{const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2048)fail('MESH_RECOVERY_HISTORY_INVALID');record=JSON.parse(await fs.readFile(file,'utf8'));}catch{fail('MESH_RECOVERY_HISTORY_INVALID');}
  if(record.version!==1||record.fingerprint!==fingerprint)fail('MESH_RECOVERY_REQUEST_CONFLICT');
  fail(record.state==='completed'?'MESH_RECOVERY_RESULT_ALREADY_RECORDED':'MESH_RECOVERY_OUTCOME_UNKNOWN');
 }
 try{await handle.writeFile(JSON.stringify({version:1,fingerprint,state:'attempted',at:new Date().toISOString()}));await handle.sync();}finally{await handle.close();}
 return async state=>{
  const temp=file+'.'+randomUUID()+'.tmp',h=await fs.open(temp,'wx',0o600);
  try{try{await h.writeFile(JSON.stringify({version:1,fingerprint,state,at:new Date().toISOString()}));await h.sync();}finally{await h.close();}await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true}).catch(()=>{});}
 };
}

function frame(value){
 let encoded=JSON.stringify(value);
 if(Buffer.byteLength(encoded)>RESPONSE_LIMIT){encoded=JSON.stringify({version:1,requestId:value.requestId,deviceId:value.deviceId,error:{code:'MESH_RECOVERY_RESULT_TOO_LARGE'},effectOutcome:'unknown'});}
 return encoded+'\n';
}

export function createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir,port=MESH_RECOVERY_PORT,host='127.0.0.1',replyMs=EXECUTION_REPLY_MS,closeDrainMs=CLOSE_DRAIN_MS}={}){
 if(!runtime?.call||!runtime?.agent||!uuid.test(deviceId??'')||!keyPattern.test(credential??'')||typeof stateDir!=='string'||host!=='127.0.0.1'||!Number.isInteger(port)||port<0||port>65535||!Number.isInteger(closeDrainMs)||closeDrainMs<1||closeDrainMs>EXECUTION_REPLY_MS)fail('MESH_RECOVERY_CONFIG_INVALID');
 let currentCredential=credential;
 const sockets=new Set(),inFlight=new Set();let started=false,closing=false,handoffPaused=false,operations=0,closePromise=null;
 const server=net.createServer(socket=>{
  // Gate before admitting a byte, request tombstone or effect. An update never
  // destroys an admitted socket to manufacture an idle result.
  if(closing||handoffPaused){socket.destroy();return;}
  sockets.add(socket);let bytes=0,chunks=[],claimed=false,sent=false;
  const send=value=>{if(sent||socket.destroyed)return;sent=true;socket.end(frame(value));};
  const error=(code,requestId=null,effectOutcome='not_started')=>send({version:1,requestId,deviceId,error:{code},effectOutcome});
  socket.setTimeout(RECEIVE_TIMEOUT_MS,()=>{if(!claimed)error('MESH_RECOVERY_REQUEST_TIMEOUT');});
  socket.on('data',chunk=>{
   if(claimed||closing)return;
   bytes+=chunk.length;if(bytes>REQUEST_LIMIT){claimed=true;error('MESH_RECOVERY_REQUEST_TOO_LARGE');return;}
   chunks.push(chunk);const payload=Buffer.concat(chunks);const index=payload.indexOf(10);if(index<0)return;
   claimed=true;chunks=[];if(payload.subarray(index+1).toString('utf8').trim()){error('MESH_RECOVERY_MULTIPLE_REQUESTS');return;}
   let parsed;try{parsed=JSON.parse(payload.subarray(0,index).toString('utf8'));}catch{error('MESH_RECOVERY_REQUEST_INVALID');return;}
   if(parsed?.kind==='locate'){send(locateReply(parsed,deviceId,currentCredential));return;}
   let request;try{request=validateRequest(parsed,deviceId,currentCredential);}catch(e){error(e.code??'MESH_RECOVERY_REQUEST_INVALID');return;}
   socket.setTimeout(replyMs,()=>error('MESH_RECOVERY_REPLY_TIMEOUT',request.requestId,'unknown'));
   operations++;
   const operation=(async()=>{
    let finish;
    try{
     if(runtime.agent.closed||closing)fail('MESH_RECOVERY_RUNTIME_CLOSED');
     const descriptor=runtime.agent.registry.get(request.tool);
     // Read-only observations may be refreshed after a lost reply. Durable
     // tombstones are required for effects and for non-registry wrappers whose
     // side-effect class cannot be proved here.
     if(descriptor?.meta?.sideEffect!==false)finish=await reserveRequest(stateDir,request);
     // The authenticated cloud principal remains an AI actor. Local Full,
     // Private Human, Stop, per-client ownership and fixed maintenance plans
     // are enforced by the same AgentRuntime as ordinary device jobs.
     const optionalOperationId=descriptor?.meta?.sideEffect===true&&descriptor.inputSchema?.properties?.operationId&&!(descriptor.inputSchema.required??[]).includes('operationId');
     const args=optionalOperationId&&request.args.operationId===undefined?{...request.args,operationId:request.requestId}:request.args;
     const result=runtime.dispatchVerifiedMesh?await runtime.dispatchVerifiedMesh({tool:request.tool,args,principal:request.principal,requestId:request.requestId,deadline:Date.now()+replyMs}):await runtime.call(request.tool,args,{clientId:'hub-'+request.principal});
     await finish?.('completed');
     send({version:1,requestId:request.requestId,deviceId,result:cloudResult(publicTransportOutput(request.tool,result)),effectOutcome:'completed'});
    }catch(e){
     // A runtime error after dispatch may follow an effect. Keep the attempted
     // record and do not convert transport uncertainty into a retry.
     error(e.code??'MESH_RECOVERY_EXECUTION_FAILED',request.requestId,finish?'unknown':'not_started');
    }finally{operations--;}
   })();
   inFlight.add(operation);
   // A lost socket acknowledgement is not the end of its journal write.
   // Keep the exact admitted operation until its durable outcome settles.
   void operation.then(()=>inFlight.delete(operation),()=>inFlight.delete(operation));
  });
  socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket));
 });
 server.maxConnections=4;
 return {
  async start(){if(closing||handoffPaused)fail('MESH_RECOVERY_HANDOFF_PAUSED');if(started)return server.address();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.off('error',reject);resolve();});});started=true;return server.address();},
  pauseForHandoff(){
   if(closing||handoffPaused)return {decision:'defer',reason:'MESH_RECOVERY_TRANSITION_ACTIVE'};
   handoffPaused=true;
   if(sockets.size||operations){handoffPaused=false;return {decision:'defer',reason:'MESH_RECOVERY_REQUEST_ACTIVE',sockets:sockets.size,operations};}
   let resumed=false;return {decision:'quiesced',resume(){if(resumed)return;resumed=true;if(!closing)handoffPaused=false;}};
  },
  rotateCredential(next){if(!keyPattern.test(next??''))fail('MESH_RECOVERY_CREDENTIAL_INVALID');currentCredential=next;},
  close(){
   return closePromise??=(async()=>{
    closing=true;for(const socket of sockets)socket.destroy();
    const serverClosed=started?new Promise(resolve=>server.close(resolve)):Promise.resolve();
    let timer;
    const drained=inFlight.size?await Promise.race([
     Promise.allSettled([...inFlight]).then(()=>true),
     new Promise(resolve=>{timer=setTimeout(()=>resolve(false),closeDrainMs);})
    ]):true;
    clearTimeout(timer);
    await serverClosed;started=false;
    // An expired drain leaves attempted tombstones in place. A replay remains
    // unknown until the original operation writes its completed tombstone.
    return {drained};
   })();
  },
  address:()=>server.address(),
  handoffStatus:()=>({paused:handoffPaused,sockets:sockets.size,operations})
 };
}
