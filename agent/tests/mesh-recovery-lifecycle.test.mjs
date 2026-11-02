import test from 'node:test';
import assert from 'node:assert/strict';
import {createMeshRecoveryLifecycle} from '../src/devices/mesh-recovery-lifecycle.mjs';
const key='k'.repeat(43);
function fixture(overrides={}){
 const state={started:0,closed:0,rotated:0,provisioned:0,events:[],scheduled:[],terminal:[],stopped:false};
 const service={start:async()=>{state.started++;},close:async()=>{state.closed++;},rotateCredential:()=>{state.rotated++;}};
 const controller=createMeshRecoveryLifecycle({readCached:async()=>null,provision:async()=>{state.provisioned++;return key;},createListener:()=>service,report:async s=>state.events.push(s),isStopped:()=>state.stopped,onTerminal:c=>state.terminal.push(c),schedule:(fn,ms)=>{const t={fn,ms,unref(){}};state.scheduled.push(t);return t;},cancel:t=>{state.scheduled=state.scheduled.filter(x=>x!==t);},...overrides});
 return {state,controller,service};
}
test('startup outage retries after announcement and eventually opens one listener',async()=>{
 let n=0;const f=fixture({provision:async()=>{if(++n===1)throw Object.assign(Error('offline'),{code:'NETWORK_UNAVAILABLE'});return key;}});
 await f.controller.start();assert.equal(n,0);await f.controller.announced();assert.equal(f.state.started,0);assert.equal(f.state.scheduled.at(-1).ms,30000);
 await f.state.scheduled.at(-1).fn();assert.equal(n,2);assert.equal(f.state.started,1);assert.equal(f.state.scheduled.at(-1).ms,300000);await f.controller.close();
});
test('cached recovery survives transient provisioning outage without changing policy',async()=>{
 const f=fixture({readCached:async()=>key,provision:async()=>{throw Object.assign(Error('secret must not leak'),{code:'DEVICE_DATABASE_UNAVAILABLE'});}});
 await f.controller.start();await f.controller.announced();assert.equal(f.state.started,1);assert.equal(f.state.closed,0);assert.ok(f.state.events.some(x=>x.code==='LISTENING_CACHED_REFRESH_FAILED'));assert.ok(!JSON.stringify(f.state.events).includes(key));await f.controller.close();assert.equal(f.state.closed,1);
});
test('overlapping refreshes share one credential request and never create duplicate listeners',async()=>{
 let release;const wait=new Promise(r=>release=r);let calls=0;const f=fixture({provision:async()=>{calls++;await wait;return key;}});
 await f.controller.start();const a=f.controller.announced();await new Promise(r=>setImmediate(r));const b=f.controller.refresh();release();await Promise.all([a,b]);assert.equal(calls,1);assert.equal(f.state.started,1);await f.controller.close();
});
test('terminal revocation closes cached listener and does not retry',async()=>{
 for(const code of ['DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED','DEVICE_AUTHENTICATION_REQUIRED']){
  const f=fixture({readCached:async()=>key,provision:async()=>{throw Object.assign(Error('terminal'),{code});}});
  await f.controller.start();await f.controller.announced();assert.equal(f.state.closed,1);assert.deepEqual(f.state.terminal,[code]);assert.equal(f.state.scheduled.length,0);await f.controller.close();assert.equal(f.state.closed,1);
 }
});
test('closing during pending provisioning cannot activate a late credential',async()=>{
 let release;const wait=new Promise(r=>release=r);const f=fixture({provision:async()=>{await wait;return key;}});
 await f.controller.start();const a=f.controller.announced();await new Promise(r=>setImmediate(r));const done=f.controller.close();release();await Promise.all([a,done]);assert.equal(f.state.started,0);assert.equal(f.state.scheduled.length,0);
});
test('failed listener bind is cleaned up and retried without discarding cache',async()=>{
 let n=0,closed=0;const f=fixture({createListener:()=>({start:async()=>{if(++n===1)throw Object.assign(Error('busy'),{code:'EADDRINUSE'});},close:async()=>{closed++;},rotateCredential(){}})});
 await f.controller.start();await f.controller.announced();assert.equal(closed,1);await f.state.scheduled.at(-1).fn();assert.equal(n,2);await f.controller.close();assert.equal(closed,2);
});
test('worker stop before a timer prevents refresh and closes the local listener',async()=>{
 const f=fixture();await f.controller.start();await f.controller.announced();f.state.stopped=true;await f.state.scheduled.at(-1).fn();assert.equal(f.state.provisioned,1);assert.equal(f.state.closed,1);
});
test('status-writer failure cannot break an otherwise valid listener',async()=>{
 const f=fixture({report:async()=>{throw Error('disk busy');}});await f.controller.start();await f.controller.announced();assert.equal(f.state.started,1);await f.controller.close();
});

test('terminal denial stops the worker even when closing a listener fails',async()=>{
 const f=fixture({readCached:async()=>key,
  createListener:()=>({start:async()=>{},rotateCredential(){},close:async()=>{throw Error('synthetic cleanup failure');}}),
  provision:async()=>{throw Object.assign(Error('revoked'),{code:'DEVICE_UNKNOWN_OR_REVOKED'});}});
 await f.controller.start();await f.controller.announced().catch(()=>{});
 assert.deepEqual(f.state.terminal,['DEVICE_UNKNOWN_OR_REVOKED']);
 assert.equal(f.state.scheduled.length,0);
});

test('handoff cannot race asynchronous credential refresh or create/rotate a late listener while held',async()=>{
 let release,entered;const gate=new Promise(resolve=>release=resolve),ready=new Promise(resolve=>entered=resolve);let calls=0,started=0,rotated=0;
 const f=fixture({provision:async()=>{calls++;entered();await gate;return key;},createListener:()=>({start:async()=>{started++;},rotateCredential:()=>{rotated++;},pauseForHandoff:()=>({decision:'quiesced',resume:()=>{}}),close:async()=>{}})});
 await f.controller.start();const announce=f.controller.announced();await ready;
 assert.deepEqual(f.controller.pauseForHandoff(),{decision:'defer',reason:'MESH_RECOVERY_REFRESH_ACTIVE'});
 release();await announce;assert.equal(started,1);
 const lease=f.controller.pauseForHandoff();assert.equal(lease.decision,'quiesced');assert.equal(f.state.scheduled.length,0);
 await f.controller.refresh();assert.equal(calls,1);assert.equal(rotated,0);
 lease.resume();await f.state.scheduled.at(-1).fn();assert.equal(calls,2);assert.equal(rotated,1);await f.controller.close();
});
test('busy listener defers without destroying connections and resume restores credential refresh',async()=>{
 let busy=true,closed=0,paused=0,resumed=0;
 const f=fixture({readCached:async()=>key,createListener:()=>({start:async()=>{},rotateCredential:()=>{},close:async()=>{closed++;},pauseForHandoff:()=>{if(busy)return {decision:'defer',reason:'MESH_RECOVERY_REQUEST_ACTIVE'};paused++;return {decision:'quiesced',resume:()=>{resumed++;}};}})});
 await f.controller.start();await f.controller.announced();assert.equal(f.controller.pauseForHandoff().reason,'MESH_RECOVERY_REQUEST_ACTIVE');assert.equal(closed,0);
 busy=false;const lease=f.controller.pauseForHandoff();assert.equal(lease.decision,'quiesced');await f.controller.refresh();assert.equal(paused,1);lease.resume();lease.resume();assert.equal(resumed,1);assert.equal(closed,0);await f.controller.close();assert.equal(closed,1);
});
