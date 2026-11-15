import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {create as createTar} from 'tar';
import {buildReleaseOffer,readPublisherInput} from '../src/updates/release-publisher.mjs';
import {verifyReleaseOffer} from '../src/updates/release-offer.mjs';
import {inventory,sha256} from '../src/installation/release-kit.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'pc-publisher-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),now=Date.now(),sourceCommit='c'.repeat(40),artifacts=[];
 for(const platform of ['darwin','win32']){
  const runtimeRoot=path.join(root,platform),archivePath=path.join(root,platform+'.tar.gz');await fs.mkdir(path.join(runtimeRoot,'src/devices'),{recursive:true});await fs.writeFile(path.join(runtimeRoot,'src/devices/runtime-child.mjs'),'// reviewed child fixture '+platform+'\n');
  const files=await inventory(runtimeRoot);await fs.writeFile(path.join(runtimeRoot,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));
  await createTar({file:archivePath,cwd:root,gzip:true,portable:true},[platform]);artifacts.push({platform,arch:platform==='darwin'?'arm64':'x64',format:'tar.gz',runtimeRoot,archivePath,url:'https://release.example.test/v1/'+platform+'.tar.gz'});
 }
 return {root,privateKey,publicKey,plan:{releaseId:'release-one',sourceCommit,sequence:1,channel:'owner-development',accountId:'owner-fixture',deviceIds:['fixture-device'],issuedAt:now-1000,expiresAt:now+3600000,artifacts}};
}
test('publisher produces one audience-bound signed release for both actual inspected platform trees',async t=>{
 const f=await fixture(t),result=await buildReleaseOffer(f.plan,{keyId:'publisher',privateKey:f.privateKey});assert.equal(result.summary.published,false);assert.equal(result.summary.installed,false);
 for(const artifact of f.plan.artifacts){const accepted=verifyReleaseOffer(result.envelope,{keys:new Map([['publisher',f.publicKey]]),channel:f.plan.channel,accountId:f.plan.accountId,deviceId:'fixture-device',platform:artifact.platform,arch:artifact.arch,artifactOrigins:['https://release.example.test']});assert.equal(accepted.manifest.sourceCommit,f.plan.sourceCommit);assert.equal(accepted.artifact.sha256,sha256(await fs.readFile(artifact.archivePath)));}
 assert.equal(JSON.stringify(result).includes(f.root),false);assert.equal(JSON.stringify(result).includes('PRIVATE KEY'),false);assert(result.summary.artifacts.every(artifact=>artifact.archiveTreeVerified===true));
});
test('publisher refuses a missing platform or drifted source without publishing',async t=>{
 const f=await fixture(t);await assert.rejects(buildReleaseOffer({...f.plan,artifacts:[f.plan.artifacts[0]]},{keyId:'publisher',privateKey:f.privateKey}),{code:'RELEASE_BOTH_PLATFORMS_REQUIRED'});
 await assert.rejects(buildReleaseOffer({...f.plan,sourceCommit:'d'.repeat(40)},{keyId:'publisher',privateKey:f.privateKey}),{code:'RELEASE_BUILD_SOURCE_MISMATCH'});
});
test('publisher signs one Windows x64 tree only for a targeted release',async t=>{
 const f=await fixture(t),windows=f.plan.artifacts.find(artifact=>artifact.platform==='win32'),plan={...f.plan,releaseId:'targeted-v1-windows-only',artifacts:[windows]};
 const built=await buildReleaseOffer(plan,{keyId:'publisher',privateKey:f.privateKey});
 const accepted=verifyReleaseOffer(built.envelope,{keys:new Map([['publisher',f.publicKey]]),channel:plan.channel,accountId:plan.accountId,deviceId:'fixture-device',platform:'win32',arch:'x64',artifactOrigins:['https://release.example.test']});
 assert.deepEqual(accepted.manifest.deviceIds,plan.deviceIds);assert.deepEqual(accepted.manifest.artifacts.map(a=>a.platform),['win32']);
 assert.equal(built.summary.artifacts[0].archiveTreeVerified,true);
 await assert.rejects(buildReleaseOffer({...plan,releaseId:'shared-windows-only'},{keyId:'publisher',privateKey:f.privateKey}),{code:'RELEASE_BOTH_PLATFORMS_REQUIRED'});
 await assert.rejects(buildReleaseOffer({...plan,artifacts:[{...windows,arch:'arm64'}]},{keyId:'publisher',privateKey:f.privateKey}),{code:'RELEASE_BOTH_PLATFORMS_REQUIRED'});
});
test('publisher rejects local configuration and changed runtime bytes even when archive bytes exist',async t=>{
 const f=await fixture(t),options={keyId:'publisher',privateKey:f.privateKey};await fs.writeFile(path.join(f.plan.artifacts[0].runtimeRoot,'.env'),'fixture only');
 await assert.rejects(buildReleaseOffer(f.plan,options),{code:'RELEASE_UNEXPECTED_CONFIG'});
 await fs.unlink(path.join(f.plan.artifacts[0].runtimeRoot,'.env'));await fs.appendFile(path.join(f.plan.artifacts[1].runtimeRoot,'src/devices/runtime-child.mjs'),'// drift');
 await assert.rejects(buildReleaseOffer(f.plan,options),{code:'RELEASE_CONTENT_DRIFT'});
});
test('publisher inputs are bounded private regular files read through one identity-bound handle',async t=>{
 const f=await fixture(t),file=path.join(f.root,'publisher.pem');await fs.writeFile(file,'fixture-private-key-bytes',{mode:0o600});
 assert.equal((await readPublisherInput(file,64,{privateFile:true})).toString(),'fixture-private-key-bytes');
 await fs.writeFile(file,'x'.repeat(65));await assert.rejects(readPublisherInput(file,64),{code:'RELEASE_PUBLISHER_INPUT_INVALID'});
 await assert.rejects(readPublisherInput(f.root,64),{code:'RELEASE_PUBLISHER_INPUT_INVALID'});
});

test('publisher rejects substituted and non-archive bytes instead of signing unrelated tree assertions',async t=>{
 const f=await fixture(t),options={keyId:'publisher',privateKey:f.privateKey};
 await fs.copyFile(f.plan.artifacts[1].archivePath,f.plan.artifacts[0].archivePath);
 await assert.rejects(buildReleaseOffer(f.plan,options),{code:'RELEASE_CONTENT_MISMATCH'});
 await fs.writeFile(f.plan.artifacts[0].archivePath,'plain text is not a runtime archive');await assert.rejects(buildReleaseOffer(f.plan,options));
});

test('publisher explicitly refuses zip until a qualified zip profile exists',async t=>{
 const f=await fixture(t);f.plan.artifacts[0].format='zip';f.plan.artifacts[0].archivePath=f.plan.artifacts[0].archivePath.replace('.tar.gz','.zip');
 await assert.rejects(buildReleaseOffer(f.plan,{keyId:'publisher',privateKey:f.privateKey}),{code:'RELEASE_PUBLISHER_FORMAT_UNSUPPORTED'});
});

test('publisher rechecks expiry after the final archive readback',async t=>{
 const f=await fixture(t),open=fs.open.bind(fs),now=Date.now;let reads=0;
 fs.open=async(file,...args)=>{const handle=await open(file,...args);if(file===f.plan.artifacts[1].archivePath&&++reads===3)Date.now=()=>f.plan.expiresAt;return handle;};
 try{await assert.rejects(buildReleaseOffer(f.plan,{keyId:'publisher',privateKey:f.privateKey}),{code:'RELEASE_EXPIRED'});assert.equal(reads,3);}
 finally{fs.open=open;Date.now=now;}
});
