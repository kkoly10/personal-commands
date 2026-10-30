import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {signReleaseOffer,verifyReleaseOffer,verifyRetainedReleaseOffer,createReleaseTreeVerifier,stageReleaseArtifact,verifyReleaseTree} from '../src/updates/release-offer.mjs';
import {inventory,sha256} from '../src/installation/release-kit.mjs';

function fixture(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),bytes=Buffer.from('owned runtime archive bytes'),now=Date.now();
 const artifact=platform=>({platform,arch:platform==='darwin'?'arm64':'x64',format:'tar.gz',url:'https://release.example.test/v1/'+platform+'.tar.gz',bytes:bytes.length,sha256:sha256(bytes),treeDigest:'a'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'});
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'v1',sourceCommit:'b'.repeat(40),sequence:1,channel:'owner-development',accountId:'owner-fixture',deviceIds:['fixture-mac','fixture-windows'],issuedAt:now-1000,expiresAt:now+3600000,protocolVersion:1,stateVersion:1,artifacts:[artifact('darwin'),artifact('win32')]};
 const context={keys:new Map([['publisher',publicKey]]),channel:manifest.channel,accountId:manifest.accountId,deviceId:'fixture-windows',platform:'win32',arch:'x64',artifactOrigins:['https://release.example.test'],now};
 const envelope=value=>signReleaseOffer(value,{keyId:'publisher',privateKey});
 return {manifest,context,envelope,bytes};
}
async function temp(t){const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'pc-release-offer-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}

test('one signed release selects its exact Mac or Windows package and retains immutable metadata',()=>{
 const f=fixture(),envelope=f.envelope(f.manifest),windows=verifyReleaseOffer(envelope,f.context),mac=verifyReleaseOffer(envelope,{...f.context,deviceId:'fixture-mac',platform:'darwin',arch:'arm64'});
 assert.equal(windows.artifact.platform,'win32');assert.equal(mac.artifact.platform,'darwin');assert.equal(windows.digest,mac.digest);
 assert(Object.isFrozen(windows.manifest.artifacts[0]));assert.throws(()=>{windows.artifact.url='https://other.invalid/x.tar.gz';},TypeError);
});
test('unknown signer, signature corruption and unsigned instructions are rejected',()=>{
 const f=fixture(),envelope=f.envelope(f.manifest);
 assert.throws(()=>verifyReleaseOffer({...envelope,keyId:'other'},f.context),{code:'RELEASE_SIGNER_UNTRUSTED'});
 assert.throws(()=>verifyReleaseOffer({...envelope,signature:Buffer.alloc(64).toString('base64')},f.context),{code:'RELEASE_SIGNATURE_INVALID'});
 assert.throws(()=>verifyReleaseOffer(f.envelope({...f.manifest,force:true}),f.context),{code:'RELEASE_METADATA_INVALID'});
});
for(const [field,value,code] of [['accountId','other','RELEASE_ACCOUNT_MISMATCH'],['deviceIds',['other'],'RELEASE_DEVICE_MISMATCH'],['channel','stable','RELEASE_CHANNEL_MISMATCH'],['protocolVersion',2,'RELEASE_COMPATIBILITY_BLOCKED'],['stateVersion',2,'RELEASE_COMPATIBILITY_BLOCKED']])test('release context rejects incompatible '+field,()=>{
 const f=fixture();assert.throws(()=>verifyReleaseOffer(f.envelope({...f.manifest,[field]:value}),f.context),{code});
});
test('expiration, future issue time, rollback and equal-sequence equivocation are rejected',()=>{
 const f=fixture(),envelope=f.envelope(f.manifest),accepted=verifyReleaseOffer(envelope,f.context);
 assert.throws(()=>verifyReleaseOffer(envelope,{...f.context,now:f.manifest.expiresAt}),{code:'RELEASE_EXPIRED'});
 assert.throws(()=>verifyReleaseOffer(envelope,{...f.context,now:f.manifest.issuedAt-60001}),{code:'RELEASE_EXPIRED'});
 assert.throws(()=>verifyReleaseOffer(envelope,{...f.context,highestSequence:2,highestDigest:accepted.digest}),{code:'RELEASE_DOWNGRADE_REJECTED'});
 assert.throws(()=>verifyReleaseOffer(f.envelope({...f.manifest,releaseId:'other'}),{...f.context,highestSequence:1,highestDigest:accepted.digest}),{code:'RELEASE_EQUIVOCATION_REJECTED'});
 assert.equal(verifyReleaseOffer(envelope,{...f.context,highestSequence:1,highestDigest:accepted.digest}).digest,accepted.digest);
});
test('remote artifacts require exact trusted HTTPS origins, strings, unique targets and a supported architecture',()=>{
 const f=fixture();
 for(const url of ['http://release.example.test/v1/win32.tar.gz','https://elsewhere.example.test/x.tar.gz','https://release.example.test/x.tar.gz?token=private']){const m=structuredClone(f.manifest);m.artifacts[1].url=url;assert.throws(()=>verifyReleaseOffer(f.envelope(m),f.context),{code:'RELEASE_ARTIFACT_ORIGIN_DENIED'});}
 for(const field of ['url','sha256','treeDigest']){const m=structuredClone(f.manifest);m.artifacts[1][field]=[m.artifacts[1][field]];assert.throws(()=>verifyReleaseOffer(f.envelope(m),f.context),{code:'RELEASE_ARTIFACT_INVALID'});}
 const m=structuredClone(f.manifest);m.artifacts.push(m.artifacts[1]);assert.throws(()=>verifyReleaseOffer(f.envelope(m),f.context),{code:'RELEASE_ARTIFACT_AMBIGUOUS'});
 assert.throws(()=>verifyReleaseOffer(f.envelope(f.manifest),{...f.context,arch:'arm64'}),{code:'RELEASE_PLATFORM_UNSUPPORTED'});
});
test('verified artifact bytes stage without execution, redirect following or replacement',async t=>{
 const root=await temp(t),f=fixture(),accepted=verifyReleaseOffer(f.envelope(f.manifest),f.context),fetchImpl=async(url,options)=>{assert.equal(url,accepted.artifact.url);assert.equal(options.redirect,'error');return new Response(f.bytes);};
 const staged=await stageReleaseArtifact(accepted,{directory:root,fetchImpl});assert.equal(staged.executed,false);assert.deepEqual(await fs.readFile(staged.file),f.bytes);
 await assert.rejects(stageReleaseArtifact(accepted,{directory:root,fetchImpl}),{code:'RELEASE_ARTIFACT_ALREADY_STAGED'});assert.deepEqual(await fs.readFile(staged.file),f.bytes);
 assert.deepEqual((await fs.readdir(root)).filter(name=>name.includes('.partial-')),[]);
});
for(const fault of ['oversize','corrupt','unavailable'])test('artifact '+fault+' leaves no staged or partial files',async t=>{
 const root=await temp(t),f=fixture(),accepted=verifyReleaseOffer(f.envelope(f.manifest),f.context);
 const fetchImpl=async()=>fault==='unavailable'?new Response('no',{status:503}):new Response(fault==='oversize'?Buffer.concat([f.bytes,Buffer.from('x')]):Buffer.alloc(f.bytes.length));
 await assert.rejects(stageReleaseArtifact(accepted,{directory:root,fetchImpl}));assert.deepEqual(await fs.readdir(root),[]);
});
test('a caller-fabricated frozen accepted value cannot stage or verify an executable tree',async t=>{
 const root=await temp(t),f=fixture(),accepted=verifyReleaseOffer(f.envelope(f.manifest),f.context),forged=Object.freeze({...accepted});
 await assert.rejects(stageReleaseArtifact(forged,{directory:root,fetchImpl:async()=>{throw Error('must not fetch');}}),{code:'RELEASE_VERIFICATION_REQUIRED'});
 await assert.rejects(verifyReleaseTree(root,forged),{code:'RELEASE_VERIFICATION_REQUIRED'});
});
test('expiry during download refuses publication and cleans the partial file',async t=>{
 const root=await temp(t),f=fixture(),accepted=verifyReleaseOffer(f.envelope(f.manifest),f.context),now=Date.now;
 try{await assert.rejects(stageReleaseArtifact(accepted,{directory:root,fetchImpl:async()=>{Date.now=()=>f.manifest.expiresAt;return new Response(f.bytes);}}),{code:'RELEASE_EXPIRED'});}
 finally{Date.now=now;}
 assert.deepEqual(await fs.readdir(root),[]);
});
test('interrupted streaming download cleans partial state and a verified retry can stage normally',async t=>{
 const root=await temp(t),f=fixture(),accepted=verifyReleaseOffer(f.envelope(f.manifest),f.context);
 const stream=new ReadableStream({start(controller){controller.enqueue(f.bytes.subarray(0,3));controller.error(Error('test transport lost'));}});
 await assert.rejects(stageReleaseArtifact(accepted,{directory:root,fetchImpl:async()=>new Response(stream)}));assert.deepEqual(await fs.readdir(root),[]);
 const result=await stageReleaseArtifact(accepted,{directory:root,fetchImpl:async()=>new Response(f.bytes)});assert.equal(result.executed,false);assert.deepEqual(await fs.readFile(result.file),f.bytes);
});
test('staged tree source and inventory must match the signed package before child selection',async t=>{
 const root=await temp(t),f=fixture();await fs.mkdir(path.join(root,'src/devices'),{recursive:true});await fs.writeFile(path.join(root,'src/devices/runtime-child.mjs'),'// verified source only\n');
 const files=await inventory(root),treeDigest=sha256(JSON.stringify(files));await fs.writeFile(path.join(root,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit:f.manifest.sourceCommit,treeDigest,files}));
 f.manifest.artifacts[1].treeDigest=treeDigest;const accepted=verifyReleaseOffer(f.envelope(f.manifest),f.context),verified=await verifyReleaseTree(root,accepted);
 assert.equal(verified.releaseDigest,accepted.digest);assert.equal(verified.childPath,path.join(root,'src/devices/runtime-child.mjs'));
 const verifySelection=createReleaseTreeVerifier({...f.context,highestSequence:2,highestDigest:'c'.repeat(64)}),input={root,envelope:f.envelope(f.manifest),purpose:'rollback'};
 await assert.rejects(verifySelection(input),{code:'RELEASE_DOWNGRADE_REJECTED'});
 const rollback=await verifySelection(input,{purpose:'rollback',expectedReleaseDigest:accepted.digest});assert.equal(rollback.releaseDigest,accepted.digest);assert.equal(rollback.runtimeRoot,root);
 await fs.appendFile(verified.childPath,'// changed');await assert.rejects(verifyReleaseTree(root,accepted),{code:'RELEASE_CONTENT_DRIFT'});
});
test('retained rollback permits only the exact previously qualified offer without lowering a watermark',async t=>{
 const root=await temp(t),f=fixture(),envelope=f.envelope(f.manifest),accepted=verifyReleaseOffer(envelope,f.context),context={...f.context,now:f.manifest.expiresAt+1,highestSequence:2,highestDigest:'c'.repeat(64)};
 assert.throws(()=>verifyReleaseOffer(envelope,context),{code:'RELEASE_EXPIRED'});
 assert.throws(()=>verifyRetainedReleaseOffer(envelope,context,'d'.repeat(64)),{code:'RELEASE_RETAINED_DIGEST_MISMATCH'});
 assert.throws(()=>verifyRetainedReleaseOffer(envelope,f.context),{code:'RELEASE_RETAINED_DIGEST_MISMATCH'});
 const retained=verifyRetainedReleaseOffer(envelope,context,accepted.digest);assert.equal(retained.digest,accepted.digest);assert.equal(context.highestSequence,2);
 await assert.rejects(stageReleaseArtifact(retained,{directory:root,fetchImpl:async()=>{throw Error('must not fetch');}}),{code:'RELEASE_RETAINED_NOT_STAGABLE'});
 assert.throws(()=>verifyRetainedReleaseOffer(envelope,{...context,accountId:'other'},accepted.digest),{code:'RELEASE_ACCOUNT_MISMATCH'});
});
