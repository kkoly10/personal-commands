import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {connectionMcpHandler} from '../src/mcp.mjs';
import {createMeshKvmService} from '../src/mesh-kvm-mcp.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const ownerToken='synthetic-owner-token';
const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082','hex');
const image={path:'C:\\Users\\Komlan\\PersonalCommands\\mesh-kvm-captures\\mesh-kvm-6daee87e-5596-4229-b4ed-937c74b21a8e.png',mimeType:'image/png',bytes:png.length,
 sha256:createHash('sha256').update(png).digest('hex'),inlineAvailable:true,data:png.toString('base64'),imageDelivered:true,visualObservationVerified:true};
const window={app:'Notepad.exe',pid:101,window:'Owner document',windowNumber:2,elements:[{role:'Edit',elementId:'native-id'}]};
const reply=(call,result)=>({deviceId:call.deviceId,requestId:call.requestId,tool:call.tool,result,effectOutcome:'completed',targetReplyVerified:true});

test('dedicated observation uses only exact-device Mesh snapshot and digest-verified capture',async()=>{
 const calls=[],service=createMeshKvmService({async call(){throw Error('WRONG_PORT');},async kvmCall(call){calls.push(call);return reply(call,call.tool==='ui.snapshot'?window:image);}},{ownerToken});
 const requestId=randomUUID(),value=await service.observe({deviceId,requestId,expectedApp:'notepad',expectedWindow:'Owner'});
 assert.equal(value.observationVerified,true);assert.equal(value.result.data,image.data);assert.deepEqual(value.snapshot,window);
 assert.deepEqual(calls.map(call=>call.tool),['ui.snapshot','screen.capture']);
 assert.equal(calls[0].deviceId,deviceId);assert.notEqual(calls[0].requestId,requestId);
 assert.equal(calls[1].requestId,requestId);assert.deepEqual(calls[1].args,{returnBase64:true});
 assert.deepEqual(calls[0].args,{expectedApp:'notepad',expectedWindow:'Owner',includeValues:false,maxElements:300});
 assert(calls.every(call=>call.principal===createHash('sha256').update(ownerToken).digest('hex')));
});

test('target mismatch or target Stop refusal does not take a screen capture',async()=>{
 let calls=[];const service=createMeshKvmService({async kvmCall(call){calls.push(call);return reply(call,window);}},{ownerToken});
 const mismatch=await service.observe({deviceId,requestId:randomUUID(),expectedApp:'Calculator'});
 assert.equal(mismatch.error.code,'MESH_KVM_SNAPSHOT_UNVERIFIED');assert.deepEqual(calls.map(call=>call.tool),['ui.snapshot']);
 calls=[];const denied=createMeshKvmService({async kvmCall(call){calls.push(call);return {...reply(call,window),error:{code:'KILL_SWITCH_ACTIVE'},effectOutcome:'not_started'};}},{ownerToken});
 const refused=await denied.observe({deviceId,requestId:randomUUID()});
 assert.equal(refused.error.code,'KILL_SWITCH_ACTIVE');assert.equal(refused.observationVerified,false);assert.equal(refused.result,undefined);assert.deepEqual(calls.map(call=>call.tool),['ui.snapshot']);
});

test('missing image and ambiguous action receipt never claim control or retry',async()=>{
 const calls=[],service=createMeshKvmService({async kvmCall(call){calls.push(call);return reply(call,call.tool==='ui.snapshot'?window:{...image,imageDelivered:false,visualObservationVerified:false,data:undefined});}},{ownerToken});
 const observed=await service.observe({deviceId,requestId:randomUUID()});
 assert.equal(observed.error.code,'MESH_KVM_IMAGE_UNAVAILABLE');assert.equal(observed.observationVerified,false);assert.equal(calls.length,2);
 const requestId=randomUUID(),args={expectedApp:'Notepad',expectedPid:101,expectedWindowNumber:2,key:'Escape'};
 const acted=await service.act({deviceId,requestId,tool:'ui.key',args});
 assert.equal(acted.error.code,'MESH_KVM_ACTION_UNVERIFIED');assert.equal(acted.retrySafe,false);assert.equal(calls.length,3);
 const forged=createMeshKvmService({async kvmCall(call){return reply(call,call.tool==='ui.snapshot'?window:{...image,sha256:'a'.repeat(64)});}},{ownerToken});
 assert.equal((await forged.observe({deviceId,requestId:randomUUID()})).error.code,'MESH_KVM_IMAGE_UNAVAILABLE');
});

test('input is narrow, exact-window bound, and outcome claims only native delivery',async()=>{
 const calls=[],service=createMeshKvmService({async kvmCall(call){calls.push(call);return reply(call,{sent:true,target:{app:'Notepad.exe',pid:101,windowNumber:2}});}},{ownerToken});
 const requestId=randomUUID(),args={expectedApp:'Notepad',expectedPid:101,expectedWindowNumber:2,key:'Escape'};
 for(const candidate of [
  {tool:'system.admin.exec',args},
  {tool:'ui.key',args:{...args,expectedPid:undefined}},
  {tool:'ui.key',args:{...args,operationId:randomUUID()}},
  {tool:'ui.focus_app',args:{...args,app:'PowerShell'}}
 ])await assert.rejects(service.act({deviceId,requestId,...candidate}),/MESH_KVM_/);
 assert.equal(calls.length,0);
 const result=await service.act({deviceId,requestId,tool:'ui.key',args});
 assert.equal(result.verificationScope,'NATIVE_TOOL_RESULT_ONLY');assert.equal(result.effectOutcome,'completed');
 assert.equal(calls.length,1);assert.equal(calls[0].tool,'ui.key');assert.deepEqual(calls[0].args,args);
 const stopped=createMeshKvmService({async kvmCall(call){return {deviceId:call.deviceId,requestId:call.requestId,tool:call.tool,error:{code:'PRIVATE_HUMAN_ACTIVE'},effectOutcome:'not_started',retrySafe:false};}},{ownerToken});
 assert.equal((await stopped.act({deviceId,requestId:randomUUID(),tool:'ui.key',args})).error.code,'PRIVATE_HUMAN_ACTIVE');
});

test('KVM never falls back to ordinary Mesh RPC, and capture refusal suppresses snapshot metadata',async()=>{
 const isolated=createMeshKvmService({async call(){throw Error('ORDINARY_RPC_MUST_NOT_RUN');}},{ownerToken});
 await assert.rejects(isolated.observe({deviceId,requestId:randomUUID()}),{code:'MESH_KVM_NOT_CONFIGURED'});
 const denied=createMeshKvmService({async kvmCall(call){return call.tool==='ui.snapshot'?reply(call,window):{
  deviceId:call.deviceId,requestId:call.requestId,tool:call.tool,error:{code:'PRIVATE_HUMAN_ACTIVE'},
  effectOutcome:'not_started',retrySafe:false};}},{ownerToken});
 const value=await denied.observe({deviceId,requestId:randomUUID()});
 assert.equal(value.error.code,'PRIVATE_HUMAN_ACTIVE');
 assert.equal(value.snapshot,undefined);assert.equal(value.result,undefined);
 assert.equal(JSON.stringify(value).includes('Owner document'),false);
});

test('oversize KVM image uses only generated-path digest continuation and read-only pages',async()=>{
 const calls=[],oversize={...image,data:undefined,bytes:2*1024*1024+1,imageDelivered:false,
  visualObservationVerified:false,imageDelivery:'DIGEST_BOUND_CONTINUATION'};
 const pageData=png.subarray(0,32).toString('base64');
 const service=createMeshKvmService({async kvmCall(call){calls.push(call);
  if(call.tool==='ui.snapshot')return reply(call,window);
  if(call.tool==='screen.capture')return reply(call,oversize);
  return reply(call,{path:image.path,encoding:'base64',size:png.length,sourceSha256:image.sha256,
   byteOffset:0,bytesReturned:32,nextByteOffset:32,truncated:true,data:pageData});
 }},{ownerToken});
 const value=await service.observe({deviceId,requestId:randomUUID()});
 assert.equal(value.error.code,'MESH_KVM_IMAGE_UNAVAILABLE');assert.equal(value.snapshot,undefined);
 assert.equal(value.continuation.path,image.path);
 const args={deviceId,requestId:randomUUID(),path:image.path,sha256:image.sha256,byteOffset:0,byteLength:32};
 const page=await service.readCapture(args);
 assert.equal(page.capturePageVerified,true);assert.equal(page.wholeImageVerified,false);
 assert.equal(page.result.data,pageData);
 assert.deepEqual(calls.at(-1).args,{path:image.path,encoding:'base64',byteOffset:0,byteLength:32,expectedSha256:image.sha256});
 for(const path of ['C:\\Users\\Komlan\\Desktop\\other.png',image.path.replace('mesh-kvm-captures','other')])
  await assert.rejects(service.readCapture({...args,path,requestId:randomUUID()}),{code:'MESH_KVM_CAPTURE_PAGE_INVALID'});
 assert.equal(calls.length,3);
 const denied=createMeshKvmService({async kvmCall(call){return {...reply(call,{}),error:{code:'KILL_SWITCH_ACTIVE'},effectOutcome:'not_started'};}},{ownerToken});
 assert.equal((await denied.readCapture({...args,requestId:randomUUID()})).error.code,'KILL_SWITCH_ACTIVE');
});

test('MCP exposes explicit Mesh KVM bindings independently of the offline device database',async t=>{
 const calls=[],meshRecovery={async call(){throw Error('WRONG_PORT');},async kvmCall(call){calls.push(call);return reply(call,call.tool==='ui.snapshot'?window:call.tool==='screen.capture'?image:{sent:true,target:{app:'Notepad',pid:101,windowNumber:2}});}};
 const store={list:async()=>{throw Error('DEVICE_DATABASE_OFFLINE');},call:async()=>{throw Error('MUST_NOT_USE_DEVICE_DISPATCH');}};
 const handler=connectionMcpHandler(store,{defaultDeviceId:randomUUID(),ownerToken,meshRecovery});
 const server=http.createServer((req,res)=>handler(req,res));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const rpc=async(method,params={})=>{
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  assert.equal(response.status,200);const text=await response.text();return JSON.parse(text.includes('data:')?text.split('\n').findLast(line=>line.startsWith('data:')).slice(5):text);
 };
 const listed=await rpc('tools/list');assert(listed.result.tools.some(row=>row.name==='mesh.kvm.observe'));assert(listed.result.tools.some(row=>row.name==='mesh.kvm.act'));assert(listed.result.tools.some(row=>row.name==='mesh.kvm.read_capture'));
 const requestId=randomUUID(),observation=await rpc('tools/call',{name:'mesh.kvm.observe',arguments:{deviceId,requestId}});
 assert.equal(observation.result.content.filter(row=>row.type==='image').length,1);
 const text=JSON.parse(observation.result.content.find(row=>row.type==='text').text);
 assert.equal(text.observationVerified,true);assert.equal(text.result.imageDataReturnedSeparately,true);assert.equal(text.result.data,undefined);
 const action=await rpc('tools/call',{name:'mesh.kvm.act',arguments:{deviceId,requestId:randomUUID(),tool:'ui.key',args:{expectedApp:'Notepad',expectedPid:101,expectedWindowNumber:2,key:'Escape'}}});
 assert.equal(JSON.parse(action.result.content[0].text).verificationScope,'NATIVE_TOOL_RESULT_ONLY');
 assert.deepEqual(calls.map(call=>call.tool),['ui.snapshot','screen.capture','ui.key']);
});
