import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DeviceHub} from '../src/devices/hub.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
const principal='a'.repeat(64);
async function fixture(t,options={}){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-devices-'));
  const hub=await new DeviceHub({stateDir:dir,...options}).init();
  t.after(async()=>{hub.close();await fs.rm(dir,{recursive:true,force:true});});
  const invite=hub.invite({label:'Windows fixture',platform:'win32'});
  const paired=await hub.enroll({...invite,platform:'win32',hostname:'fixture',capabilities:['system.info','filesystem.write']});
  return {hub,dir,invite,...paired};
}
test('one-use invitations and hashed credentials survive hub restart',async t=>{
 const f=await fixture(t);
 await assert.rejects(f.hub.enroll({...f.invite,platform:'win32'}),{code:'PAIRING_INVALID_OR_EXPIRED'});
 const saved=await fs.readFile(path.join(f.dir,'devices.json'),'utf8');assert(!saved.includes(f.token));
 const restored=await new DeviceHub({stateDir:f.dir}).init();assert.equal(restored.list()[0].status,'offline');
 assert.equal(restored.authenticate(f.deviceId,f.token).hostname,'fixture');restored.close();
});
test('expired or wrong-platform invitations never enroll',async t=>{
 let now=100;const f=await fixture(t,{now:()=>now});
 const invitation=f.hub.invite({label:'expires',platform:'win32',ttlMs:1000});now+=1001;
 await assert.rejects(f.hub.enroll({...invitation,platform:'win32'}),{code:'PAIRING_INVALID_OR_EXPIRED'});
 const other=f.hub.invite({label:'wrong',platform:'win32'});
 await assert.rejects(f.hub.enroll({...other,platform:'darwin'}),{code:'PAIRING_INVALID_OR_EXPIRED'});
});
test('wrong tokens cannot poll, return results or impersonate another device',async t=>{
 const f=await fixture(t);assert.throws(()=>f.hub.poll(f.deviceId,'wrong','s'),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
 assert.throws(()=>f.hub.complete(f.deviceId,'wrong',{}),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
});
test('explicit offline targets never fall back',async t=>{
 const f=await fixture(t);assert.throws(()=>f.hub.call({deviceId:f.deviceId,tool:'system.info',principal}),{code:'DEVICE_OFFLINE'});
 assert.throws(()=>f.hub.call({deviceId:'another',tool:'system.info',principal}),{code:'DEVICE_UNKNOWN_OR_REVOKED'});
});
test('only the dispatched device and session can complete one request',async t=>{
 const f=await fixture(t),poll=f.hub.poll(f.deviceId,f.token,'session-1');
 const result=f.hub.call({deviceId:f.deviceId,tool:'system.info',principal});const job=await poll;
 assert.throws(()=>f.hub.complete(f.deviceId,f.token,{id:job.id,session:'wrong',result:{bad:true}}),{code:'DEVICE_RESULT_STALE'});
 f.hub.complete(f.deviceId,f.token,{id:job.id,session:'session-1',result:{platform:'win32'}});
 assert.deepEqual(await result,{platform:'win32'});
 assert.throws(()=>f.hub.complete(f.deviceId,f.token,{id:job.id,session:'session-1',result:{}}),{code:'DEVICE_RESULT_STALE'});
});
test('disconnect after delivery reports unknown and never requeues',async t=>{
 const f=await fixture(t,{callMs:25});const poll=f.hub.poll(f.deviceId,f.token,'session');
 const result=f.hub.call({deviceId:f.deviceId,tool:'filesystem.write',args:{path:'fixture'},principal});await poll;
 assert.deepEqual((await result).error,{code:'DEVICE_REQUEST_TIMEOUT',outcome:'unknown',retrySafe:false});assert.equal(f.hub.jobs.size,0);
});
test('reconnecting a worker invalidates its old in-flight command',async t=>{
 const f=await fixture(t);const poll=f.hub.poll(f.deviceId,f.token,'old');
 const result=f.hub.call({deviceId:f.deviceId,tool:'system.info',principal});await poll;
 const next=f.hub.poll(f.deviceId,f.token,'new');assert.equal((await result).error.outcome,'unknown');f.hub.close();assert.equal(await next,null);
});
test('revocation terminates polling and pending work and persists',async t=>{
 const f=await fixture(t);const poll=f.hub.poll(f.deviceId,f.token,'session');await f.hub.revoke(f.deviceId);assert.equal(await poll,null);
 assert.throws(()=>f.hub.authenticate(f.deviceId,f.token),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
 const restored=await new DeviceHub({stateDir:f.dir}).init();assert.equal(restored.list()[0].status,'revoked');restored.close();
});
test('unsupported tools and bounded queues fail explicitly',async t=>{
 const f=await fixture(t);const poll=f.hub.poll(f.deviceId,f.token,'s');
 assert.throws(()=>f.hub.call({deviceId:f.deviceId,tool:'facetime.answer',principal}),{code:'DEVICE_CAPABILITY_UNAVAILABLE'});
 const requests=Array.from({length:8},()=>f.hub.call({deviceId:f.deviceId,tool:'system.info',principal}));await poll;
 assert.throws(()=>f.hub.call({deviceId:f.deviceId,tool:'system.info',principal}),{code:'DEVICE_BUSY'});f.hub.close();await Promise.all(requests);
});
test('worker preserves caller identity and runtime privacy denial',async t=>{
 const f=await fixture(t);let identity;const posted=[];
 const worker=new DeviceWorker({config:f,runtime:{call:async(tool,args,context)=>{identity=context.clientId;throw Object.assign(Error('private'),{code:'PRIVATE_HUMAN_ACTIVE'});}},stateDir:f.dir,
 request:async(c,route,opts)=>{if(route.includes('/poll'))return {job:{id:'fixture',tool:'system.info',args:{},principal,deadline:Date.now()+1000}};posted.push(opts.body);return {accepted:true};}});
 await worker.once();assert.equal(identity,'hub-'+principal);assert.equal(posted[0].result.error.code,'PRIVATE_HUMAN_ACTIVE');
});
test('worker never retries an uncertain result upload',async t=>{
 const f=await fixture(t);let calls=0,posts=0;
 const worker=new DeviceWorker({config:f,runtime:{call:async()=>{calls++;return {done:true};}},stateDir:f.dir,
 request:async(c,route)=>{if(route.includes('/poll'))return {job:{id:'fixture',tool:'filesystem.write',args:{},principal,deadline:Date.now()+1000}};posts++;throw Error('lost connection');}});
 await assert.rejects(worker.once());assert.equal(calls,1);assert.equal(posts,1);
});
test('stale presence expires without deleting the enrolled device',async t=>{
 let now=100;const f=await fixture(t,{now:()=>now});const poll=f.hub.poll(f.deviceId,f.token,'s');assert.equal(f.hub.list()[0].status,'online');
 now+=45001;assert.equal(f.hub.list()[0].status,'offline');f.hub.close();await poll;
});
