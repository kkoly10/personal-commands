import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHmac} from 'node:crypto';
import {deriveMeshRecoveryKey,issueMeshRecoveryKey} from '../src/mesh-recovery-key.mjs';
import {MeshRpcTransport,createMeshRpcService,meshRpcProof} from '../src/mesh-recovery-rpc.mjs';
import {parseMeshRecoveryConfig} from '../src/mesh-recovery.mjs';
import {content} from '../src/mcp.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049',requestId='3ac14188-e35e-44ef-8fa6-4f96bf1b4266';
const principal='1'.repeat(64),groupId='mesh//'+'B'.repeat(64),nodeId='node//'+'A'.repeat(64),master='a'.repeat(64);
const config=parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,devices:{[deviceId]:{nodeId,stateDir:'C:\\Users\\Komlan\\.personal-commands-device\\runtime',expectedUser:'DESKTOP-MROET3A\\Komlan'}}}));
const base={deviceId,requestId,principal,tool:'system.health',args:{refresh:true}};

test('device bootstrap requires authenticated current session and yields only a device-derived key',async()=>{
 let calls=0;const store={async heartbeat(id,token,session){calls++;assert.equal(id,deviceId);assert.equal(token,'device-bearer-token-with-32-bytes');assert.equal(session,'valid_session_123');return {accepted:true};}};
 const result=await issueMeshRecoveryKey({store,master,deviceId,token:'device-bearer-token-with-32-bytes',session:'valid_session_123'});
 assert.deepEqual(result,{version:1,deviceId,credential:deriveMeshRecoveryKey(master,deviceId),port:48790});
 assert.equal(calls,1);assert.equal(result.credential.length,43);
 await assert.rejects(issueMeshRecoveryKey({store,master,deviceId,token:'device-bearer-token-with-32-bytes',session:'bad'}),{code:'DEVICE_SESSION_INVALID'});
 await assert.rejects(issueMeshRecoveryKey({store:{heartbeat:async()=>({accepted:false})},master,deviceId,token:'device-bearer-token-with-32-bytes',session:'valid_session_123'}),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
 assert.throws(()=>deriveMeshRecoveryKey('short',deviceId),{code:'MESH_RECOVERY_KEY_NOT_CONFIGURED'});
 assert.notEqual(deriveMeshRecoveryKey(master,'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf'),result.credential);
});

test('proof bytes match an independent canonical HMAC oracle',()=>{
 const credential=deriveMeshRecoveryKey(master,deviceId),request={version:1,requestId,deviceId,principal,tool:'filesystem.info',args:{z:[2,1],a:{beta:true,alpha:'é'}}};
 const canonical=`{"args":{"a":{"alpha":"é","beta":true},"z":[2,1]},"deviceId":"${deviceId}","principal":"${principal}","requestId":"${requestId}","tool":"filesystem.info","version":1}`;
 assert.equal(meshRpcProof(credential,request),createHmac('sha256',credential).update(canonical).digest('base64url'));
 assert.notEqual(meshRpcProof(credential,{...request,args:{...request.args,z:[1,2]}}),meshRpcProof(credential,request));
});

function setup({online=true,reply=true,replyOverride=null,ready=true}={}){
 const calls=[],sockets=[];
 const factory=(url,options)=>{
  const ws=new EventEmitter();ws.terminate=()=>{};ws.send=(value,sendOptions,callback)=>{
   const done=typeof sendOptions==='function'?sendOptions:callback;done?.();
   if(url.endsWith('/control.ashx')){
    const message=JSON.parse(value);calls.push({kind:'nodes',message});
    queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify({action:'nodes',responseid:message.responseid,nodes:{[groupId]:[{_id:nodeId,conn:online?1:0}]}})),false));
   }else{
    const request=JSON.parse(value.toString());calls.push({kind:'rpc',request});
    if(reply){
     const response=replyOverride??{version:1,deviceId,requestId,result:{status:'healthy'},effectOutcome:'completed'};
     queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify(response)+'\n'),true));
    }
   }
  };
  if(url.endsWith('/control.ashx'))queueMicrotask(()=>ws.emit('open'));
  else {const parsed=new URL(url);assert.equal(parsed.pathname,'/meshrelay.ashx');assert.equal(parsed.searchParams.get('nodeid'),nodeId);assert.equal(parsed.searchParams.get('tcpport'),'48790');assert.equal(parsed.searchParams.get('tcpaddr'),'127.0.0.1');assert.equal(parsed.searchParams.get('p'),'14');if(ready)queueMicrotask(()=>ws.emit('message',Buffer.from('c'),false));}
  assert.equal(options.rejectUnauthorized,true);
  assert.equal(options.headers['x-meshauth'],Buffer.from('operator').toString('base64')+','+Buffer.from('private').toString('base64'));
  sockets.push(ws);return ws;
 };
 const transport=new MeshRpcTransport({origin:config.origin,username:'operator',password:'private',webSocketFactory:factory,timeoutMs:1000,listTimeoutMs:1000});
 return {service:createMeshRpcService({config,transport,master}),calls,sockets};
}

test('Mesh relay invokes exact target once and treats only native result as a reply',async()=>{
 const {service,calls}=setup();const result=await service.call(base);
 assert.equal(result.targetReplyVerified,true);assert.deepEqual(result.result,{status:'healthy'});assert.equal(result.effectOutcome,'completed');
 assert.deepEqual(calls.map(x=>x.kind),['nodes','rpc']);
 const sent=calls[1].request;assert.deepEqual(Object.keys(sent).sort(),['args','deviceId','principal','proof','requestId','tool','version']);
 assert.equal(sent.deviceId,deviceId);assert.equal(sent.principal,principal);assert.equal(sent.proof,meshRpcProof(deriveMeshRecoveryKey(master,deviceId),sent));
 assert.equal(JSON.stringify(result).includes(master),false);assert.equal(JSON.stringify(result).includes(sent.proof),false);
});

test('offline node, wrong reply identity and contradictory result cannot report success',async()=>{
 const offline=setup({online:false});await assert.rejects(offline.service.call(base),{code:'MESH_NODE_OFFLINE',effectOutcome:'not_started'});assert.deepEqual(offline.calls.map(x=>x.kind),['nodes']);
 for(const reply of [
  {version:1,deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf',requestId,result:{status:'healthy'},effectOutcome:'completed'},
  {version:1,deviceId,requestId:'wrong-request',result:{status:'healthy'},effectOutcome:'completed'},
  {version:1,deviceId,requestId,result:{status:'healthy'},error:{code:'OK'},effectOutcome:'completed'},
  {version:1,deviceId,requestId,error:{code:'CUSTOM'},effectOutcome:'completed'}]){
  const candidate=setup({replyOverride:reply});await assert.rejects(candidate.service.call(base),{code:'MESH_RPC_REPLY_UNVERIFIED',effectOutcome:'unknown'});assert.equal(candidate.calls.filter(x=>x.kind==='rpc').length,1);
 }
});

test('timeout after relay send is unknown and never triggers a second dispatch',async()=>{
 const candidate=setup({reply:false});
 await assert.rejects(candidate.service.call(base),error=>error.code==='MESH_RPC_TIMEOUT'&&error.effectOutcome==='unknown'&&error.requestId===requestId&&error.deviceId===deviceId);
 assert.equal(candidate.calls.filter(x=>x.kind==='rpc').length,1);
 const before=setup({ready:false});await assert.rejects(before.service.call(base),{code:'MESH_RPC_TIMEOUT',effectOutcome:'not_started'});assert.equal(before.calls.filter(x=>x.kind==='rpc').length,0);
});

test('native error is preserved as an unverified effect, and bad inputs never reach Mesh',async()=>{
 const denied=setup({replyOverride:{version:1,deviceId,requestId,error:{code:'KILL_SWITCH_ACTIVE'},effectOutcome:'not_started'}});
 const value=await denied.service.call(base);assert.deepEqual(value.error,{code:'KILL_SWITCH_ACTIVE'});assert.equal(value.effectOutcome,'not_started');assert.equal(value.retrySafe,false);
 const candidate=setup();await assert.rejects(candidate.service.call({...base,tool:'PowerShell.exe'}),{code:'MESH_RPC_INPUT_INVALID'});assert.equal(candidate.calls.length,0);
 await assert.rejects(candidate.service.call({...base,deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf'}),{code:'MESH_DEVICE_NOT_ENROLLED'});assert.equal(candidate.calls.length,0);
 let deep={};for(let i=0;i<40;i++)deep={next:deep};
 await assert.rejects(candidate.service.call({...base,args:deep}),{code:'MESH_RPC_INPUT_TOO_LARGE'});
 await assert.rejects(candidate.service.call({...base,args:{payload:'x'.repeat(62000)}}),{code:'MESH_RPC_INPUT_TOO_LARGE'});
 const cycle={};cycle.self=cycle;await assert.rejects(candidate.service.call({...base,args:cycle}),{code:'MESH_RPC_INPUT_INVALID'});
 assert.equal(candidate.calls.length,0);
});

test('nested screen capture yields an MCP image block, while malformed image data is rejected',async()=>{
 const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082','hex').toString('base64');
 const response={version:1,deviceId,requestId,result:{mimeType:'image/png',data:png,width:1,height:1},effectOutcome:'completed'};
 const good=await setup({replyOverride:response}).service.call({...base,tool:'screen.capture'});
 const blocks=content(good,'mesh.recovery.call');assert.equal(blocks.length,2);assert.equal(blocks[1].type,'image');assert.equal(blocks[1].data,png);
 assert.equal(JSON.parse(blocks[0].text).result.data,undefined);assert.equal(JSON.parse(blocks[0].text).deviceId,deviceId);
 for(const corrupt of [{...response,result:{...response.result,mimeType:'text/plain'}},{...response,result:{...response.result,data:'not-base64'}}]){
  const value=await setup({replyOverride:corrupt}).service.call({...base,tool:'screen.capture'});
  assert.equal(value.error.code,'MESH_IMAGE_RESULT_INVALID');assert.equal(value.effectOutcome,'completed_result_unavailable');assert.equal(content(value,'mesh.recovery.call').length,1);
 }
});
