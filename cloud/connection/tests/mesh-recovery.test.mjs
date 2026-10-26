import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {MeshControlTransport,createMeshRecoveryService,meshDiagnosticScript,parseMeshRecoveryConfig} from '../src/mesh-recovery.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const requestId='3ac14188-e35e-44ef-8fa6-4f96bf1b4266';
const groupId='mesh//'+'B'.repeat(64);
const nodeId='node//'+'A'.repeat(64);
const entry={nodeId,stateDir:'C:\\Users\\Komlan\\.personal-commands-device\\runtime',expectedUser:'DESKTOP-MROET3A\\Komlan'};
const raw=devices=>JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,devices});
const config=parseMeshRecoveryConfig(raw({[deviceId]:entry}));
const packet=(value)=>Buffer.from(JSON.stringify(value));
const goodResult=(id=requestId,verified=true)=>'PC_MESH_RESULT:'+JSON.stringify({version:1,deviceId,requestId:id,diagnostic:'identity',verified,reasonCode:verified?'OK':'KILL_SWITCH_ACTIVE',...(verified?{data:{computer:'DESKTOP-MROET3A',user:entry.expectedUser}}:{})});

test('independent enrollment rejects target aliases, malformed paths and hostile origins',()=>{
 assert.equal(config.devices[deviceId].nodeId,nodeId);
 const alias='node//'+Buffer.from(Buffer.from('A'.repeat(64).replaceAll('@','+').replaceAll('$','/'),'base64')).toString('base64').replaceAll('+','@').replaceAll('/','$');
 assert.equal(alias,nodeId);
 const hex=Buffer.from('A'.repeat(64),'base64').toString('hex');
 assert.throws(()=>parseMeshRecoveryConfig(raw({[deviceId]:entry,'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf':{...entry,nodeId:hex}})),{code:'MESH_CONFIG_INVALID'});
 for(const change of [{stateDir:'C:\\Temp'}, {stateDir:'C:\\Users\\Komlan\\.personal-commands-device\\runtime\\..'}, {expectedUser:'Komlan'}, {nodeId:'node//short'}])assert.throws(()=>parseMeshRecoveryConfig(raw({[deviceId]:{...entry,...change}})),{code:'MESH_CONFIG_INVALID'});
 for(const origin of ['http://remote.example','https://remote.example/path','https://user@remote.example','https://remote.example?x=1'])assert.throws(()=>parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin,groupId,devices:{[deviceId]:entry}})),{code:'MESH_CONFIG_INVALID'});
});

test('RPC-only node mapping does not guess diagnostic Windows identity',async()=>{
 const rpcOnly=parseMeshRecoveryConfig(raw({[deviceId]:{nodeId}}));
 assert.deepEqual(rpcOnly.devices[deviceId],{nodeId});
 assert.throws(()=>parseMeshRecoveryConfig(raw({[deviceId]:{nodeId,stateDir:entry.stateDir}})),{code:'MESH_CONFIG_INVALID'});
 assert.throws(()=>parseMeshRecoveryConfig(raw({[deviceId]:{nodeId,expectedUser:entry.expectedUser}})),{code:'MESH_CONFIG_INVALID'});
 const service=createMeshRecoveryService({config:rpcOnly,transport:{diagnostic:()=>{throw Error('should not dispatch');}}});
 await assert.rejects(service.inspect({deviceId,requestId,diagnostic:'identity'}),{code:'MESH_DIAGNOSTIC_NOT_ENROLLED'});
});

test('target script uses fixed diagnostics and rechecks local stop and privacy',()=>{
 const script=meshDiagnosticScript({deviceId,requestId,entry,diagnostic:'windows_version'});
 assert.match(script,/Win32_OperatingSystem/);
 assert.equal(script.match(/KILL_SWITCH/g).length>=2,true);
 assert.equal(script.match(/PRIVATE_HUMAN/g).length>=2,true);
 assert.match(script,/full-control\.json/);
 assert.match(script,/MESH_TARGET_USER_CHANGED/);
 assert.match(script,/identity -ine/);
 assert.match(script,/updatedAt -cnotmatch '\^\\d\{4\}/);
 assert.match(script,/DateTimeOffset|datetimeoffset/);
 assert.match(script,/PC_MESH_RESULT:/);
 assert.throws(()=>meshDiagnosticScript({deviceId,requestId,entry,diagnostic:'Invoke-Expression'}),{code:'MESH_INPUT_INVALID'});
 assert.throws(()=>meshDiagnosticScript({deviceId,requestId,entry:{...entry,stateDir:'C:\\Temp'},diagnostic:'identity'}),{code:'MESH_INPUT_INVALID'});
});

function fakeTransport({online=true,group=true,result=goodResult(),reply=true,duplicateNodes=false}={}){
 let ws,calls=[];
 const webSocketFactory=(url,options)=>{
  ws=new EventEmitter();ws.terminate=()=>{};
  ws.send=(text,callback)=>{
   const msg=JSON.parse(text);calls.push(msg);callback?.();
   if(msg.action==='nodes')queueMicrotask(()=>{
    const response={action:'nodes',responseid:msg.responseid,nodes:{[groupId]:group?[{_id:nodeId,conn:online?1:0}]:[]}};
    ws.emit('message',packet(response));if(duplicateNodes)ws.emit('message',packet(response));
   });
   if(msg.action==='runcommands'&&reply)queueMicrotask(()=>ws.emit('message',packet({action:'runcommands',responseid:msg.responseid,result})));
  };
  queueMicrotask(()=>ws.emit('open'));
  assert.equal(url,'wss://remote.example/control.ashx');
  assert.equal(options.rejectUnauthorized,true);
  assert.equal(options.headers['x-meshauth'],Buffer.from('owner').toString('base64')+','+Buffer.from('secret').toString('base64'));
  return ws;
 };
 const transport=new MeshControlTransport({origin:config.origin,username:'owner',password:'secret',webSocketFactory,timeoutMs:1000});
 return {transport,calls};
}

test('direct Mesh transport returns exact target result with no hub store call',async()=>{
 const {transport,calls}=fakeTransport({duplicateNodes:true});
 const service=createMeshRecoveryService({config,transport});
 const result=await service.inspect({deviceId,requestId,diagnostic:'identity'});
 assert.equal(result.outcomeVerified,true);
 assert.equal(result.data.computer,'DESKTOP-MROET3A');
 assert.deepEqual(calls.map(x=>x.action),['nodes','runcommands']);
 assert.notEqual(calls[0].responseid,calls[1].responseid);
 assert.deepEqual(calls[1].nodeids,[nodeId]);
 assert.equal(calls[1].runAsUser,2);
 assert.equal(calls[1].reply,true);
});

test('wrong or offline node never receives a command',async()=>{
 for(const setup of [{online:false},{group:false}]){
  const {transport,calls}=fakeTransport(setup),service=createMeshRecoveryService({config,transport});
  await assert.rejects(service.inspect({deviceId,requestId,diagnostic:'identity'}),{code:setup.online===false?'MESH_NODE_OFFLINE':'MESH_NODE_SCOPE_UNVERIFIED'});
  assert.deepEqual(calls.map(x=>x.action),['nodes']);
 }
});

test('fresh owner Stop produces a denied result and no diagnostic data',async()=>{
 const {transport}=fakeTransport({result:goodResult(requestId,false)});
 const result=await createMeshRecoveryService({config,transport}).inspect({deviceId,requestId,diagnostic:'identity'});
 assert.deepEqual(result,{deviceId,requestId,diagnostic:'identity',error:{code:'KILL_SWITCH_ACTIVE'},outcomeVerified:false});
});

test('contradictory and missing replies never count as complete or replay',async()=>{
 const wrong=fakeTransport({result:goodResult('2f1e7d73-cab8-4faa-81b0-4676828a9af0')});
 await assert.rejects(createMeshRecoveryService({config,transport:wrong.transport}).inspect({deviceId,requestId,diagnostic:'identity'}),{code:'MESH_RESULT_UNVERIFIED'});
 assert.equal(wrong.calls.filter(x=>x.action==='runcommands').length,1);
 const missing=fakeTransport({reply:false});
 await assert.rejects(createMeshRecoveryService({config,transport:missing.transport}).inspect({deviceId,requestId,diagnostic:'identity'}),{code:'MESH_RESPONSE_TIMEOUT',effectOutcome:'unknown'});
 assert.equal(missing.calls.filter(x=>x.action==='runcommands').length,1);
});

test('false success, extra fields, wrong identity and duplicate result lines are rejected',async()=>{
 const baseline={version:1,deviceId,requestId,diagnostic:'identity',verified:true,reasonCode:'OK',data:{computer:'DESKTOP-MROET3A',user:entry.expectedUser}};
 const corrupt=[
  {...baseline,verified:false,data:undefined},
  {...baseline,unexpected:true},
  {...baseline,data:{...baseline.data,user:'OTHER\\User'}},
  {...baseline,reasonCode:'CUSTOM_SUCCESS'},
  {...baseline,data:{computer:'DESKTOP-MROET3A',user:entry.expectedUser,extra:'leak'}}
 ];
 for(const result of corrupt){
  const setup=fakeTransport({result:'PC_MESH_RESULT:'+JSON.stringify(result)});
  await assert.rejects(createMeshRecoveryService({config,transport:setup.transport}).inspect({deviceId,requestId,diagnostic:'identity'}),{code:'MESH_RESULT_UNVERIFIED',effectOutcome:'unknown'});
  assert.equal(setup.calls.filter(x=>x.action==='runcommands').length,1);
 }
 const duplicate=fakeTransport({result:goodResult()+'\n'+goodResult()});
 await assert.rejects(createMeshRecoveryService({config,transport:duplicate.transport}).inspect({deviceId,requestId,diagnostic:'identity'}),{code:'MESH_RESULT_UNVERIFIED'});
});

test('per-process target serialization refuses overlapping probes before a second dispatch',async()=>{
 const setup=fakeTransport({reply:false});
 const service=createMeshRecoveryService({config,transport:setup.transport});
 const first=service.inspect({deviceId,requestId,diagnostic:'identity'});
 await new Promise(resolve=>setImmediate(resolve));
 await assert.rejects(service.inspect({deviceId,requestId:'0196d23a-5920-48b8-9826-cc8e9a4a7e96',diagnostic:'identity'}),{code:'MESH_TARGET_BUSY',effectOutcome:'not_started'});
 await assert.rejects(first,{code:'MESH_RESPONSE_TIMEOUT',effectOutcome:'unknown'});
 assert.equal(setup.calls.filter(x=>x.action==='runcommands').length,1);
});

test('unenrolled device and invalid operation are refused before transport',async()=>{
 const {transport,calls}=fakeTransport(),service=createMeshRecoveryService({config,transport});
 await assert.rejects(service.inspect({deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf',requestId,diagnostic:'identity'}),{code:'MESH_DEVICE_NOT_ENROLLED'});
 await assert.rejects(service.inspect({deviceId,requestId,diagnostic:'shell'}),{code:'MESH_INPUT_INVALID'});
 assert.equal(calls.length,0);
});
