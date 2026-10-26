import test from 'node:test';
import assert from 'node:assert/strict';
import {ConnectionStore} from '../src/store.mjs';

test('database transport failures are returned without automatically resubmitting an effect',async()=>{
 let attempts=0;const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>{attempts++;throw Object.assign(Error('network'),{code:'ECONNRESET'});}});
 await assert.rejects(s.rpc('submit',{id:'fixture'}));assert.equal(attempts,1);
});
test('database error responses do not disclose server details',async()=>{
 const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>({ok:false,json:async()=>({message:'unexpected server detail fixture'})})});
 await assert.rejects(s.list(),{code:'CONNECTION_DATABASE_UNAVAILABLE'});
});

test('a native database timeout has a meaningful string code and no automatic retry',async()=>{
 let attempts=0;const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>{attempts++;throw new DOMException('PRIVATE_TIMEOUT_DETAIL','TimeoutError');}});
 await assert.rejects(s.rpc('submit',{id:'fixture'}),{code:'CONNECTION_DATABASE_TIMEOUT'});assert.equal(attempts,1);
});
test('network failures are normalized without disclosing messages or encouraging replay',async()=>{
 let attempts=0;const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>{attempts++;throw Object.assign(Error('PRIVATE_NETWORK_DETAIL'),{code:'ECONNRESET'});}});
 await assert.rejects(s.list(),e=>e.code==='CONNECTION_DATABASE_UNAVAILABLE'&&!e.message.includes('PRIVATE_NETWORK_DETAIL'));assert.equal(attempts,1);
});
test('malformed or null database error bodies remain safe and actionable',async()=>{
 for(const json of [async()=>null,async()=>{throw SyntaxError('PRIVATE_HTML_BODY');}]){
  const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>({ok:false,json})});
  await assert.rejects(s.list(),{code:'CONNECTION_DATABASE_UNAVAILABLE'});
 }
});
test('a defined database refusal stays a refusal rather than an outage',async()=>{
 const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>({ok:false,json:async()=>({message:'DEVICE_OFFLINE'})})});
 await assert.rejects(s.list(),{code:'DEVICE_OFFLINE'});
});

test('a possibly committed submission retains its receipt identity and is never blindly retried',async()=>{
 const deviceId='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222';let submissions=0;
 const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async(_url,options)=>{
  const body=JSON.parse(options.body);assert.equal(body.p_action,'submit');submissions++;throw new DOMException('response lost after commit','TimeoutError');
 }});
 await assert.rejects(s.call({deviceId,requestId,tool:'filesystem.write',args:{path:'synthetic-owned-file',content:'fixture'},principal:'c'.repeat(64)}),e=>e.code==='CONNECTION_DATABASE_TIMEOUT'&&e.requestId===requestId&&e.deviceId===deviceId&&e.effectOutcome==='unknown');assert.equal(submissions,1);
});

test('server queue checks do not repeatedly refresh physical-device presence',async()=>{
 const observed=[],controller=new AbortController();const s=new ConnectionStore({wait:async()=>{},url:'fixture',key:'fixture',transport:'fixture'});
 s.rpc=async(action,body)=>{observed.push(body.presence);return observed.length===2?{id:'job'}:null;};
 assert.equal((await s.poll('device','token','session')).id,'job');assert.deepEqual(observed,[true,false]);
 s.rpc=async()=>{controller.abort();return null;};assert.equal(await s.poll('device','token','session',{signal:controller.signal}),null);
});

test('an idle device poll backs off database checks while preserving first-check presence and prompt work delivery',async()=>{
 const delays=[],checks=[],controller=new AbortController();
 const s=new ConnectionStore({url:'fixture',key:'fixture',transport:'fixture',wait:async ms=>{delays.push(ms);if(delays.length===4)controller.abort();}});
 s.rpc=async(action,body)=>{assert.equal(action,'poll');checks.push(body.presence);return null;};
 assert.equal(await s.poll('device','token','session',{signal:controller.signal}),null);
 assert.deepEqual(delays,[1000,2000,4000,5000]);
 assert.deepEqual(checks,[true,false,false,false]);

 let calls=0;const ready=new ConnectionStore({url:'fixture',key:'fixture',transport:'fixture',wait:async()=>{}});
 ready.rpc=async()=>++calls===2?{id:'queued-work'}:null;
 assert.deepEqual(await ready.poll('device','token','session'),{id:'queued-work'});
 assert.equal(calls,2,'a queued job is returned after the next check, without another long-poll cycle');
});
