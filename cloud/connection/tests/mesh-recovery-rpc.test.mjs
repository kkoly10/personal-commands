import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHash,createHmac} from 'node:crypto';
import {deriveMeshRecoveryKey,issueMeshRecoveryKey} from '../src/mesh-recovery-key.mjs';
import {MeshRpcTransport,createMeshRpcService,meshRpcProof,meshLocateProof} from '../src/mesh-recovery-rpc.mjs';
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
 const locate={version:1,kind:'locate',deviceId,nonce:requestId};
 const encoded=`{"deviceId":"${deviceId}","kind":"locate","nonce":"${requestId}","version":1}`;
 assert.equal(meshLocateProof(credential,locate),createHmac('sha256',credential).update('pc-mesh-locate-v1:'+encoded).digest('base64url'));
 assert.equal(meshLocateProof(credential,locate,true),createHmac('sha256',credential).update('pc-mesh-locate-response-v1:'+encoded).digest('base64url'));
});

function dynamicSetup({matchedNodes=[1],online=[true,true,true],forged=false,port=48790}={}){
 const nodes=['A','C','D'].map(letter=>'node//'+letter.repeat(64)),calls=[];
 const dynamicConfig=parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,devices:{}}));
 const credential=deriveMeshRecoveryKey(master,deviceId);
 const factory=(url,options)=>{
  const ws=new EventEmitter();ws.terminate=()=>{};
  ws.send=(value,sendOptions,callback)=>{
   (typeof sendOptions==='function'?sendOptions:callback)?.();
   if(url.endsWith('/control.ashx')){
    const request=JSON.parse(value);calls.push({kind:'inventory'});
    queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify({action:'nodes',responseid:request.responseid,nodes:{[groupId]:nodes.map((id,i)=>({_id:id,conn:online[i]?1:0}))}})),false));
    return;
   }
   assert.equal(new URL(url).searchParams.get('tcpport'),String(port));
   const index=nodes.indexOf(new URL(url).searchParams.get('nodeid')),request=JSON.parse(value.toString());
   if(request.kind==='locate'){
    calls.push({kind:'locate',index,request});
    const matched=matchedNodes.includes(index),response=matched?{version:1,kind:'locate',deviceId,nonce:request.nonce,matched:true,proof:forged?'wrong':meshLocateProof(credential,request,true)}:
     {version:1,kind:'locate',nonce:request.nonce,matched:false};
    queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify(response)+'\n'),true));
   }else{
    calls.push({kind:'effect',index,request});
    queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify({version:1,deviceId,requestId:request.requestId,result:{status:'healthy'},effectOutcome:'completed'})+'\n'),true));
   }
  };
  if(url.endsWith('/control.ashx'))queueMicrotask(()=>ws.emit('open'));
  else queueMicrotask(()=>ws.emit('message',Buffer.from('c'),false));
  assert.equal(options.rejectUnauthorized,true);return ws;
 };
 const transport=new MeshRpcTransport({origin:dynamicConfig.origin,username:'operator',password:'private',port,webSocketFactory:factory,timeoutMs:1000,listTimeoutMs:1000});
 return {service:createMeshRpcService({config:dynamicConfig,transport,master}),calls,nodes};
}

test('new owner-paired node is located by HMAC proof without a per-device mapping or unrelated tool call',async()=>{
 const f=dynamicSetup(),receipt=await f.service.call(base);
 assert.equal(receipt.effectOutcome,'completed');assert.equal(receipt.targetReplyVerified,true);
 assert.deepEqual(f.calls.filter(row=>row.kind==='locate').map(row=>row.index),[0,1,2]);
 assert.deepEqual(f.calls.filter(row=>row.kind==='effect').map(row=>row.index),[1]);
 assert.equal(f.calls.find(row=>row.kind==='effect').request.proof,meshRpcProof(deriveMeshRecoveryKey(master,deviceId),f.calls.find(row=>row.kind==='effect').request));
});

test('absent, offline, forged, and duplicate native identity never dispatch a tool',async()=>{
 for(const candidate of [
  {options:{matchedNodes:[]},code:'MESH_DEVICE_NOT_ENROLLED'},
  {options:{matchedNodes:[1],online:[true,false,true]},code:'MESH_DEVICE_NOT_ENROLLED'},
  {options:{matchedNodes:[1],forged:true},code:'MESH_DISCOVERY_UNAVAILABLE'},
  {options:{matchedNodes:[0,1]},code:'MESH_DEVICE_AMBIGUOUS'}]){
  const f=dynamicSetup(candidate.options);await assert.rejects(f.service.call(base),{code:candidate.code});
  assert.equal(f.calls.filter(row=>row.kind==='effect').length,0);
 }
});

test('independent disabled-device list revokes dynamic recovery before Mesh discovery',async()=>{
 const denied=parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,devices:{},disabledDevices:[deviceId]}));
 let calls=0;const service=createMeshRpcService({config:denied,master,transport:{locate:async()=>{calls++;return nodeId;},call:async()=>{calls++;throw Error('unexpected');}}});
 await assert.rejects(service.call(base),{code:'MESH_DEVICE_DISABLED'});assert.equal(calls,0);
 for(const invalid of [[deviceId,deviceId],[deviceId,'invalid'],'all']){
  assert.throws(()=>parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,devices:{},disabledDevices:invalid})),{code:'MESH_CONFIG_INVALID'});
 }
});

function setup({online=true,reply=true,replyOverride=null,ready=true,extraNodes=[],port=48790}={}){
 const calls=[],sockets=[];
 const factory=(url,options)=>{
  const ws=new EventEmitter();ws.terminate=()=>{};ws.send=(value,sendOptions,callback)=>{
   const done=typeof sendOptions==='function'?sendOptions:callback;done?.();
   if(url.endsWith('/control.ashx')){
    const message=JSON.parse(value);calls.push({kind:'nodes',message});
    queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify({action:'nodes',responseid:message.responseid,nodes:{[groupId]:[{_id:nodeId,conn:online?1:0},...extraNodes]}})),false));
   }else{
    const request=JSON.parse(value.toString());calls.push({kind:'rpc',request});
    if(reply){
     const response=typeof replyOverride==='function'?replyOverride(request):replyOverride??{version:1,deviceId,requestId,result:{status:'healthy'},effectOutcome:'completed'};
     queueMicrotask(()=>ws.emit('message',Buffer.from(JSON.stringify(response)+'\n'),true));
    }
   }
  };
  if(url.endsWith('/control.ashx'))queueMicrotask(()=>ws.emit('open'));
  else {const parsed=new URL(url);assert.equal(parsed.pathname,'/meshrelay.ashx');assert.equal(parsed.searchParams.get('nodeid'),nodeId);assert.equal(parsed.searchParams.get('tcpport'),String(port));assert.equal(parsed.searchParams.get('tcpaddr'),'127.0.0.1');assert.equal(parsed.searchParams.get('p'),'14');if(ready)queueMicrotask(()=>ws.emit('message',Buffer.from('c'),false));}
  assert.equal(options.rejectUnauthorized,true);
  assert.equal(options.headers['x-meshauth'],Buffer.from('operator').toString('base64')+','+Buffer.from('private').toString('base64'));
  sockets.push(ws);return ws;
 };
 const transport=new MeshRpcTransport({origin:config.origin,username:'operator',password:'private',port,webSocketFactory:factory,timeoutMs:1000,listTimeoutMs:1000});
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

test('ordinary recovery stays on 48790 and explicit KVM routes both discovery and effects to 48791',async()=>{
 const ordinary=setup();await ordinary.service.call(base);
 const kvm=setup({port:48791});await kvm.service.call({...base,tool:'ui.snapshot'});
 const dynamic=dynamicSetup({port:48791});await dynamic.service.call({...base,tool:'ui.snapshot'});
 assert.equal(ordinary.calls.filter(row=>row.kind==='rpc').length,1);
 assert.equal(kvm.calls.filter(row=>row.kind==='rpc').length,1);
 assert.equal(dynamic.calls.filter(row=>row.kind==='effect').length,1);
 assert.throws(()=>new MeshRpcTransport({origin:config.origin,username:'operator',password:'private',port:48792}),{code:'MESH_RPC_CONFIG_INVALID'});
});

test('a malformed unrelated Mesh inventory row does not break an existing exact static binding',async()=>{
 const f=setup({extraNodes:[{_id:'unrelated legacy node',conn:1}]});
 const result=await f.service.call(base);assert.equal(result.effectOutcome,'completed');
 assert.equal(f.calls.filter(row=>row.kind==='rpc').length,1);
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

test('native error receipt is identity-verified without claiming an effect, and bad inputs never reach Mesh',async()=>{
 const denied=setup({replyOverride:{version:1,deviceId,requestId,error:{code:'KILL_SWITCH_ACTIVE'},effectOutcome:'not_started'}});
 const value=await denied.service.call(base);assert.deepEqual(value.error,{code:'KILL_SWITCH_ACTIVE'});assert.equal(value.effectOutcome,'not_started');assert.equal(value.retrySafe,false);assert.equal(value.targetReplyVerified,true);
 const candidate=setup();await assert.rejects(candidate.service.call({...base,tool:'PowerShell.exe'}),{code:'MESH_RPC_INPUT_INVALID'});assert.equal(candidate.calls.length,0);
 await assert.rejects(candidate.service.call({...base,deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf'}),{code:'MESH_DISCOVERY_UNAVAILABLE'});
 assert.equal(candidate.calls.filter(row=>row.kind==='rpc'&&row.request.kind!=='locate').length,0);
 const discoveryCalls=candidate.calls.length;
 let deep={};for(let i=0;i<40;i++)deep={next:deep};
 await assert.rejects(candidate.service.call({...base,args:deep}),{code:'MESH_RPC_INPUT_TOO_LARGE'});
 await assert.rejects(candidate.service.call({...base,args:{payload:'x'.repeat(62000)}}),{code:'MESH_RPC_INPUT_TOO_LARGE'});
 const cycle={};cycle.self=cycle;await assert.rejects(candidate.service.call({...base,args:cycle}),{code:'MESH_RPC_INPUT_INVALID'});
 assert.equal(candidate.calls.length,discoveryCalls);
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

test('large capture uses one saved PNG and digest-bound read pages to emit an actual image',async()=>{
 const bytes=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082','hex');
 const sha256=createHash('sha256').update(bytes).digest('hex'),path='C:\\Users\\Komlan\\Desktop\\owned.png';
 const seen=[];
 const replyForRequest=request=>{
  seen.push(request);
  if(request.tool==='screen.capture')return {version:1,deviceId,requestId:request.requestId,result:{path,bytes:bytes.length,sha256,mimeType:'image/png',inlineAvailable:false},effectOutcome:'completed'};
  const offset=request.args.byteOffset,chunk=bytes.subarray(offset,offset+31),next=offset+chunk.length;
  return {version:1,deviceId,requestId:request.requestId,result:{path,encoding:'base64',size:bytes.length,sourceSha256:sha256,byteOffset:offset,
   bytesReturned:chunk.length,nextByteOffset:next<bytes.length?next:null,truncated:next<bytes.length,data:chunk.toString('base64')},effectOutcome:'completed'};
 };
 const value=await setup({replyOverride:replyForRequest}).service.call({...base,tool:'screen.capture',args:{path,returnBase64:true}});
 assert.equal(value.effectOutcome,'completed');assert.equal(value.result.imageDelivery,'HASH_VERIFIED_MESH_CONTINUATION');
 assert.equal(value.result.visualObservationVerified,true);assert.equal(value.result.data,bytes.toString('base64'));
 assert.equal(content(value,'mesh.recovery.call')[1].type,'image');
 assert.equal(seen[0].args.returnBase64,false);assert(seen.slice(1).every(row=>row.tool==='filesystem.read'&&row.args.expectedSha256===sha256));
 assert(seen.length>2);
});

test('sidecar-generated capture path is accepted only when omitted by caller and its pages match the digest',async()=>{
 const bytes=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082','hex');
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const path='C:\\Users\\Komlan\\PersonalCommands\\mesh-kvm-captures\\mesh-kvm-6daee87e-5596-4229-b4ed-937c74b21a8e.png';
 const seen=[];
 const replyForRequest=request=>{
  seen.push(request);
  if(request.tool==='screen.capture')return {version:1,deviceId,requestId:request.requestId,result:{path,bytes:bytes.length,sha256,mimeType:'image/png',inlineAvailable:false},effectOutcome:'completed'};
  const offset=request.args.byteOffset,chunk=bytes.subarray(offset,offset+31),next=offset+chunk.length;
  return {version:1,deviceId,requestId:request.requestId,result:{path,encoding:'base64',size:bytes.length,sourceSha256:sha256,byteOffset:offset,
   bytesReturned:chunk.length,nextByteOffset:next<bytes.length?next:null,truncated:next<bytes.length,data:chunk.toString('base64')},effectOutcome:'completed'};
 };
 const result=await setup({replyOverride:replyForRequest}).service.call({...base,tool:'screen.capture',args:{returnBase64:true}});
 assert.equal(result.result.imageDelivered,true);assert.equal(result.result.visualObservationVerified,true);
 assert.equal(result.result.data,bytes.toString('base64'));
 assert.deepEqual(seen[0].args,{returnBase64:false});
 assert(seen.slice(1).every(row=>row.tool==='filesystem.read'&&row.args.path===path&&row.args.expectedSha256===sha256));
});

test('omitted capture path never expands Mesh readback to an arbitrary or malformed file',async()=>{
 const badPaths=[
  'C:\\Users\\Komlan\\Desktop\\owned.png',
  'C:\\Users\\Komlan\\PersonalCommands\\mesh-kvm-captures\\other.png',
  'C:\\Users\\Komlan\\PersonalCommands\\mesh-kvm-captures\\..\\mesh-kvm-6daee87e-5596-4229-b4ed-937c74b21a8e.png',
  '\\\\server\\share\\PersonalCommands\\mesh-kvm-captures\\mesh-kvm-6daee87e-5596-4229-b4ed-937c74b21a8e.png'
 ];
 for(const path of badPaths){
  const f=setup({replyOverride:request=>({version:1,deviceId,requestId:request.requestId,result:{path,bytes:68,sha256:'a'.repeat(64),mimeType:'image/png',inlineAvailable:false},effectOutcome:'completed'})});
  const result=await f.service.call({...base,tool:'screen.capture',args:{returnBase64:true}});
  assert.equal(result.error.code,'MESH_IMAGE_RESULT_INVALID');assert.equal(result.effectOutcome,'completed_result_unavailable');
  assert.equal(result.capture,undefined);
  assert.equal(f.calls.filter(row=>row.kind==='rpc').length,1);
 }
});

test('oversize and contradictory pages never claim visual observation or recapture',async()=>{
 const path='C:\\Users\\Komlan\\Desktop\\owned.png',sha256='a'.repeat(64);
 const large=setup({replyOverride:request=>({version:1,deviceId,requestId:request.requestId,result:{path,bytes:2*1024*1024+1,sha256,mimeType:'image/png',inlineAvailable:false},effectOutcome:'completed'})});
 const big=await large.service.call({...base,tool:'screen.capture',args:{path,returnBase64:true}});
 assert.equal(big.result.imageDelivered,false);assert.equal(big.result.imageDelivery,'DIGEST_BOUND_CONTINUATION');assert.equal(big.result.visualObservationVerified,false);
 assert.equal(content(big,'mesh.recovery.call').length,1);assert.equal(large.calls.filter(row=>row.kind==='rpc').length,1);
 const corrupt=setup({replyOverride:request=>request.tool==='screen.capture'?{version:1,deviceId,requestId:request.requestId,result:{path,bytes:68,sha256,mimeType:'image/png',inlineAvailable:false},effectOutcome:'completed'}:
  {version:1,deviceId,requestId:request.requestId,result:{path,encoding:'base64',size:68,sourceSha256:'b'.repeat(64),byteOffset:0,bytesReturned:2,nextByteOffset:2,truncated:true,data:'AAE='},effectOutcome:'completed'}});
 const partial=await corrupt.service.call({...base,tool:'screen.capture',args:{path,returnBase64:true}});
 assert.equal(partial.error.code,'MESH_IMAGE_READBACK_UNAVAILABLE');assert.equal(partial.readbackReasonCode,'MESH_IMAGE_PAGE_UNVERIFIED');
 assert.equal(partial.effectOutcome,'completed_result_unavailable');assert.equal(partial.capture.visualObservationVerified,false);
 assert.equal(content(partial,'mesh.recovery.call').length,1);assert.equal(corrupt.calls.filter(row=>row.kind==='rpc').length,2);
});
