import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {connectionMcpHandler} from '../src/mcp.mjs';

const win='22222222-2222-4222-8222-222222222222';
const mac='11111111-1111-4111-8111-111111111111';
const path='C:\\Users\\Komlan\\Pictures\\owned-remote-observation.png';
const capabilities=['ui.snapshot','screen.capture','ui.click_element','ui.click_coordinates','ui.key'];
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==';
const pngBytes=Buffer.from(png,'base64');
const pngSha=createHash('sha256').update(pngBytes).digest('hex');

async function fixture(t){
 const rows=[{id:mac,platform:'darwin',status:'online',capabilities:[]},{id:win,platform:'win32',status:'online',capabilities:[...capabilities]}],calls=[];
 let responses={
  'ui.snapshot':{app:'Notepad',window:'Owned fixture',pid:100,windowNumber:1,elements:[{name:'Save',role:'button'}]},
  'screen.capture':{path,sha256:pngSha,bytes:pngBytes.length,mimeType:'image/png',data:png,width:1,height:1,inlineAvailable:true},
  'ui.click_element':{invoked:true},'ui.click_coordinates':{clicked:true},'ui.key':{sent:true}
 };
 const store={list:async()=>rows,call:async a=>{calls.push(a);const configured=responses[a.tool],value=typeof configured==='function'?configured(a):configured;return {...value,requestId:value?.requestId??a.requestId??randomUUID(),requestState:value?.requestState??(value?.pending?'queued':'completed')};}};
 const handler=connectionMcpHandler(store,{ownerToken:'synthetic-owner',defaultDeviceId:mac,surface:'hub'});
 const server=http.createServer((req,res)=>handler(req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const rpc=async(method,params={})=>{const response=await fetch('http://127.0.0.1:'+server.address().port+'/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const raw=await response.text();assert.equal(response.status,200,raw);return JSON.parse(raw.includes('data:')?raw.split('\n').findLast(line=>line.startsWith('data:')).slice(5):raw);};
 const call=async(name,args)=>{const response=await rpc('tools/call',{name,arguments:args});const wire=response.result;let value;try{value=JSON.parse(wire.content.filter(x=>x.type==='text').at(-1).text);}catch{value={error:{code:'MCP_INPUT_REJECTED'}};}return {wire,value};};
 return {rows,calls,store,rpc,call,set:(tool,value)=>{responses[tool]=value;}};
}

test('explicit remote desktop tools expose a routed online native screen and an MCP image',async t=>{
 const f=await fixture(t),listed=await f.rpc('tools/list');
 assert(listed.result.tools.some(x=>x.name==='remote.desktop.observe'));
 assert(listed.result.tools.some(x=>x.name==='remote.desktop.act'));
 const requestId=randomUUID(),{wire,value}=await f.call('remote.desktop.observe',{deviceId:win,path,expectedApp:'Notepad',requestId});
 assert.equal(wire.isError,undefined);assert.equal(wire.content.filter(x=>x.type==='image').length,1);
 assert.equal(value.data,undefined);assert.equal(value.imageDataReturnedSeparately,true);assert.equal(value.imageDelivered,true);
 assert.equal(value.snapshot.window,'Owned fixture');assert.equal(value.offlineFallback,false);
 assert.equal(value.observationScope,'SEQUENTIAL_NATIVE_UI_SNAPSHOT_AND_ORIGINAL_SCREEN_CAPTURE');
 assert.deepEqual(f.calls.map(x=>[x.deviceId,x.tool]),[[win,'ui.snapshot'],[win,'screen.capture']]);
 assert.deepEqual(f.calls[1].args,{path,returnBase64:true});assert.equal(f.calls[1].requestId,requestId);
 assert(f.calls.every(x=>x.principal===f.calls[0].principal));
});

test('offline, revoked and missing-capability targets never dispatch or fall back to Mac',async t=>{
 const f=await fixture(t);
 for(const status of ['offline','revoked']){
  f.rows[1].status=status;const {wire,value}=await f.call('remote.desktop.observe',{deviceId:win,path});
  assert.equal(wire.isError,true);assert.equal(value.error.code,status==='offline'?'DEVICE_OFFLINE':'DEVICE_UNKNOWN');
 }
 f.rows[1].status='online';f.rows[1].capabilities=['ui.snapshot'];
 const {wire,value}=await f.call('remote.desktop.observe',{deviceId:win,path});
 assert.equal(wire.isError,true);assert.equal(value.error.code,'REMOTE_DESKTOP_TOOLS_UNAVAILABLE');assert.equal(f.calls.length,0);
});

test('a native privacy or emergency-stop refusal prevents capture and input',async t=>{
 const f=await fixture(t);
 f.set('ui.snapshot',{error:{code:'PRIVATE_HUMAN_ACTIVE'}});
 const observed=await f.call('remote.desktop.observe',{deviceId:win,path});
 assert.equal(observed.wire.isError,true);assert.equal(observed.value.error.code,'PRIVATE_HUMAN_ACTIVE');
 assert.deepEqual(f.calls.map(x=>x.tool),['ui.snapshot']);
 f.set('ui.click_element',{error:{code:'KILL_SWITCH_ACTIVE'}});
 const acted=await f.call('remote.desktop.act',{deviceId:win,tool:'ui.click_element',args:{expectedApp:'Notepad',expectedPid:100,expectedWindowNumber:1,elementId:'owned'},requestId:randomUUID()});
 assert.equal(acted.wire.isError,true);assert.equal(acted.value.error.code,'KILL_SWITCH_ACTIVE');assert.equal(acted.value.verificationScope,'NATIVE_ERROR_OUTCOME_UNVERIFIED');
 assert.equal(f.calls.at(-1).deviceId,win);
});

test('remote input accepts only UI tools with an exact expected app and stable receipt identity',async t=>{
 const f=await fixture(t),requestId=randomUUID();
 for(const args of [
  {deviceId:win,tool:'shell.exec',args:{expectedApp:'Notepad',command:'whoami'},requestId},
  {deviceId:win,tool:'ui.click_element',args:{elementId:'owned'},requestId},
  {deviceId:win,tool:'ui.click_element',args:{expectedApp:'Notepad',operationId:randomUUID()},requestId}
 ]){
  const r=await f.call('remote.desktop.act',args);assert.equal(r.wire.isError,true);
 }
 assert.equal(f.calls.length,0);
 const {value}=await f.call('remote.desktop.act',{deviceId:win,tool:'ui.click_element',args:{expectedApp:'Notepad',expectedPid:100,expectedWindowNumber:1,elementId:'owned'},requestId});
 assert.equal(value.invoked,true);assert.equal(value.verificationScope,'NATIVE_TOOL_RESULT_ONLY');
 assert.deepEqual(f.calls[0].args,{expectedApp:'Notepad',expectedPid:100,expectedWindowNumber:1,elementId:'owned',operationId:requestId});
 assert.equal(f.calls[0].requestId,requestId);assert.equal(f.calls[0].deviceId,win);
});

test('oversized original capture exposes digest-bound continuation without claiming an image block',async t=>{
 const f=await fixture(t),sha256='b'.repeat(64);
 f.set('screen.capture',{path,sha256,bytes:1000000,mimeType:'image/png',width:3840,height:2160,inlineAvailable:false,inlineReason:'CAPTURE_EXCEEDS_INLINE_LIMIT',continuation:{tool:'filesystem.read',args:{path,encoding:'base64',byteOffset:0,byteLength:65536,expectedSha256:sha256}}});
 const {wire,value}=await f.call('remote.desktop.observe',{deviceId:win,path});
 assert.equal(wire.content.filter(x=>x.type==='image').length,0);
 assert.equal(value.imageDelivered,false);assert.equal(value.imageDelivery,'DIGEST_BOUND_FILE_CONTINUATION');
 assert.equal(value.continuation.args.expectedSha256,sha256);
});

test('the existing macOS PNG and bounded JPEG preview contracts remain observable',async t=>{
 const f=await fixture(t),macPath='/tmp/owned-remote-observation.png';
 f.rows[0].capabilities=['ui.snapshot','screen.capture'];
 f.set('ui.snapshot',{app:'Finder',pid:101,window:'Desktop',count:0,elements:[]});
 f.set('screen.capture',{path:macPath,bytes:pngBytes.length,mimeType:'image/png',captureMimeType:'image/png',data:png,imageBytes:pngBytes.length,preview:false});
 let r=await f.call('remote.desktop.observe',{deviceId:mac,path:macPath,expectedApp:'Finder'});
 assert.equal(r.wire.isError,undefined);assert.equal(r.value.imageDelivery,'INLINE_IMAGE');
 const jpeg=Buffer.from([0xff,0xd8,0xff,0xd9]).toString('base64');
 f.set('screen.capture',{path:macPath,bytes:1000000,mimeType:'image/jpeg',captureMimeType:'image/png',data:jpeg,imageBytes:4,preview:true,previewMaximumDimension:800});
 r=await f.call('remote.desktop.observe',{deviceId:mac,path:macPath,expectedApp:'Finder'});
 assert.equal(r.wire.isError,undefined);assert.equal(r.value.imageDelivery,'INLINE_PREVIEW');
 assert.equal(r.wire.content.filter(x=>x.type==='image').length,1);
});

test('malformed snapshot never advances to a capture or reports an observation',async t=>{
 const f=await fixture(t);
 for(const value of [{},{app:'Notepad',pid:100,window:'Owned fixture'},
  {app:'Other',pid:100,window:'Owned fixture',windowNumber:1,elements:[]},
  {app:'Notepad',pid:100,window:'Owned fixture',windowNumber:0,elements:[]},
  {app:'Notepad',pid:100,window:'Owned fixture',windowNumber:1,elements:[{}]},
  {app:'Notepad',pid:100,window:'Owned fixture',windowNumber:1,elements:[],requestState:'failed'}]){
  f.set('ui.snapshot',value);
  const r=await f.call('remote.desktop.observe',{deviceId:win,path,expectedApp:'Notepad'});
  assert.equal(r.wire.isError,true);assert.equal(r.value.error.code,'REMOTE_DESKTOP_SNAPSHOT_UNVERIFIED');
 }
 assert(f.calls.every(x=>x.tool==='ui.snapshot'));
});

test('malformed or contradictory capture never reports delivery or a digest-bound continuation',async t=>{
 const f=await fixture(t);
 for(const value of [{},
  {path,sha256:pngSha,bytes:pngBytes.length,mimeType:'image/png',width:1,height:1},
  {path,sha256:'a'.repeat(64),bytes:pngBytes.length,mimeType:'image/png',width:1,height:1,inlineAvailable:true,data:png},
  {path:'C:\\wrong.png',sha256:pngSha,bytes:pngBytes.length,mimeType:'image/png',width:1,height:1,inlineAvailable:true,data:png},
  {path,sha256:pngSha,bytes:pngBytes.length,mimeType:'image/png',width:1,height:1,inlineAvailable:true,data:png,requestId:randomUUID()},
  {path,sha256:pngSha,bytes:pngBytes.length,mimeType:'image/png',width:1,height:1,inlineAvailable:false,continuation:{tool:'filesystem.read',args:{path,encoding:'base64',byteOffset:0,byteLength:pngBytes.length,expectedSha256:'b'.repeat(64)}}}]){
  f.set('screen.capture',value);
  const r=await f.call('remote.desktop.observe',{deviceId:win,path,requestId:randomUUID()});
  assert.equal(r.wire.isError,true);assert.equal(r.value.error.code,'REMOTE_DESKTOP_CAPTURE_UNVERIFIED');
  assert.equal(r.value.effectOutcome,'unknown');assert.equal(r.value.outcomeVerified,undefined);
  assert.equal(r.wire.content.filter(x=>x.type==='image').length,0);
 }
});

test('empty or contradictory native input ACK stays unknown and retains its receipt identity',async t=>{
 const f=await fixture(t),requestId=randomUUID();
 for(const value of [{},{sent:false},{sent:true,target:{app:'Other',pid:100,windowNumber:1}},
  {sent:true,requestId:randomUUID()},{sent:true,requestState:'failed'}]){
  f.set('ui.key',value);
  const r=await f.call('remote.desktop.act',{deviceId:win,tool:'ui.key',args:{expectedApp:'Notepad',expectedPid:100,expectedWindowNumber:1,key:'Escape'},requestId});
  assert.equal(r.wire.isError,true);assert.equal(r.value.error.code,'REMOTE_DESKTOP_ACTION_UNVERIFIED');
  assert.equal(r.value.effectOutcome,'unknown');assert.equal(r.value.reconciliation.arguments.requestId,requestId);
  assert.notEqual(r.value.verificationScope,'NATIVE_TOOL_RESULT_ONLY');
 }
});

test('pending capture or input reports the existing receipt without blind retry',async t=>{
 const f=await fixture(t),requestId=randomUUID();
 f.set('screen.capture',{pending:true,requestId});
 const observed=await f.call('remote.desktop.observe',{deviceId:win,path,requestId});
 assert.equal(observed.value.effectOutcome,'unknown');assert.equal(observed.value.reconciliation.tool,'devices.receipt');
 assert.equal(observed.value.reconciliation.arguments.deviceId,win);
 assert.equal(f.calls.length,2);
 f.set('ui.key',{pending:true,requestId});
 const acted=await f.call('remote.desktop.act',{deviceId:win,tool:'ui.key',args:{expectedApp:'Notepad',expectedPid:100,expectedWindowNumber:1,key:'Escape'},requestId});
 assert.equal(acted.value.effectOutcome,'unknown');assert.equal(acted.value.reconciliation.arguments.requestId,requestId);
 assert.equal(f.calls.length,3);
 f.set('ui.key',{pending:true,requestId:randomUUID()});
 const mismatched=await f.call('remote.desktop.act',{deviceId:win,tool:'ui.key',args:{expectedApp:'Notepad',expectedPid:100,expectedWindowNumber:1,key:'Escape'},requestId});
 assert.equal(mismatched.wire.isError,true);assert.equal(mismatched.value.error.code,'REMOTE_DESKTOP_RECEIPT_UNVERIFIED');
 assert.equal(mismatched.value.reconciliation.arguments.requestId,requestId);
});
