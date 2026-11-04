import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {PrototypeUpdateSupervisor,prototypeChildCount} from '../src/updates/prototype-supervisor.mjs';
import {verifyOffer,updateError} from '../src/updates/prototype-manifest.mjs';
import {rig,fixtureChannel,makeRoot,stableTransport,until,effects} from './fixtures/account-update-fixture.mjs';

// Real child processes, hashes, signatures, file receipts and one persistent
// localhost TCP client. No installed service, actual account or OS policy edits.
test('stage during a running operation, then replace worker without losing the client socket',{timeout:15000},async t=>{
 const {supervisor:s,channel,root}=await rig(t);const transport=await stableTransport(s);t.after(()=>transport.close());
 const initial=await transport.request('health'),oldPid=initial.workerPid;
 const operation=transport.request('append',{operationId:'first-operation',input:{marker:'first',delayMs:650}});
 await until(()=>s.active.size===1,'first operation admission');
 const offer=channel.offer('v2',2);channel.faults.delayMs=150;const receiving=s.receive(offer);
 const during=[];for(let n=0;n<8;n++){during.push(await transport.request('health'));await delay(15);}await receiving;
 assert.equal(s.status().activeRelease,'v1');await s.activate();assert.equal(s.status().phase,'waiting');assert.equal(s.current.child.pid,oldPid);
 const result=await operation;assert.equal(result.version,'v1');assert.equal((await effects(root)).length,1);
 await s.activate();const after=await transport.request('health');assert.equal(after.activeRelease,'v2');assert.notEqual(after.workerPid,oldPid);assert.equal(after.connectionId,initial.connectionId);assert.equal(after.supervisorPid,initial.supervisorPid);assert(during.every(x=>x.connectionId===initial.connectionId));assert.equal(transport.closures,0);
 await transport.request('append',{operationId:'second-operation',input:{marker:'second'}});
 const replay=await transport.request('append',{operationId:'first-operation',input:{marker:'first',delayMs:650}});assert.equal(replay.replayed,true);assert.equal(replay.version,'v1');assert.deepEqual((await effects(root)).map(x=>x.marker),['first','second']);
});

for(const kind of ['process','browser','human-browser','download','document','maintenance','effect-unconfirmed'])test('an existing '+kind+' lease defers activation while connection remains usable',{timeout:10000},async t=>{
 const {supervisor:s,channel}=await rig(t,{autoActivate:true});const oldPid=s.current.child.pid,lease=s.acquire(kind);
 try{await s.receive(channel.offer('v2',2));await delay(100);assert.equal(s.current.child.pid,oldPid);assert(s.status().blockers.includes(kind));assert.equal(s.active.size,0);}
 finally{lease.release();}
 await until(()=>s.status().activeRelease==='v2','automatic activation after release');assert.equal(s.status().phase,'verified');
});

test('a new operation arriving at the activation boundary queues once and runs on the new generation',{timeout:10000},async t=>{
 let unblock,entered;const atBoundary=new Promise(r=>{entered=r}),wait=new Promise(r=>{unblock=r});let arm=false;
 const {supervisor:s,channel,root}=await rig(t,{hooks:{beforeSelection:async()=>{if(arm){entered();await wait;}}}});const transport=await stableTransport(s);t.after(()=>transport.close());const first=await transport.request('health');
 await s.receive(channel.offer('v2',2));arm=true;const activation=s.activate();await atBoundary;
 const pending=transport.request('append',{operationId:'queued-at-boundary',input:{marker:'queued'}});await until(()=>s.queue.length===1,'queued boundary request');const health=await transport.request('health');assert.equal(health.connectionId,first.connectionId);assert.equal(health.gateClosed,true);assert.equal((await effects(root)).length,0);assert.throws(()=>s.acquire('process'),{code:'UPDATE_ADMISSION_PAUSED'});
 unblock();await activation;const result=await pending;assert.equal(result.version,'v2');assert.equal(result.generation,2);assert.equal((await effects(root)).length,1);assert.equal(transport.closures,0);
});

test('activity arriving during candidate preflight defeats the stale idle decision',{timeout:10000},async t=>{
 let s,job,armed=false;const setup=await rig(t,{hooks:{afterPreflight:async()=>{if(armed){armed=false;job=s.submit('preflight-race',{marker:'old-worker',delayMs:250});}}}});s=setup.supervisor;
 await s.receive(setup.channel.offer('v2',2));armed=true;await s.activate();assert.equal(s.current.version,'v1');assert.equal(s.status().phase,'waiting');assert.equal((await job).version,'v1');await s.activate();assert.equal(s.current.version,'v2');
});

test('candidate health failure after selection rolls back before any new command is dispatched',{timeout:10000},async t=>{
 const {supervisor:s,channel,root}=await rig(t);const pid=s.current.child.pid;await s.receive(channel.offer('v2',2,{behavior:{failSecondProbe:true}}));await assert.rejects(s.activate(),{code:'FIXTURE_HEALTH_FAILURE'});assert.equal(s.current.child.pid,pid);assert.equal(s.status().phase,'rolled_back');await s.submit('after-rollback',{marker:'safe'});assert.equal((await effects(root))[0].version,'v1');
});

test('failed retirement cannot roll back a generation already released to new work',{timeout:10000},async t=>{
 const {supervisor:s,channel}=await rig(t);const old=s.current,stop=old.stop.bind(old);old.stop=async()=>{throw updateError('FIXTURE_RETIRE_FAILED');};
 try{await s.receive(channel.offer('v2',2));const result=await s.activate();assert.equal(result.activeRelease,'v2');assert.equal(result.phase,'verified_retirement_pending');assert.equal((await s.submit('new-generation',{marker:'new'})).version,'v2');}finally{old.stop=stop;await stop();}
});

for(const failure of ['corrupt','oversize','unavailable'])test('download '+failure+' retains the running worker and executes nothing',{timeout:10000},async t=>{
 const {supervisor:s,channel,root}=await rig(t);const old=s.current.child.pid;channel.faults[failure]=true;await assert.rejects(s.receive(channel.offer('v2',2)));assert.equal(s.current.child.pid,old);assert.equal(s.status().phase,'download_failed');assert.equal((await effects(root)).length,0);
});

test('signature, account, device, architecture, expiration and compatibility are checked before staging',async t=>{
 const {supervisor:s,channel}=await rig(t);const context=s.context();
 const cases=[['account',channel.offer('v2',2,{accountId:'another-account'}),'UPDATE_ACCOUNT_MISMATCH'],['device',channel.offer('v2',2,{deviceIds:['another-device']}),'UPDATE_DEVICE_MISMATCH'],['expiry',channel.offer('v2',2,{overrides:{issuedAt:Date.now()-10000,expiresAt:Date.now()-5000}}),'UPDATE_METADATA_EXPIRED'],['state',channel.offer('v2',2,{overrides:{stateVersion:2}}),'UPDATE_COMPATIBILITY_BLOCKED'],['protocol',channel.offer('v2',2,{overrides:{protocolVersion:2}}),'UPDATE_COMPATIBILITY_BLOCKED']];
 const signed=channel.offer('v2',2);cases.push(['signature',{...signed,signature:Buffer.alloc(64).toString('base64')},'UPDATE_SIGNATURE_INVALID']);cases.push(['signer',{...signed,keyId:'unknown-key'},'UPDATE_SIGNER_UNTRUSTED']);
 for(const [label,envelope,code] of cases){assert.throws(()=>verifyOffer(envelope,context),{code},label);await assert.rejects(s.receive(envelope),{code},label);}assert.equal(s.journal.highestSequence,1);assert.equal(s.status().activeRelease,'v1');
 const m=JSON.parse(Buffer.from(signed.payload,'base64'));m.artifacts[0].arch=process.arch==='arm64'?'x64':'arm64';await assert.rejects(s.receive(channel.envelope(m)),{code:'UPDATE_PLATFORM_UNSUPPORTED'});
});

test('origin redirects and excess unsigned manifest instructions are not accepted',async t=>{
 const {supervisor:s,channel}=await rig(t);const e=channel.offer('v2',2),m=JSON.parse(Buffer.from(e.payload,'base64'));m.artifacts[0].url='http://127.0.0.1:1/arbitrary';await assert.rejects(s.receive(channel.envelope(m)),{code:'UPDATE_ARTIFACT_ORIGIN_DENIED'});m.artifacts[0].url=JSON.parse(Buffer.from(e.payload,'base64')).artifacts[0].url;m.force=true;await assert.rejects(s.receive(channel.envelope(m)),{code:'UPDATE_METADATA_INVALID'});
});

test('one signed release fans out to all three owned fixture devices; an offline device catches up',{timeout:15000},async t=>{
 const channel=await fixtureChannel();t.after(()=>channel.close());const ids=['owner-mac','owner-win11','owner-win10'];const rigs=[];for(const deviceId of ids)rigs.push(await rig(t,{channel,deviceId,autoActivate:true}));
 const lease=rigs[1].supervisor.acquire('human-browser'),envelope=channel.offer('v2',2,{deviceIds:ids});channel.publish(envelope);
 const poll=async r=>{const response=await fetch(channel.origin+'/release');return r.supervisor.receive(await response.json());};
 await Promise.all(rigs.slice(0,2).map(poll));await until(()=>rigs[0].supervisor.current.version==='v2');assert.equal(rigs[1].supervisor.current.version,'v1');assert.equal(rigs[2].supervisor.current.version,'v1');lease.release();await until(()=>rigs[1].supervisor.current.version==='v2');await poll(rigs[2]);await until(()=>rigs[2].supervisor.current.version==='v2');assert(rigs.every(r=>r.supervisor.journal.highestDigest===rigs[0].supervisor.journal.highestDigest));
});

test('signed downgrade and same-sequence equivocation do not replace the staged offer',async t=>{
 const {supervisor:s,channel}=await rig(t);const v2=channel.offer('v2',2);await s.receive(v2);await assert.rejects(s.receive(channel.offer('v1',1)),{code:'UPDATE_DOWNGRADE_REJECTED'});await assert.rejects(s.receive(channel.offer('different-v2',2)),{code:'UPDATE_EQUIVOCATION_REJECTED'});await s.activate();assert.equal(s.current.version,'v2');assert.equal((await s.receive(v2)).replayed,true);
});

for(const control of ['stop','private'])test(control+' during activation cancels the switch without closing current access',{timeout:10000},async t=>{
 let s,armed=false;const setup=await rig(t,{hooks:{beforeSelection:async()=>{if(armed){control==='stop'?s.setStop(true):s.setPrivateHuman(true);}}}});s=setup.supervisor;const pid=s.current.child.pid;await s.receive(setup.channel.offer('v2',2));armed=true;await assert.rejects(s.activate(),{code:'UPDATE_ACTIVATION_REVOKED'});assert.equal(s.current.child.pid,pid);assert(s.status().blockers.includes(control==='stop'?'owner-stop':'private-human'));await assert.rejects(s.submit('blocked-operation',{marker:'blocked'}),{code:'UPDATE_ADMISSION_PAUSED'});control==='stop'?s.setStop(false):s.setPrivateHuman(false);assert.equal((await s.submit('allowed-after',{marker:'allowed'})).version,'v1');
});

test('missing browser-media readiness cannot be reported as a fully ready update',async t=>{
 const {supervisor:s,channel}=await rig(t,{capabilities:['commands','receipts']});await s.receive(channel.offer('v2',2,{requiredCapabilities:['commands','receipts','browser-media']}));await s.activate();assert.equal(s.current.version,'v1');assert.equal(s.status().phase,'configuration_blocked');s.options.capabilities.push('browser-media');await s.activate();assert.equal(s.current.version,'v2');
});

test('lost operation acknowledgement is retained as unknown and never re-executed on replay',{timeout:15000},async t=>{
 const {supervisor:s,channel,root}=await rig(t);await s.receive(channel.offer('v2',2,{behavior:{dropReply:'uncertain'}}));await s.activate();await assert.rejects(s.submit('uncertain-operation',{marker:'uncertain'}),{code:'UPDATE_WORKER_REPLY_UNKNOWN'});assert.equal((await effects(root)).length,1);await assert.rejects(s.submit('uncertain-operation',{marker:'uncertain'}),{code:'OPERATION_OUTCOME_UNKNOWN'});await s.receive(channel.offer('v3',3));await s.activate();assert.equal(s.current.version,'v2');assert(s.status().blockers.includes('unknown-effect'));assert.equal((await effects(root)).length,1);
});

test('completed receipts survive coordinator restart without duplicate file effects',{timeout:15000},async t=>{
 const setup=await rig(t),{supervisor:s,root,channel}=setup;await s.submit('durable-operation',{marker:'one'});await setup.close();
 const restored=await new PrototypeUpdateSupervisor({...s.options,root}).init();try{const replay=await restored.submit('durable-operation',{marker:'one'});assert.equal(replay.replayed,true);assert.equal((await effects(root)).length,1);await assert.rejects(restored.submit('durable-operation',{marker:'different'}),{code:'OPERATION_CONFLICT'});}finally{await restored.close();}
});

test('one coordinator owns an isolated state directory; duplicate updater cannot activate',async t=>{
 const {supervisor:s,root}=await rig(t);const duplicate=new PrototypeUpdateSupervisor({...s.options,root});await assert.rejects(duplicate.init(),e=>['DEVICE_AUTHORITY_BUSY','DEVICE_AUTHORITY_UNAVAILABLE'].includes(e.code));assert.equal(s.current.version,'v1');
});

test('expired queued offer is rechecked at activation rather than treated as permanently trusted',{timeout:10000},async t=>{
 const {supervisor:s,channel}=await rig(t);const now=Date.now();await s.receive(channel.offer('v2',2,{overrides:{issuedAt:now-1000,expiresAt:now+200}}));await delay(230);await assert.rejects(s.activate(),{code:'UPDATE_METADATA_EXPIRED'});assert.equal(s.current.version,'v1');
});

test('journal failure before dispatch cannot perform the file operation or acknowledge success',async t=>{
 let armed=false;const {supervisor:s,root}=await rig(t,{hooks:{beforePersist:async j=>{if(armed&&Object.values(j.receipts).some(r=>r.status==='intent'))throw updateError('FIXTURE_DISK_FULL');}}});armed=true;await assert.rejects(s.submit('disk-full-operation',{marker:'absent'}),{code:'FIXTURE_DISK_FULL'});assert.equal((await effects(root)).length,0);assert(s.status().blockers.includes('journal-unavailable'));armed=false;
});

test('corrupted staged bytes are refused before executing the candidate',async t=>{
 const {supervisor:s,channel,root}=await rig(t);const offer=channel.offer('v2',2);await s.receive(offer);const artifact=JSON.parse(Buffer.from(offer.payload,'base64')).artifacts[0];await fs.appendFile(path.join(root,'packages',artifact.sha256+'.mjs'),'\n// tampered');await assert.rejects(s.activate(),{code:'UPDATE_PACKAGE_CORRUPT'});assert.equal(s.current.version,'v1');
});

test('an arbitrary directory cannot be used as an update target',async()=>{
 const s=new PrototypeUpdateSupervisor({root:process.cwd()});await assert.rejects(s.init(),{code:'UPDATE_PROTOTYPE_ROOT_REQUIRED'});
});

test('all prior prototype children have exited naturally',()=>{assert.equal(prototypeChildCount(),0);});
