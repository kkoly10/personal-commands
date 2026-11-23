import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {create as createTar} from 'tar';
import {inventory,sha256,verifyRelease} from '../src/installation/release-kit.mjs';
import {prepareExecutableReleasePackage} from '../src/updates/executable-release.mjs';
import {createPublicationPlan,buildFleetReleasePublication,publishApprovedRelease,protectedWindowsComponentPaths} from '../src/updates/fleet-release-publication.mjs';
import {buildReleaseOffer} from '../src/updates/release-publisher.mjs';

const sourceCommit='b'.repeat(40),owner='synthetic-owner-credential-for-fixture-only';
const write=async(root,name,value)=>{const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});await fs.writeFile(file,value,{mode:0o600});};
const windowsRecoveryFiles=['scripts/coordinate-windows-cold-recovery.ps1','scripts/recover-windows-custody.mjs','scripts/repair-offline-fleet.mjs',
 'src/companion/windows-offline-fleet-repair.mjs','src/companion/windows-cold-boundary.mjs','src/platform/windows-cold-boundary.ps1',
 'src/platform/windows-offline-coordinator-proof.ps1','native/windows/launch-device.ps1','native/windows/device-lifecycle.ps1','native/windows/process-job.ps1'];
async function fixture(t,{linux=false,omitMacCli=false,omitWindowsRecoveryFile=null}={}){
 const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'pc-fleet-publication-'));t.after(async()=>{assert.equal(path.dirname(root),await fs.realpath(os.tmpdir()));assert(path.basename(root).startsWith('pc-fleet-publication-'));await fs.rm(root,{recursive:true,force:true});});
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),origin='https://fleet.invalid',deviceId=randomUUID();
 const trust={schemaVersion:1,keyId:'owned-fixture',publicKey:publicKey.export({type:'spki',format:'pem'}),publicKeySha256:sha256(publicKey.export({type:'spki',format:'der'})),accountId:sha256(owner),artifactOrigins:[origin],hubOrigin:origin,channel:'owner-development'},artifacts=[];
 for(const platform of (linux?['win32','darwin','linux']:['win32','darwin'])){
  const input=path.join(root,platform),builds=path.join(root,platform+'-builds');await fs.mkdir(input,{mode:0o700});await fs.mkdir(builds,{mode:0o700});
  await write(input,'src/devices/runtime-child.mjs','// inert fixture; no native or runtime executable is run\n');await write(input,'COMPANION.json',JSON.stringify({schemaVersion:1,sourceCommit,platform,arch:'x64'}));await write(input,platform==='win32'?'runtime/node.exe':'runtime/node','inert synthetic runtime');
  for(const name of ['src/companion/supervisor-entry.mjs','src/companion/supervisor-bootstrap.mjs','src/companion/supervisor-handoff.mjs','src/companion/installed-host.mjs','src/companion/bootstrap-config.mjs','src/companion/fleet-updater.mjs','apps/mcp-http/src/index.mjs','apps/mcp-http/src/shutdown.mjs','apps/mcp-stdio/src/index.mjs',...(platform==='linux'?['src/companion/browser-installed-entry.mjs','src/devices/browser-hosted-runtime.mjs']:[]),...(platform==='darwin'&&!omitMacCli?['scripts/mac-repair-offline-fleet.mjs']:[]),...(platform==='win32'?['scripts/cloud-device.mjs','scripts/start-device.mjs',...windowsRecoveryFiles.filter(name=>name!==omitWindowsRecoveryFile),...protectedWindowsComponentPaths.filter(name=>name.endsWith('.ps1'))]:[])])await write(input,name,'// inert shipped fixture '+name+'\n');
  if(platform==='win32'){
   const hashes={};for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){const content='inert synthetic '+name;await write(input,'bin/windows/'+name,content);hashes[name]=sha256(content);}
   await write(input,'bin/windows/NATIVE-FEATURES.json',JSON.stringify({schemaVersion:1,profile:'extended',sha256:hashes}));
  }else if(platform==='darwin'){
   for(const [binary,meta,code,version] of [['komlan-ax','native-build.json','Accessibility.swift',null],['komlan-dialogs','system-dialog-build.json','SystemDialogs.swift',null],['pc-document-ocr','document-ocr-build.json','DocumentOCR.swift',1]]){const content='inert synthetic '+binary,codeText='// inert '+code;await write(input,'bin/'+binary,content);await fs.chmod(path.join(input,'bin',binary),0o700);await write(input,'native/'+code,codeText);await write(input,'bin/'+meta,JSON.stringify({...version?{version}:{},sourceSha256:sha256(codeText),binarySha256:sha256(content)}));}
   await write(input,'personal-commands','#!/bin/sh\nexit 1\n');await write(input,'Start Personal Commands.command','#!/bin/sh\nexit 1\n');
  }else await write(input,'personal-commands','#!/bin/sh\nexit 1\n');
  const files=await inventory(input);await write(input,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));
  const built=await prepareExecutableReleasePackage(input,{directory:builds,sourceCommit,platform,arch:'x64'}),archivePath=path.join(root,platform+'.tar.gz');await createTar({file:archivePath,cwd:path.dirname(built.root),portable:true,gzip:true},[path.basename(built.root)]);
  const profile=JSON.parse(await fs.readFile(path.join(built.root,'EXECUTABLE.json'),'utf8'));
  const release=JSON.parse(await fs.readFile(path.join(built.root,'RELEASE.json'),'utf8'));
  artifacts.push({platform,arch:'x64',format:'tar.gz',url:origin+'/releases/'+platform+'.tar.gz',runtimeRoot:built.root,archivePath,nativePins:platform==='darwin'?{root:input,files:profile.native}:null,componentBaseline:platform==='win32'?{schemaVersion:1,kind:'installed-protected-components-v1',deviceId,sourceCommit:'a'.repeat(40),files:protectedWindowsComponentPaths.map(name=>{const row=release.files.find(row=>row.path===name);return {path:name,sha256:row.sha256,size:row.size};})}:null,qualification:{schemaVersion:1,kind:'local-fleet-release-qualification-v1',sourceCommit,platform,arch:'x64',treeDigest:built.treeDigest,archiveSha256:sha256(await fs.readFile(archivePath)),result:'passed',checks:1}});
 }
 const now=Date.now(),plan={releaseId:'owned-release-1',sourceCommit,sequence:1,channel:'owner-development',accountId:trust.accountId,deviceIds:[deviceId],issuedAt:now-1000,expiresAt:now+3600000,artifacts};
 const fetchImpl=async(url,options)=>{assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);const artifact=plan.artifacts.find(a=>a.url===url);assert.ok(artifact);return new Response(await fs.readFile(artifact.archivePath));};
 return {root,trust,privateKey,publicKey,plan,fetchImpl,connection:{url:origin,token:owner},receiptFile:path.join(root,'publication.json')};
}
test('one prepared publication binds both executable profiles, exact archives and one source without leaking local paths',async t=>{
 const f=await fixture(t),built=await buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey});
 assert.equal(built.summary.executableProfileVerified,true);assert.equal(built.summary.localQualificationReceiptsBound,true);assert.equal(built.summary.protectedNativeUpgradeVerified,false);assert.equal(built.summary.published,false);assert.equal(built.summary.qualificationIsAttestation,false);
 assert.equal(built.summary.audienceScope,'compatible_fleet');assert.equal(built.summary.allCompatibleDevicesAssignedByService,true);
 assert.ok(!JSON.stringify(built).includes(f.root));assert.ok(!JSON.stringify(built).includes('PRIVATE KEY'));const manifest=JSON.parse(Buffer.from(built.envelope.payload,'base64'));assert.equal(manifest.artifacts.length,2);assert.equal(manifest.sourceCommit,sourceCommit);
});
test('a Mac fleet release without its cold repair CLI cannot be signed',async t=>{
 const f=await fixture(t,{omitMacCli:true});
 await assert.rejects(buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey}),{code:'FLEET_SUPERVISOR_PACKAGE_INCOMPLETE'});
});
test('targeted-v1 publication summary identifies the exact signed rollout audience',async t=>{
 const f=await fixture(t),plan={...f.plan,releaseId:'targeted-v1-owner-release-2'};
 const built=await buildFleetReleasePublication(plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey});
 assert.equal(built.summary.audienceScope,'signed_device_ids');assert.equal(built.summary.allCompatibleDevicesAssignedByService,false);
 assert.deepEqual(built.summary.approvedDeviceIds,plan.deviceIds);
 assert.deepEqual(JSON.parse(Buffer.from(built.envelope.payload,'base64')).deviceIds,plan.deviceIds);
});
test('a targeted Mac-only release retains local profile, archive and exact audience checks',async t=>{
 const f=await fixture(t),plan={...f.plan,releaseId:'targeted-v1-mac-repair',artifacts:f.plan.artifacts.filter(artifact=>artifact.platform==='darwin')};
 const built=await buildFleetReleasePublication(plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey});
 const manifest=JSON.parse(Buffer.from(built.envelope.payload,'base64'));
 assert.deepEqual(manifest.artifacts.map(artifact=>artifact.platform),['darwin']);assert.deepEqual(manifest.deviceIds,plan.deviceIds);
 assert.equal(built.summary.audienceScope,'signed_device_ids');assert.deepEqual(built.summary.protectedComponentBaselineDeviceIds,[]);
 const unqualified=structuredClone(plan);unqualified.artifacts[0].qualification.archiveSha256='e'.repeat(64);
 await assert.rejects(buildFleetReleasePublication(unqualified,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey}),{code:'FLEET_PUBLICATION_QUALIFICATION_DRIFT'});
 assert.throws(()=>createPublicationPlan({...plan,releaseId:'shared-mac-release'},{trust:f.trust}),{code:'RELEASE_BOTH_PLATFORMS_REQUIRED'});
 assert.throws(()=>createPublicationPlan({...plan,artifacts:[f.plan.artifacts.find(artifact=>artifact.platform==='win32')]},{trust:f.trust}),{code:'RELEASE_BOTH_PLATFORMS_REQUIRED'});
});
test('exact Windows recovery has no Mac build dependency and disallows a protected native delta',async t=>{
 const f=await fixture(t),options={trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey};
 const plan={...f.plan,releaseId:'targeted-v1-windows-recovery-owner-laptop',artifacts:[f.plan.artifacts.find(artifact=>artifact.platform==='win32')]};
 await assert.rejects(buildReleaseOffer(plan,options),{code:'FLEET_PUBLICATION_QUALIFICATION_REQUIRED'});
 const {envelope,summary}=await buildFleetReleasePublication(plan,options);
 const manifest=JSON.parse(Buffer.from(envelope.payload,'base64'));
 assert.deepEqual(manifest.artifacts.map(({platform,arch})=>[platform,arch]),[['win32','x64']]);
 assert.deepEqual(manifest.deviceIds,plan.deviceIds);
 assert.equal(summary.protectedComponentsUnchanged,true);
 const published=await publishApprovedRelease({...f,envelope,request:async(_connection,route,{timeoutMs})=>{
  assert.equal(route,'/admin/releases/publish');assert.equal(timeoutMs,150000);
  return {published:true,digest:summary.releaseDigest,sequence:plan.sequence,currentSequence:plan.sequence};
 }});
 assert.equal(published.published,true);
 const differentBaseline=structuredClone(plan);differentBaseline.artifacts[0].componentBaseline.files[0].sha256='f'.repeat(64);
 await assert.rejects(buildFleetReleasePublication(differentBaseline,{...options,verifyProtectedUpgrade:()=>assert.fail('unexpected protected update')}),{code:'FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED'});
 for(const changed of [{deviceIds:[...plan.deviceIds,randomUUID()]},{artifacts:f.plan.artifacts},{artifacts:[{...plan.artifacts[0],arch:'arm64'}]}]){
  assert.throws(()=>createPublicationPlan({...plan,...changed},options),{code:'RELEASE_WINDOWS_RECOVERY_SCOPE_INVALID'});
 }
});
test('only Windows-only recovery publication requires the v2 native proof helper',async t=>{
 const f=await fixture(t,{omitWindowsRecoveryFile:'src/platform/windows-offline-coordinator-proof.ps1'});
 const options={trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey};
 const recovery={...f.plan,releaseId:'targeted-v1-windows-recovery-owner-laptop',artifacts:[f.plan.artifacts.find(artifact=>artifact.platform==='win32')]};
 await assert.rejects(buildFleetReleasePublication(recovery,options),{code:'FLEET_SUPERVISOR_PACKAGE_INCOMPLETE'});
 assert.equal((await buildFleetReleasePublication(f.plan,options)).summary.executableProfileVerified,true);
});
test('one source can include the restricted Linux browser component alongside both desktop platforms',async t=>{
 const f=await fixture(t,{linux:true}),built=await buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey});
 const manifest=JSON.parse(Buffer.from(built.envelope.payload,'base64'));assert.deepEqual(manifest.artifacts.map(a=>a.platform).sort(),['darwin','linux','win32']);assert.equal(manifest.artifacts.find(a=>a.platform==='linux').arch,'x64');
 assert.equal(built.summary.artifacts.every(a=>a.archiveTreeVerified),true);
 const wrongArch=structuredClone(f.plan);wrongArch.artifacts.find(a=>a.platform==='linux').arch='arm64';assert.throws(()=>createPublicationPlan(wrongArch,{trust:f.trust}),{code:'FLEET_PUBLICATION_ARTIFACT_INVALID'});
});
test('a missing platform, unknown origin or mismatched local qualification cannot reach signing/publication',async t=>{
 const f=await fixture(t);assert.throws(()=>createPublicationPlan({...f.plan,artifacts:[f.plan.artifacts[0]]},{trust:f.trust}),{code:'RELEASE_BOTH_PLATFORMS_REQUIRED'});
 const foreign=structuredClone(f.plan);foreign.artifacts[0].url='https://foreign.invalid/release.tar.gz';assert.throws(()=>createPublicationPlan(foreign,{trust:f.trust}),{code:'RELEASE_ARTIFACT_ORIGIN_DENIED'});
 const unqualified=structuredClone(f.plan);unqualified.artifacts[0].qualification.sourceCommit='d'.repeat(40);assert.throws(()=>createPublicationPlan(unqualified,{trust:f.trust}),{code:'FLEET_PUBLICATION_QUALIFICATION_REQUIRED'});
 const drifted=structuredClone(f.plan);drifted.artifacts[0].qualification.archiveSha256='e'.repeat(64);await assert.rejects(buildFleetReleasePublication(drifted,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey}),{code:'FLEET_PUBLICATION_QUALIFICATION_DRIFT'});
 const {privateKey}=generateKeyPairSync('ed25519');await assert.rejects(buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey}),{code:'FLEET_PUBLICATION_SIGNER_MISMATCH'});
});
test('untrusted hub and mismatched owner refuse before a network call or intent write',async t=>{
 const f=await fixture(t),{envelope}=await buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey}),request=()=>assert.fail('unexpected credential-bearing network call');
 await assert.rejects(publishApprovedRelease({...f,envelope,connection:{...f.connection,url:'https://foreign.invalid'},request}),{code:'FLEET_PUBLICATION_HUB_MISMATCH'});
 await assert.rejects(publishApprovedRelease({...f,envelope,connection:{...f.connection,token:'incorrect-owner-credential-123456'},request}),{code:'FLEET_PUBLICATION_HUB_MISMATCH'});
 assert.equal(await fs.access(f.receiptFile).then(()=>true,()=>false),false);
});
test('a protected broker or maintenance patch cannot silently leave an enrolled administrator component behind',async t=>{
 const f=await fixture(t),changed=structuredClone(f.plan);changed.artifacts[0].componentBaseline.files[0].sha256='f'.repeat(64);
 await assert.rejects(buildFleetReleasePublication(changed,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey}),{code:'FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED'});
 let checked=false;const built=await buildFleetReleasePublication(changed,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey,verifyProtectedUpgrade:async receipt=>{checked=true;assert.deepEqual(receipt.changedPaths,['bin/windows/ProcessHost.exe']);assert.deepEqual(receipt.targetFiles.map(row=>row.path),protectedWindowsComponentPaths);assert.equal(receipt.targetFiles[0].sha256,f.plan.artifacts[0].componentBaseline.files[0].sha256);return true;}});
 assert.equal(checked,true);assert.equal(built.summary.protectedNativeUpgradeVerified,true);assert.equal(built.summary.protectedComponentsUnchanged,false);
});
test('a lost publication acknowledgement reconciles the exact envelope/digest and never signs a new sequence',async t=>{
 const f=await fixture(t),{envelope}=await buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey}),digest=sha256(Buffer.from(envelope.payload,'base64'));let posts=0;
 const first=async(_connection,route,{body})=>{assert.equal(route,'/admin/releases/publish');assert.deepEqual(body,{envelope,channel:f.plan.channel});posts++;throw Object.assign(Error('synthetic lost response'),{code:'DEVICE_NETWORK_TIMEOUT'});};
 await assert.rejects(publishApprovedRelease({...f,envelope,request:first}),e=>e.code==='DEVICE_NETWORK_TIMEOUT'&&e.effectOutcome==='unknown'&&e.retrySafe===false);
 const intent=JSON.parse(await fs.readFile(f.receiptFile,'utf8'));assert.equal(intent.phase,'outcome_unknown');assert.equal(intent.digest,digest);assert.ok(!JSON.stringify(intent).includes(owner));
 const resumed=await publishApprovedRelease({...f,envelope,request:async(_connection,route)=>{assert.ok(route.startsWith('/admin/releases/status?'));return {template:{digest,sequence:1}};}});
 assert.equal(resumed.published,true);assert.equal(resumed.reconciled,true);assert.equal(posts,1);
 const saved=JSON.parse(await fs.readFile(f.receiptFile,'utf8'));assert.equal(saved.requestId,intent.requestId);assert.equal(saved.sequence,1);
});
test('wrong hosted bytes or redirect failure refuse publication before any owner-authenticated write',async t=>{
 const f=await fixture(t),{envelope}=await buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey});let posts=0;
 const request=()=>{posts++;assert.fail('hosted artifact mismatch must not publish');};
 await assert.rejects(publishApprovedRelease({...f,envelope,request,fetchImpl:async()=>new Response('incorrect hosted bytes')}),{code:'FLEET_HOSTED_ARTIFACT_MISMATCH'});assert.equal(posts,0);
 assert.equal(JSON.parse(await fs.readFile(f.receiptFile,'utf8')).phase,'prepared');
 await assert.rejects(publishApprovedRelease({...f,envelope,request,fetchImpl:async(_url,options)=>{assert.equal(options.redirect,'error');throw new TypeError('synthetic redirect refusal');}}),{code:'FLEET_HOSTED_ARTIFACT_UNAVAILABLE'});assert.equal(posts,0);
});
test('when a receipt query cannot prove publication, retry uses the identical envelope and immutable sequence',async t=>{
 const f=await fixture(t),{envelope}=await buildFleetReleasePublication(f.plan,{trust:f.trust,keyId:f.trust.keyId,privateKey:f.privateKey}),digest=sha256(Buffer.from(envelope.payload,'base64'));let attempts=0;
 const request=async(_connection,route,{body}={})=>{if(route.includes('/status?'))return {template:null};attempts++;assert.deepEqual(body.envelope,envelope);if(attempts===1)throw Object.assign(Error(),{code:'DEVICE_NETWORK_TIMEOUT'});return {published:true,digest,sequence:1,currentSequence:1,idempotent:true};};
 await assert.rejects(publishApprovedRelease({...f,envelope,request}),{code:'DEVICE_NETWORK_TIMEOUT'});const result=await publishApprovedRelease({...f,envelope,request});assert.equal(result.idempotent,true);assert.equal(attempts,2);assert.equal(result.currentAssignmentVerified,true);
 const changed={...envelope,payload:Buffer.from(envelope.payload,'base64').toString('base64').replace(/^./,'A')};await assert.rejects(publishApprovedRelease({...f,envelope:changed,request}),e=>e.code==='FLEET_PUBLICATION_RECEIPT_MISMATCH'||e.code==='RELEASE_ENVELOPE_INVALID');
});
