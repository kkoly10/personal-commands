import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {generateKeyPairSync} from 'node:crypto';
import {FleetUpdater} from '../src/companion/fleet-updater.mjs';
import {signReleaseOffer,verifyReleaseOffer} from '../src/updates/release-offer.mjs';
import {sha256} from '../src/updates/prototype-manifest.mjs';

async function fixture(t){
 const storageDir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-fleet-poller-')));t.after(()=>fs.rm(storageDir,{recursive:true,force:true}));
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),deviceId='08808a32-c2cc-40f3-b94b-f1efad99ea75';
 const releaseTrust={keys:new Map([['qa',publicKey]]),accountId:'a'.repeat(64),channel:'stable',artifactOrigins:['https://releases.example']};
 const bytes=Buffer.from('authenticated synthetic archive');
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'qa-release',sourceCommit:'b'.repeat(40),sequence:1,channel:'stable',accountId:releaseTrust.accountId,deviceIds:[deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+60000,protocolVersion:1,stateVersion:1,artifacts:[{platform:process.platform,arch:process.arch,format:'tar.gz',url:'https://releases.example/qa.tar.gz',bytes:bytes.length,sha256:sha256(bytes),treeDigest:'c'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'}]};
 const envelope=signReleaseOffer(manifest,{keyId:'qa',privateKey});
 let activeDigest=null,activeSource='d'.repeat(40),busy=false,network=false,feedEnvelope=envelope;const events=[],reports=[],handles=[];
 const controller={
  status:()=>({session:'qa-session',actualReleaseDigest:activeDigest,sourceCommit:activeSource}),
  acceptOffer:async value=>{events.push('watermark');return verifyReleaseOffer(value,{...releaseTrust,deviceId});},
  stageRelease:async input=>{events.push('child-stage');const handle={input};handles.push(handle);return handle;},
  activateStaged:async handle=>{assert.equal(handle,handles.at(-1));events.push('activate');if(busy)return {decision:'defer',reason:'RUNTIME_BUSY'};activeDigest=sha256(Buffer.from(handle.input.envelope.payload,'base64'));activeSource=JSON.parse(Buffer.from(handle.input.envelope.payload,'base64')).sourceCommit;return {decision:'activated'};}
 };
 const request=async(_connection,route,{body}={})=>{
  if(route.includes('release-status')){reports.push(structuredClone(body));if(network)throw Object.assign(Error(),{code:'DEVICE_NETWORK_TIMEOUT'});return {accepted:true};}
  events.push('feed');const offered=JSON.parse(Buffer.from(feedEnvelope.payload,'base64'));return {assigned:true,envelope:feedEnvelope,digest:sha256(Buffer.from(feedEnvelope.payload,'base64')),sourceCommit:offered.sourceCommit,sequence:offered.sequence};
 };
 const stageArtifact=async accepted=>{events.push('download');assert.ok(accepted.manifest.sourceCommit);const file=path.join(storageDir,'download.tar.gz');await fs.writeFile(file,bytes);return {file};};
 const stageExecutable=async()=>{events.push('extract');return {root:path.join(storageDir,'verified-release')};};
 const options={controller,connection:{deviceId,token:'t'.repeat(40),url:'https://hub.example'},releaseTrust,storageDir,request,stageArtifact,stageExecutable};
 return {...options,options,events,reports,handles,manifest,envelope,signNext:()=>signReleaseOffer({...manifest,releaseId:'qa-release-2',sourceCommit:'e'.repeat(40),sequence:2},{keyId:'qa',privateKey}),setFeedEnvelope:v=>{feedEnvelope=v;},setBusy:v=>{busy=v;},setNetwork:v=>{network=v;}};
}
test('persisted acceptance precedes download; idle activation and actual provenance are reported',async t=>{
 const f=await fixture(t),updater=await new FleetUpdater(f.options).init();
 assert.equal((await updater.tick()).decision,'activated');
 assert.deepEqual(f.events,['feed','watermark','download','extract','child-stage','activate']);
 assert.equal(f.reports.at(-1).phase,'active');assert.equal(f.reports.at(-1).actualSourceCommit,f.manifest.sourceCommit);
 assert.equal(f.reports.at(-1).actualReleaseDigest,f.reports.at(-1).desiredDigest);
 const downloads=f.events.filter(v=>v==='download').length;
 assert.equal((await updater.tick()).decision,'already_active');assert.equal(f.events.filter(v=>v==='download').length,downloads);
 await updater.close();
});
test('busy device stages once, keeps actual old version, and activates same staged handle when idle',async t=>{
 const f=await fixture(t);f.setBusy(true);const updater=await new FleetUpdater(f.options).init();
 assert.equal((await updater.tick()).decision,'defer');assert.equal(f.reports.at(-1).phase,'deferred_busy');assert.equal(f.reports.at(-1).actualSourceCommit,'d'.repeat(40));
 assert.equal((await updater.tick()).decision,'defer');assert.equal(f.handles.length,1);
 f.setBusy(false);assert.equal((await updater.tick()).decision,'activated');assert.equal(f.handles.length,1);await updater.close();
});
test('uncertain report is reconciled with the identical UUID/counter/body after restart',async t=>{
 const f=await fixture(t);f.setNetwork(true);let updater=await new FleetUpdater(f.options).init();
 assert.equal((await updater.tick()).decision,'failed');const pending=JSON.parse(await fs.readFile(path.join(f.storageDir,'poller.json'),'utf8')).pendingReport;
 assert.ok(pending);await updater.close();f.setNetwork(false);updater=await new FleetUpdater(f.options).init();
 await updater.tick();assert.deepEqual(f.reports.find((r,i)=>i>1&&r.reportId===pending.reportId),pending);
 const counters=new Map();for(const report of f.reports){const old=counters.get(report.counter);if(old)assert.deepEqual(report,old);else counters.set(report.counter,report);}
 await updater.close();
});
test('invalid signed offer never downloads or stages executable bytes',async t=>{
 const f=await fixture(t);f.options.controller.acceptOffer=async()=>{throw Object.assign(Error(),{code:'RELEASE_SIGNATURE_INVALID'});};
 const updater=await new FleetUpdater(f.options).init();assert.deepEqual(await updater.tick(),{decision:'blocked',reason:'RELEASE_SIGNATURE_INVALID'});assert.ok(!f.events.includes('download'));assert.ok(!f.events.includes('extract'));await updater.close();
});
test('an exact signed rollback hold blocks reapplication while a newer signed fix advances',async t=>{
 const f=await fixture(t),heldDigest=sha256(Buffer.from(f.envelope.payload,'base64'));
 f.options.rollbackHold=async()=>({targetDigest:heldDigest});
 const updater=await new FleetUpdater(f.options).init();
 assert.deepEqual(await updater.tick(),{decision:'held',reason:'RELEASE_ROLLBACK_HELD',releaseDigest:heldDigest});
 assert.deepEqual(f.events,['feed','watermark']);
 assert.equal(f.reports.at(-1).phase,'blocked');assert.equal(f.reports.at(-1).reasonCode,'RELEASE_ROLLBACK_HELD');
 assert.equal(f.reports.at(-1).actualSourceCommit,'d'.repeat(40));
 f.setFeedEnvelope(f.signNext());
 assert.equal((await updater.tick()).decision,'activated');
 assert.equal(f.events.includes('download'),true);assert.equal(f.events.includes('activate'),true);
 await updater.close();
});
test('tampered local poller journal fails closed before a feed request',async t=>{
 const f=await fixture(t),updater=await new FleetUpdater(f.options).init();await updater.close();
 const file=path.join(f.storageDir,'poller.json'),data=JSON.parse(await fs.readFile(file,'utf8'));data.counter=50;await fs.writeFile(file,JSON.stringify(data));
 await assert.rejects(new FleetUpdater(f.options).init(),{code:'FLEET_JOURNAL_INVALID'});assert.equal(f.events.length,0);
});

test('host-owned updater retries transient startup storage failure without resetting the committed reporting journal',async t=>{
 const f=await fixture(t);let updater=await new FleetUpdater(f.options).init();await updater.close();
 const file=path.join(f.storageDir,'poller.json'),prior=await fs.readFile(file);
 let release,entered;const pause=new Promise(r=>release=r),waiting=new Promise(r=>entered=r);let waits=0;
 updater=new FleetUpdater({...f.options,wait:async(_ms,_value,{signal})=>{if(++waits===1){entered();await pause;}else{updater.requestStop();}}});
 t.after(async()=>{release();await updater.close().catch(()=>{});});
 const rename=fs.rename.bind(fs);let injected=0;
 const fault=t.mock.method(fs,'rename',async(from,to)=>{if(to===file&&injected===0){injected++;throw Object.assign(Error('owned fixture transient I/O failure'),{code:'EIO'});}return rename(from,to);});
 const running=updater.run();
 try{await waiting;assert.equal(injected,1);assert.equal(updater.status().initialized,false);assert.equal(updater.status().phase,'blocked');assert.equal(updater.status().reasonCode,'EIO');assert.deepEqual(await fs.readFile(file),prior);assert.equal(f.events.length,0);}finally{fault.mock.restore();release();}
 await running;assert.equal(updater.status().initialized,true);assert.equal(updater.status().phase,'active');assert.equal(updater.status().reasonCode,null);assert.equal(f.events.filter(x=>x==='activate').length,1);
 await updater.close();
});

test('optional update feed waits for an acknowledged current cloud catalog without affecting the active runtime',async t=>{
 const f=await fixture(t),original=f.controller.status;
 let pending=true;
 f.controller.status=()=>({...original(),metadataPublicationPending:pending});
 const updater=await new FleetUpdater(f.options).init();t.after(()=>updater.close());
 assert.deepEqual(await updater.tick(),{decision:'defer',reason:'UPDATE_CATALOG_PUBLICATION_PENDING'});
 assert.equal(f.events.length,0);assert.equal(f.reports.length,0);
 pending=false;assert.equal((await updater.tick()).decision,'activated');assert.equal(f.events.filter(x=>x==='activate').length,1);
});
