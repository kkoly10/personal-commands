import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {UpdatingCloudCompanion} from '../src/companion/updating-connection.mjs';
import {currentRuntimeChild} from '../src/devices/runtime-bridge.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {sha256} from '../src/updates/prototype-manifest.mjs';
import {tempConfig} from './helpers.mjs';

const principal='e'.repeat(64);
async function fixture(t,{failAnnouncement=false,onAnnouncement=async()=>{},childPath=currentRuntimeChild}={}){
 const config=await tempConfig(),connection={url:'https://fixture.example.test',deviceId:randomUUID(),token:'owned-test-device-token-123456789'},stateDir=path.join(config.__root,'stable-connection');
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),announcements=[],results=[],jobs=[];let failNext=failAnnouncement;
 const request=async(c,url,options={})=>{assert.equal(c,connection);if(url.endsWith('/announce')){if(failNext){failNext=false;throw Object.assign(Error(),{code:'FIXTURE_NETWORK_FAILURE'});}await onAnnouncement(announcements.length+1);announcements.push(options.body);return {ok:true};}if(url.includes('/poll?'))return {job:jobs.shift()??null};if(url.endsWith('/result')){results.push(options.body);return {ok:true};}return {ok:true};};
 const releaseTrust={keys:new Map([['fixture-publisher',publicKey]]),accountId:'owner-fixture',channel:'owner-development',artifactOrigins:['https://releases.example.test']};
 const offer=(version,{sequence=version,accountId='owner-fixture'}={})=>{
  const now=Date.now(),sourceCommit=String(version).repeat(40),manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'release-'+version,sourceCommit,sequence,channel:'owner-development',accountId,deviceIds:[connection.deviceId],issuedAt:now-1000,expiresAt:now+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:process.platform,arch:process.arch,format:'tar.gz',url:'https://releases.example.test/'+version+'.tar.gz',bytes:1,sha256:sha256('x'),treeDigest:sha256('tree-'+version),entrypoint:'src/devices/runtime-child.mjs'}]};
  return {root:path.resolve('agent'),envelope:signReleaseOffer(manifest,{keyId:'fixture-publisher',privateKey})};
 };
 // The real signatures/audience/channel are exercised here; this trusted fixture
 // tree adapter uses the current actual child. Full inventory binding is tested
 // independently by release-offer.test.mjs, not claimed for these fixture roots.
 const verifyTree=async input=>{const manifest=JSON.parse(Buffer.from(input.envelope.payload,'base64'));return {childPath,releaseDigest:sha256(Buffer.from(input.envelope.payload,'base64')),sourceCommit:manifest.sourceCommit,treeDigest:manifest.artifacts[0].treeDigest,runtimeRoot:input.root};};
 const companion=new UpdatingCloudCompanion({config,connection,stateDir,releaseTrust,verifyTree,request}),children=[];
 companion.bridge.spawnChild=(...args)=>{const child=fork(...args);children.push(child);return child;};
 t.after(async()=>{for(const child of children)if(child.exitCode===null&&child.signalCode===null&&!child.killed)child.kill();await Promise.all(children.map(child=>child.exitCode!==null||child.signalCode!==null?Promise.resolve():new Promise(r=>child.once('exit',r))));companion.bridge.controlWatcher?.close();await companion.authority.release();await fs.rm(config.__root,{recursive:true,force:true});});
 return {config,connection,companion,offer,jobs,results,announcements,children,request,releaseTrust,verifyTree};
}
test('opt-in companion uses one real DeviceWorker session across signed release activation and actual child effects',async t=>{
 const f=await fixture(t),c=f.companion;await c.init(f.offer(1));assert.equal(c.initialResult.decision,'activated');
 const session=c.worker.session,firstPid=c.bridge.childPid,target=path.join(f.config.__root,'one-effect.txt');
 assert.equal(f.announcements.length,0);await c.worker.announce(session);
 f.jobs.push({id:randomUUID(),principal,deadline:Date.now()+30000,tool:'filesystem.write',args:{path:target,content:'owned first effect',operationId:'first-companion-write'}});await c.worker.once();
 assert.equal(await fs.readFile(target,'utf8'),'owned first effect');assert.equal((await c.applyRelease(f.offer(2))).decision,'activated');assert.notEqual(c.bridge.childPid,firstPid);assert.equal(c.worker.session,session);assert.equal(c.worker.announced,false);await c.worker.announce(session);
 f.jobs.push({id:randomUUID(),principal,deadline:Date.now()+30000,tool:'filesystem.read',args:{path:target}});await c.worker.once();
 assert.equal(f.results.length,2);assert(f.results.every(r=>r.session===session&&!r.result.error));assert.equal(f.announcements.length,2);assert(f.announcements.every(r=>r.session===session));
 assert.equal(c.status().sourceCommit,'2'.repeat(40));assert.equal(c.status().desiredSequence,2);assert.equal(c.status().actualReleaseDigest,c.status().selectedReleaseDigest);
 const saved=JSON.parse(await fs.readFile(c.stateFile,'utf8'));assert.equal(saved.transition,null);assert.equal(saved.highestSequence,2);assert.equal(JSON.stringify(saved).includes(f.connection.token),false);
 assert.equal((await c.close()).closed,true);
});
test('same signed release is idempotent and foreign audience/downgrade never replace the active child',async t=>{
 const f=await fixture(t),c=f.companion,first=f.offer(1);await c.init(first);const pid=c.bridge.childPid;
 assert.equal((await c.applyRelease(first)).decision,'already_active');assert.equal(c.bridge.childPid,pid);
 await assert.rejects(c.stageRelease(f.offer(2,{accountId:'different-owner'})),{code:'RELEASE_ACCOUNT_MISMATCH'});assert.equal(c.bridge.childPid,pid);
 const second=f.offer(2);await c.applyRelease(second);await assert.rejects(c.stageRelease(first),{code:'RELEASE_DOWNGRADE_REJECTED'});assert.equal(c.status().desiredSequence,2);
 assert.equal((await c.close()).closed,true);
});
test('catalog publication retries only metadata in the same session and does not discard a healthy active child',async t=>{
 const f=await fixture(t,{failAnnouncement:true}),c=f.companion;await c.init(f.offer(1));assert.equal(c.status().metadataPublicationPending,true);assert.equal(c.worker.announced,false);const pid=c.bridge.childPid,session=c.worker.session;
 await assert.rejects(c.worker.announce(session),{code:'FIXTURE_NETWORK_FAILURE'});assert.equal(c.worker.announced,false);assert.equal(c.status().metadataPublicationPending,true);await c.worker.announce(session);assert.equal(c.worker.announced,true);assert.equal(c.status().metadataPublicationPending,false);assert.equal(c.bridge.childPid,pid);assert.equal(c.worker.session,session);
 assert.equal(f.announcements.length,1);assert.equal((await c.close()).closed,true);
});
test('parent authority prevents duplicate controllers and initialization cannot race a new release',async t=>{
 const f=await fixture(t),c=f.companion,original=c.bridge.verifyRelease;let entered,release;
 const atVerification=new Promise(resolve=>{entered=resolve;}),blocked=new Promise(resolve=>{release=resolve;});let armed=true;
 c.bridge.verifyRelease=async(...args)=>{if(armed){armed=false;entered();await blocked;}return original(...args);};
 const initializing=c.init(f.offer(1));await atVerification;
 await assert.rejects(c.applyRelease(f.offer(2)),{code:'UPDATE_CHANNEL_INITIALIZING'});release();await initializing;
 const duplicate=new UpdatingCloudCompanion({config:f.config,connection:f.connection,stateDir:c.stateDir,releaseTrust:f.releaseTrust,verifyTree:f.verifyTree,request:f.request});
 await assert.rejects(duplicate.init(f.offer(2)),error=>['DEVICE_AUTHORITY_BUSY','DEVICE_AUTHORITY_UNAVAILABLE'].includes(error.code));assert.equal(duplicate.initializing,false);assert.equal(c.status().desiredSequence,1);
 assert.equal((await c.close()).closed,true);
});
test('restart restores only the pinned installed release while preserving a newer accepted watermark',async t=>{
 const f=await fixture(t),c=f.companion;await c.init(f.offer(1));await c.stageRelease(f.offer(2));assert.equal(c.status().desiredSequence,2);assert.equal((await c.close()).closed,true);
 const restored=new UpdatingCloudCompanion({config:f.config,connection:f.connection,stateDir:c.stateDir,releaseTrust:f.releaseTrust,verifyTree:f.verifyTree,request:f.request});
 const originalSpawn=restored.bridge.spawnChild;restored.bridge.spawnChild=(...args)=>{const child=originalSpawn(...args);f.children.push(child);return child;};
 try{await restored.init();assert.equal(restored.status().sourceCommit,'1'.repeat(40));assert.equal(restored.status().desiredSequence,2);assert.equal(restored.status().actualReleaseDigest,restored.status().selectedReleaseDigest);}
 finally{await restored.close();}
});
test('an interrupted activation journal requires recovery before any child starts',async t=>{
 const f=await fixture(t),c=f.companion;await c.init(f.offer(1));await c.close();
 const state=JSON.parse(await fs.readFile(c.stateFile,'utf8'));state.transition={from:state.selected,to:state.selected};delete state.checksum;
 const {canonical}=await import('../src/updates/prototype-manifest.mjs');state.checksum=sha256(canonical(state));await fs.writeFile(c.stateFile,JSON.stringify(state));
 const restored=new UpdatingCloudCompanion({config:f.config,connection:f.connection,stateDir:c.stateDir,releaseTrust:f.releaseTrust,verifyTree:()=>{throw Error('must not verify/start child');},request:f.request});
 await assert.rejects(restored.init(),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});assert.equal(restored.bridge.childPid,null);assert.equal(restored.status().recoveryRequired,true);await restored.authority.release();
});

test('lost parent controller authority refuses actual effects and release activation without replacing the child',async t=>{
 const f=await fixture(t),c=f.companion;await c.init(f.offer(1));const pid=c.bridge.childPid,target=path.join(f.config.__root,'must-not-execute-unowned.txt');
 await c.authority.release();
 f.jobs.push({id:randomUUID(),principal,deadline:Date.now()+10000,tool:'filesystem.write',args:{path:target,content:'must not execute',operationId:'companion-authority-loss'}});
 await assert.rejects(c.worker.once(),{code:'DEVICE_AUTHORITY_UNAVAILABLE'});
 await assert.rejects(c.applyRelease(f.offer(2)),{code:'DEVICE_AUTHORITY_UNAVAILABLE'});await assert.rejects(fs.stat(target),{code:'ENOENT'});
 assert.equal(c.bridge.childPid,pid);assert.equal(c.status().sourceCommit,'1'.repeat(40));assert.equal(f.children.length,1);
});

test('scheduled actual routine effects follow durable selection while final transition cleanup is delayed and fails',async t=>{
 const wrapperConfig=await tempConfig(),wrapper=path.join(wrapperConfig.__root,'isolated-fetch-child.mjs');
 // Only the external fetch response is synthetic. The actual child runtime,
 // authenticated routine scheduler, download manager and file effect execute.
 // Both generations use it, so no fallback can contact an external URL.
 await fs.writeFile(wrapper,`globalThis.fetch=async()=>new Response('owned scheduled routine bytes',{status:200});await import(${JSON.stringify(pathToFileURL(currentRuntimeChild).href)});`);
 let entered,release;const atFinalCommit=new Promise(resolve=>{entered=resolve;}),publication=new Promise(resolve=>{release=resolve;});
 const f=await fixture(t,{childPath:wrapper}),c=f.companion;
 t.after(async()=>{release();await fs.rm(wrapperConfig.__root,{recursive:true,force:true});});
 await c.init(f.offer(1));const session=c.worker.session,target=path.join(f.config.__root,'scheduled-after-durable-selection.txt');
 f.jobs.push({id:randomUUID(),principal,deadline:Date.now()+10000,tool:'routine.save',args:{operationId:'durable-selection-owned-routine',name:'disposable scheduled routine',workflow:'download.https',input:{url:'https://fixture.example.test/owned',destination:target},trigger:{type:'once',at:new Date(Date.now()+3000).toISOString()}}});await c.worker.once();assert.ok(!f.results.at(-1).result.error);
 const persist=c.persist.bind(c);c.persist=async(next=c.state)=>{if(next.selected?.digest===c.bridge.activeRuntimeMetadata()?.releaseDigest&&c.bridge.activeRuntimeMetadata()?.release?.sourceCommit==='2'.repeat(40)&&next.transition===null){entered();await publication;throw Object.assign(Error('disposable final cleanup failure'),{code:'ENOSPC'});}return persist(next);};
 const applying=c.applyRelease(f.offer(2));const completion=applying.then(value=>({value}),error=>({error}));await atFinalCommit;
 const deadline=Date.now()+6500;while(Date.now()<deadline&&!await fs.stat(target).then(()=>true,()=>false))await new Promise(resolve=>setTimeout(resolve,25));
 assert.equal(await fs.readFile(target,'utf8'),'owned scheduled routine bytes');assert.equal(Boolean(c.activationFence),true);
 const durable=JSON.parse(await fs.readFile(c.stateFile,'utf8')),selected=JSON.parse(Buffer.from(durable.selected.input.envelope.payload,'base64'));
 assert.equal(selected.sourceCommit,'2'.repeat(40));assert.equal(durable.transition.phase,'prepared');assert.equal(c.status().selectedReleaseDigest,c.status().actualReleaseDigest);
 release();const outcome=await completion;assert.equal(outcome.error?.code,'ENOSPC');assert.equal(c.status().recoveryRequired,true);assert.equal(c.worker.session,session);
 const afterFailure=JSON.parse(await fs.readFile(c.stateFile,'utf8'));assert.equal(afterFailure.selected.digest,c.status().actualReleaseDigest);assert.ok(afterFailure.transition);
});

test('failed prepared selection commit never enables candidate and restores the exact prior source without lowering the watermark',async t=>{
 const f=await fixture(t),c=f.companion;await c.init(f.offer(1));const priorDigest=c.status().selectedReleaseDigest,session=c.worker.session,persist=c.persist.bind(c);
 c.persist=async(next=c.state)=>{if(next.transition?.phase==='prepared'&&JSON.parse(Buffer.from(next.selected.input.envelope.payload,'base64')).sequence===2)throw Object.assign(Error('disposable prepared selection failure'),{code:'ENOSPC'});return persist(next);};
 const outcome=await c.applyRelease(f.offer(2));assert.equal(outcome.decision,'rolled_back');assert.equal(outcome.failureCode,'ENOSPC');assert.equal(c.status().sourceCommit,'1'.repeat(40));assert.equal(c.status().desiredSequence,2);assert.equal(c.status().selectedReleaseDigest,priorDigest);assert.equal(c.status().recoveryRequired,false);assert.equal(c.worker.session,session);
 assert.equal(f.children[1].exitCode,0);const saved=JSON.parse(await fs.readFile(c.stateFile,'utf8'));assert.equal(saved.selected.digest,priorDigest);assert.equal(saved.highestSequence,2);assert.equal(saved.transition,null);assert.equal((await c.close()).closed,true);
});

test('close announces its intent synchronously and refuses a racing new initialization before any child starts',async t=>{
 const f=await fixture(t),c=f.companion,closing=c.close();assert.equal(c.closing,true);
 await assert.rejects(c.init(f.offer(1)),{code:'UPDATE_CHANNEL_ALREADY_INITIALIZED'});assert.equal((await closing).closed,true);assert.equal(c.closed,true);assert.equal(f.children.length,0);assert.equal(c.bridge.childPid,null);
});
