import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {ConnectionStore} from '../src/store.mjs';
const enabled=!!process.env.PC_LIVE_DB;
const config={url:process.env.PC_SUPABASE_URL,key:process.env.PC_SUPABASE_KEY,transport:process.env.PC_DB_TRANSPORT};
const principal='c'.repeat(64),hash=x=>createHash('sha256').update(x).digest('hex');
async function fixture(t){
 const a=new ConnectionStore(config),b=new ConnectionStore(config),inv=await a.invite({label:'pc-test-'+randomUUID(),platform:'win32'});
 const device=await a.enroll({...inv,platform:'win32',hostname:'fixture',capabilities:['system.info']});
 t.after(()=>a.revoke(device.deviceId).catch(()=>{}));
 return {a,b,inv,...device,tokenHash:hash(device.token)};
}
test('live: one-use pairing survives separate service instances', {skip:!enabled},async t=>{
 const f=await fixture(t);assert((await f.b.list()).some(d=>d.id===f.deviceId));
 await assert.rejects(f.b.enroll({...f.inv,platform:'win32',hostname:'fixture',capabilities:[]}),{code:'PAIRING_INVALID_OR_EXPIRED'});
});
test('live: concurrent dispatchers cannot claim the same action twice', {skip:!enabled},async t=>{
 const f=await fixture(t),id=randomUUID();await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'});
 await f.a.rpc('submit',{id,deviceId:f.deviceId,tool:'system.info',args:{},principal,deadline:Date.now()+10000});
 const results=await Promise.all([f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'}),f.b.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'})]);
 assert.equal(results.filter(Boolean).length,1);assert.equal(results.find(Boolean).id,id);
 await f.b.complete(f.deviceId,f.token,{id,session:'one',result:{platform:'win32'}});
 assert.equal((await f.a.rpc('result',{deviceId:f.deviceId,id})).result.platform,'win32');
 await assert.rejects(f.a.complete(f.deviceId,f.token,{id,session:'one',result:{}}),{code:'DEVICE_RESULT_STALE'});
});
test('live: reconnect preserves uncertain outcome instead of redelivering', {skip:!enabled},async t=>{
 const f=await fixture(t),id=randomUUID();await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'old'});
 await f.a.rpc('submit',{id,deviceId:f.deviceId,tool:'system.info',args:{},principal,deadline:Date.now()+10000});
 await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'old'});
 await f.b.announce(f.deviceId,f.token,{hostname:'fixture',capabilities:['system.info'],session:'new'});
 assert.equal(await f.b.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'new'}),null);
 await assert.rejects(f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'old'}),{code:'DEVICE_SESSION_SUPERSEDED'});
 const receipt=await f.b.rpc('result',{deviceId:f.deviceId,id});assert.equal(receipt.state,'unknown');assert.equal(receipt.result.error.outcome,'unknown');
});
test('live: wrong credentials and revocation do not acquire work', {skip:!enabled},async t=>{
 const f=await fixture(t);await assert.rejects(f.b.rpc('poll',{deviceId:f.deviceId,tokenHash:hash('wrong'),session:'wrong'}),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
 await f.a.revoke(f.deviceId);await assert.rejects(f.b.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'}),{code:'DEVICE_UNKNOWN_OR_REVOKED'});
});
test('live: a durable deadline expires queued work without dispatch', {skip:!enabled},async t=>{
 const f=await fixture(t),id=randomUUID();await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'});
 await f.a.rpc('submit',{id,deviceId:f.deviceId,tool:'system.info',args:{},principal,deadline:Date.now()-60000});
 const receipt=await f.b.rpc('result',{deviceId:f.deviceId,id});assert.equal(receipt.state,'not_started');assert.equal(receipt.result.error.outcome,'not_started');
});
test('live: a replayed request returns the durable effect once and rejects changed arguments',{skip:!enabled},async t=>{
 const f=await fixture(t),id=randomUUID(),body={id,deviceId:f.deviceId,tool:'system.info',args:{},principal,deadline:Date.now()+10000,fingerprint:'fixture-original'};
 await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'});await f.a.rpc('submit',body);
 assert.equal((await f.b.rpc('submit',body)).existing,true);
 assert.equal((await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'})).id,id);
 await f.a.complete(f.deviceId,f.token,{id,session:'one',result:{effectCount:1}});
 assert.equal((await f.b.rpc('submit',body)).existing,true);
 assert.equal((await f.b.receipt(f.deviceId,id,principal)).result.effectCount,1);
 assert.equal(await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one'}),null);
 await assert.rejects(f.a.rpc('submit',{...body,fingerprint:'changed'}),{code:'DEVICE_REQUEST_ID_CONFLICT'});
 await assert.rejects(f.a.receipt(f.deviceId,id,'d'.repeat(64)),{code:'DEVICE_REQUEST_OWNER_MISMATCH'});
});
test('live: a worker update publishes its real native catalog without re-enrollment',{skip:!enabled},async t=>{
 const f=await fixture(t),tools=[{name:'system.info',description:'Windows native test',inputSchema:{type:'object',properties:{},additionalProperties:false}}];
 await f.a.announce(f.deviceId,f.token,{hostname:'fixture-updated',capabilities:['system.info'],tools});
 assert.deepEqual(await f.b.describe(f.deviceId),tools);assert.equal((await f.b.list()).find(d=>d.id===f.deviceId).hostname,'fixture-updated');
 assert.throws(()=>f.a.announce(f.deviceId,f.token,{hostname:'fixture',capabilities:[],tools}),{code:'DEVICE_CATALOG_INVALID'});
});
test('live: busy-session heartbeats retain presence and stale sessions cannot revive',{skip:!enabled},async t=>{
 const f=await fixture(t);await f.a.announce(f.deviceId,f.token,{hostname:'fixture',capabilities:['system.info'],session:'current'});
 assert.equal((await f.b.heartbeat(f.deviceId,f.token,'current')).accepted,true);
 await assert.rejects(f.b.heartbeat(f.deviceId,f.token,'obsolete'),{code:'DEVICE_SESSION_SUPERSEDED'});
 assert.equal((await f.a.list()).find(d=>d.id===f.deviceId).status,'online');
 const id=randomUUID();await f.a.rpc('submit',{id,deviceId:f.deviceId,tool:'system.info',args:{},principal,deadline:Date.now()+60000,dispatchDeadline:Date.now()-60000});
 const receipt=await f.b.receipt(f.deviceId,id,principal);assert.equal(receipt.state,'not_started');assert.equal(receipt.result.error.retrySafe,true);
 assert.equal(await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'current'}),null);
});

test('live: internal queue checks cannot extend the last device heartbeat',{skip:!enabled},async t=>{
 const f=await fixture(t);await f.a.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one',presence:true});
 const first=(await f.a.list()).find(d=>d.id===f.deviceId).lastSeen;await f.b.rpc('poll',{deviceId:f.deviceId,tokenHash:f.tokenHash,session:'one',presence:false});
 assert.equal((await f.b.list()).find(d=>d.id===f.deviceId).lastSeen,first);
});
