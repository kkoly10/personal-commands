import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {FleetUpdater} from '../src/companion/fleet-updater.mjs';
import {loadInstalledHostConfig} from '../src/companion/bootstrap-config.mjs';
import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';

const deviceId='08808a32-c2cc-40f3-b94b-f1efad99ea75',accountId='a'.repeat(64);
async function owned(t){const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-fleet-adversarial-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
async function poller(t,request){
 const root=await owned(t),connection={deviceId,token:'synthetic-device-token',url:'https://hub.invalid'};
 const controller={status:()=>({session:'current-session',sourceCommit:'b'.repeat(40),actualReleaseDigest:'c'.repeat(64)}),acceptOffer:()=>assert.fail('Unassigned feed must not accept/execute an offer')};
 return new FleetUpdater({controller,connection,releaseTrust:{channel:'stable'},storageDir:path.join(root,'poller'),request}).init();
}

test('new head with no device offer clears obsolete desired digest before the next observation',async t=>{
 const reports=[],updater=await poller(t,async(_connection,route,{body}={})=>{if(route.includes('release-status')){reports.push(body);return {accepted:true};}return {assigned:false,digest:null,reason:'RELEASE_PLATFORM_UNSUPPORTED'};});
 updater.state.desiredDigest='d'.repeat(64);await updater.persist();
 assert.equal((await updater.tick()).decision,'unassigned');
 assert.equal(reports.at(-1).desiredDigest,null);assert.equal(reports.at(-1).phase,'pending');assert.equal(reports.at(-1).reasonCode,'RELEASE_PLATFORM_UNSUPPORTED');
 assert.equal(reports.at(-1).actualReleaseDigest,'c'.repeat(64));await updater.close();
});
test('definitive obsolete-report refusal reconciles that receipt before a fresh feed and report',async t=>{
 const events=[],oldId=randomUUID(),updater=await poller(t,async(_connection,route,{body}={})=>{
  if(route.includes('release-status')){events.push(body);if(body.reportId===oldId)throw Object.assign(Error(),{code:'RELEASE_REPORT_ASSIGNMENT_STALE'});return {accepted:true};}
  events.push('feed');return {assigned:false,digest:null,reason:'NO_RELEASE'};
 });
 updater.state.session='current-session';updater.state.counter=7;
 updater.state.pendingReport={session:'current-session',channel:'stable',reportId:oldId,counter:7,desiredDigest:'d'.repeat(64),phase:'staging',actualSourceCommit:'b'.repeat(40),actualReleaseDigest:'c'.repeat(64),reasonCode:null};await updater.persist();
 assert.equal((await updater.tick()).decision,'unassigned');assert.equal(events[0].reportId,oldId);assert.equal(events[1],'feed');assert.equal(events[2].counter,8);assert.notEqual(events[2].reportId,oldId);assert.equal(events[2].desiredDigest,null);await updater.close();
});
test('a cached archive directory junction cannot redirect trusted storage outside its owned root',async t=>{
 const root=await owned(t),updater=await poller(t,async()=>({assigned:false,digest:null,reason:'NO_RELEASE'})),outside=path.join(root,'outside');await fs.mkdir(outside,{mode:0o700});
 const bytes=Buffer.from('signed synthetic cached archive'),digest=sha256(bytes),archives=path.join(updater.storageDir,'archives');
 await fs.writeFile(path.join(outside,digest+'.tar.gz'),bytes,{mode:0o600});
 await fs.symlink(outside,archives,process.platform==='win32'?'junction':'dir');
 await assert.rejects(updater.artifactFile({artifact:{sha256:digest,format:'tar.gz',bytes:bytes.length}}),{code:'FLEET_ARCHIVE_DRIFT'});
 assert.equal(await fs.readFile(path.join(outside,digest+'.tar.gz'),'utf8'),bytes.toString());await updater.close();
});
test('an existing content-addressed archive is rehashed rather than trusted by filename',async t=>{
 const updater=await poller(t,async()=>({assigned:false,digest:null,reason:'NO_RELEASE'})),directory=path.join(updater.storageDir,'archives');await fs.mkdir(directory,{mode:0o700});
 const expected=Buffer.from('expected'),digest=sha256(expected);await fs.writeFile(path.join(directory,digest+'.tar.gz'),'modified',{mode:0o600});
 await assert.rejects(updater.artifactFile({artifact:{sha256:digest,format:'tar.gz',bytes:expected.length}}),{code:'FLEET_ARCHIVE_DRIFT'});await updater.close();
});

async function bootstrap(t){
 const stateDir=await owned(t),directory=path.join(stateDir,'devices','cloud'),bootstrapDirectory=path.join(stateDir,'fleet-updater');await fs.mkdir(directory,{recursive:true,mode:0o700});await fs.mkdir(bootstrapDirectory,{mode:0o700});
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');const config={stateDir,platform:'win32',arch:process.arch};
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'retained-release',sourceCommit:'b'.repeat(40),sequence:1,channel:'stable',accountId,deviceIds:[deviceId],issuedAt:Date.now()-10000,expiresAt:Date.now()-1000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:process.arch,format:'tar.gz',url:'https://release.invalid/owned.tar.gz',bytes:100,sha256:'c'.repeat(64),treeDigest:'d'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'}]};
 const selected={root:path.join(stateDir,'retained-root'),envelope:signReleaseOffer(manifest,{keyId:'fixture',privateKey})},digest=sha256(Buffer.from(selected.envelope.payload,'base64'));
 const raw={schemaVersion:1,accountId,deviceId,channel:'stable',keys:{fixture:publicKey.export({type:'spki',format:'pem'})},artifactOrigins:['https://release.invalid'],initialRelease:{...selected,root:path.join(stateDir,'obsolete-bootstrap-root')},nativePins:null,pollIntervalMs:30000};
 const write=async(file,value)=>fs.writeFile(file,JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n',{mode:0o600});
 await write(path.join(bootstrapDirectory,'bootstrap.json'),raw);
 const saved={schemaVersion:1,accountId,deviceId,channel:'stable',highestSequence:1,highestDigest:digest,selected:{input:selected,digest},transition:null};
 const readConnection=async()=>({deviceId,token:'synthetic-retained-device-token',url:'https://hub.invalid'});
 return {config,selected,digest,saved,file:path.join(directory,'release-channel.json'),write,readConnection};
}
test('restart restores only the independently recorded selected digest, even when bootstrap metadata expired',async t=>{
 const f=await bootstrap(t);await f.write(f.file,f.saved);const loaded=await loadInstalledHostConfig(f.config,{readConnection:f.readConnection});assert.deepEqual(loaded.initialRelease,f.selected);
});
test('fresh provisioning cannot reuse expired bootstrap metadata and damaged selection cannot grant retention',async t=>{
 const f=await bootstrap(t);await assert.rejects(loadInstalledHostConfig(f.config,{readConnection:f.readConnection}),{code:'RELEASE_EXPIRED'});
 await f.write(f.file,{...f.saved,accountId:'f'.repeat(64)});await assert.rejects(loadInstalledHostConfig(f.config,{readConnection:f.readConnection}),{code:'FLEET_SELECTED_STATE_INVALID'});
 await f.write(f.file,{...f.saved,selected:{...f.saved.selected,digest:'f'.repeat(64)}});await assert.rejects(loadInstalledHostConfig(f.config,{readConnection:f.readConnection}),{code:'RELEASE_RETAINED_DIGEST_MISMATCH'});
});
