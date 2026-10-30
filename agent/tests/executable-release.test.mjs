import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {create as createTar} from 'tar';
import {inventory,sha256,verifyRelease} from '../src/installation/release-kit.mjs';
import {signReleaseOffer,verifyReleaseOffer,verifyRetainedReleaseOffer} from '../src/updates/release-offer.mjs';
import {prepareExecutableReleasePackage,stageExecutableRelease,verifyExecutableReleaseTree,verifyExecutablePackage} from '../src/updates/executable-release.mjs';
import {withVerifiedReleaseArchive} from '../src/updates/release-archive.mjs';

const sourceCommit='c'.repeat(40);
const write=async(root,name,text)=>{await fs.mkdir(path.dirname(path.join(root,name)),{recursive:true,mode:0o700});await fs.writeFile(path.join(root,name),text,{mode:0o600});};
async function seal(root){const files=await inventory(root);await write(root,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));return verifyRelease(root);}
async function fixture(t,platform='win32'){
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-executable-test-'));await fs.chmod(root,0o700);
 t.after(async()=>{assert.equal(path.dirname(root),parent);assert(path.basename(root).startsWith('pc-executable-test-'));await fs.rm(root,{recursive:true,force:true});});
 const input=path.join(root,'input'),builds=path.join(root,'builds'),releases=path.join(root,'releases');
 for(const directory of [input,builds,releases])await fs.mkdir(directory,{mode:0o700});
 await write(input,'src/devices/runtime-child.mjs','// inert runtime fixture; never executed\n');
 await write(input,'COMPANION.json',JSON.stringify({schemaVersion:1,sourceCommit,platform,arch:'x64'}));
 await write(input,platform==='win32'?'runtime/node.exe':'runtime/node','inert bundled runtime fixture');
 if(platform==='win32'){
  const hashes={};for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){const text='inert native fixture '+name;await write(input,'bin/windows/'+name,text);hashes[name]=sha256(text);}
  await write(input,'bin/windows/NATIVE-FEATURES.json',JSON.stringify({schemaVersion:1,profile:'extended',sha256:hashes}));
 }else if(platform==='darwin'){
  for(const [binary,meta,code,version] of [['komlan-ax','native-build.json','Accessibility.swift',null],['komlan-dialogs','system-dialog-build.json','SystemDialogs.swift',null],['pc-document-ocr','document-ocr-build.json','DocumentOCR.swift',1]]){
   const text='inert native fixture '+binary,codeText='// inert native source '+code;
   await write(input,'bin/'+binary,text);await fs.chmod(path.join(input,'bin/'+binary),0o700);await write(input,'native/'+code,codeText);
   await write(input,'bin/'+meta,JSON.stringify({...version?{version}:{},binarySha256:sha256(text),sourceSha256:sha256(codeText)}));
  }
  await write(input,'personal-commands','#!/bin/sh\nexit 1\n');await write(input,'Start Personal Commands.command','#!/bin/sh\nexit 1\n');
 }else{
  await write(input,'personal-commands','#!/bin/sh\nexit 1\n');
  for(const name of ['supervisor-entry.mjs','supervisor-bootstrap.mjs','supervisor-handoff.mjs','installed-host.mjs','browser-installed-entry.mjs'])await write(input,'src/companion/'+name,'// inert Linux browser host fixture '+name+'\n');
 }
 await seal(input);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519'),file=path.join(root,'runtime.tar.gz');
 const prepare=()=>prepareExecutableReleasePackage(input,{directory:builds,sourceCommit,platform,arch:'x64'});
 const archive=async tree=>{
  await createTar({file,cwd:path.dirname(tree),gzip:true,portable:true},[path.basename(tree)]);
  const release=await verifyRelease(tree),bytes=await fs.readFile(file),now=Date.now();
  const envelope=signReleaseOffer({schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'fixture',sourceCommit,sequence:1,channel:'owner-development',accountId:'owner-fixture',deviceIds:['owned-device'],issuedAt:now-1000,expiresAt:now+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform,arch:'x64',format:'tar.gz',url:'https://release.example.test/runtime.tar.gz',bytes:bytes.length,sha256:sha256(bytes),treeDigest:release.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]},{keyId:'publisher',privateKey});
  const context={keys:new Map([['publisher',publicKey]]),channel:'owner-development',accountId:'owner-fixture',deviceId:'owned-device',platform,arch:'x64',artifactOrigins:['https://release.example.test']};
  return {accepted:verifyReleaseOffer(envelope,context),envelope,context};
 };
 return {root,input,builds,releases,file,prepare,archive};
}

test('verified archive remains non-executable until complete authenticated mode restoration and atomic publication',async t=>{
 const f=await fixture(t),built=await f.prepare(),{accepted,envelope,context}=await f.archive(built.root);
 await withVerifiedReleaseArchive(f.file,accepted,async tree=>{
  assert.equal((await fs.readFile(path.join(tree,'EXECUTABLE.json'),'utf8')).includes('personal-commands-executable-v1'),true);
  if(process.platform!=='win32')assert.equal((await fs.stat(path.join(tree,'runtime/node.exe'))).mode&0o777,0o600);
 });
 const staged=await stageExecutableRelease(f.file,accepted,{directory:f.releases});
 assert.equal(staged.sourceCommit,sourceCommit);assert.equal(staged.alreadyStaged,false);assert.equal(path.dirname(staged.root),f.releases);assert(path.basename(staged.root).startsWith(accepted.artifact.treeDigest+'-'));
 assert.equal((await fs.readFile(path.join(staged.root,'runtime/node.exe'),'utf8')),'inert bundled runtime fixture');
 const repeated=await stageExecutableRelease(f.file,accepted,{directory:f.releases});assert.equal(repeated.root,staged.root);assert.equal(repeated.alreadyStaged,true);
 const retained=verifyRetainedReleaseOffer(envelope,{...context,now:Date.now()+7200000},accepted.digest);
 assert.equal((await verifyExecutableReleaseTree(staged.root,retained)).treeDigest,accepted.artifact.treeDigest);
 await fs.appendFile(path.join(staged.root,'src/devices/runtime-child.mjs'),'// drift');
 await assert.rejects(verifyExecutableReleaseTree(staged.root,accepted),{code:'RELEASE_CONTENT_DRIFT'});
 assert.equal((await fs.readFile(path.join(f.input,'src/devices/runtime-child.mjs'),'utf8')).includes('drift'),false);
});

test('fabricated accepted metadata cannot allocate or inspect a stage',async t=>{
 const f=await fixture(t);await assert.rejects(stageExecutableRelease(f.file,{artifact:{treeDigest:'f'.repeat(64)}},{directory:f.releases}),{code:'RELEASE_VERIFICATION_REQUIRED'});assert.deepEqual(await fs.readdir(f.releases),[]);
});

test('producer verifies executable metadata before signing without minting an activation capability',async t=>{
 const f=await fixture(t),built=await f.prepare(),plan={sourceCommit,platform:'win32',arch:'x64'};
 const verified=await verifyExecutablePackage(built.root,plan);assert.equal(verified.sourceCommit,sourceCommit);assert.equal(verified.treeDigest,built.treeDigest);
 await assert.rejects(stageExecutableRelease(f.file,verified,{directory:f.releases}),{code:'RELEASE_VERIFICATION_REQUIRED'});
 await assert.rejects(verifyExecutablePackage(built.root,{...plan,sourceCommit:'d'.repeat(40)}),{code:'RELEASE_EXECUTABLE_SOURCE_MISMATCH'});
 await assert.rejects(verifyExecutablePackage(built.root,{...plan,arch:'arm64'}),{code:'RELEASE_EXECUTABLE_PROFILE_INVALID'});
 await write(built.root,'.env','synthetic forbidden local config');await assert.rejects(verifyExecutablePackage(built.root,plan),{code:'RELEASE_UNEXPECTED_CONFIG'});
 await fs.unlink(path.join(built.root,'.env'));await fs.unlink(path.join(f.input,'src/devices/runtime-child.mjs'));await seal(f.input);await assert.rejects(f.prepare(),{code:'RELEASE_ENTRYPOINT_INVALID'});
});

test('publisher rejects stale native bundle hashes and never leaves a partial package',async t=>{
 const f=await fixture(t);await write(f.input,'bin/windows/ProcessHost.exe','changed native without matching native manifest');await seal(f.input);
 await assert.rejects(f.prepare(),{code:'RELEASE_EXECUTABLE_NATIVE_INVALID'});assert.deepEqual(await fs.readdir(f.builds),[]);
});

test('Linux browser host producer has no native helpers or external pins and authenticates its full supervisor entry set',async t=>{
 const f=await fixture(t,'linux'),built=await f.prepare(),profile=JSON.parse(await fs.readFile(path.join(built.root,'EXECUTABLE.json'),'utf8'));
 assert.equal(profile.platform,'linux');assert.deepEqual(profile.native,[]);
 assert.equal(profile.files.find(row=>row.path==='runtime/node').mode,0o700);assert.equal(profile.files.find(row=>row.path==='personal-commands').mode,0o700);
 assert.equal(profile.files.some(row=>row.path==='Start Personal Commands.command'),false);
 const plan={sourceCommit,platform:'linux',arch:'x64',nativePins:null};assert.equal((await verifyExecutablePackage(built.root,plan)).nativePins,null);
 await assert.rejects(verifyExecutablePackage(built.root,{...plan,nativePins:{root:f.input,files:[]}}),{code:'RELEASE_NATIVE_PIN_INVALID'});
 await assert.rejects(verifyExecutablePackage(built.root,{...plan,arch:'arm64'}),{code:'RELEASE_EXECUTABLE_BUILD_INVALID'});
 await write(f.input,'bin/windows/DesktopAgent.exe','not a Linux native helper');await seal(f.input);await assert.rejects(f.prepare(),{code:'RELEASE_EXECUTABLE_NATIVE_INVALID'});await fs.unlink(path.join(f.input,'bin/windows/DesktopAgent.exe'));
 await fs.unlink(path.join(f.input,'src/companion/browser-installed-entry.mjs'));await seal(f.input);await assert.rejects(f.prepare(),{code:'RELEASE_EXECUTABLE_REQUIRED_FILE'});
});

test('signed Linux x64 archive stages only its authenticated browser-host profile without desktop native identity',async t=>{
 const f=await fixture(t,'linux'),built=await f.prepare(),{accepted}=await f.archive(built.root),staged=await stageExecutableRelease(f.file,accepted,{directory:f.releases,nativePins:null});
 assert.equal(staged.sourceCommit,sourceCommit);assert.equal(staged.nativePins,null);assert.equal((await verifyExecutableReleaseTree(staged.root,accepted,{nativePins:null})).treeDigest,built.treeDigest);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(staged.root,'EXECUTABLE.json'),'utf8')).native,[]);
 await assert.rejects(verifyExecutableReleaseTree(staged.root,accepted,{nativePins:{root:f.input,files:[]}}),{code:'RELEASE_NATIVE_PIN_INVALID'});
 const profile=JSON.parse(await fs.readFile(path.join(built.root,'EXECUTABLE.json'),'utf8'));await write(built.root,'bin/windows/DesktopAgent.exe','forbidden desktop helper');profile.files.push({path:'bin/windows/DesktopAgent.exe',mode:0o700});
 await write(built.root,'EXECUTABLE.json',JSON.stringify(profile));await seal(built.root);const poisoned=await f.archive(built.root);
 await assert.rejects(stageExecutableRelease(f.file,poisoned.accepted,{directory:f.releases}),{code:'RELEASE_EXECUTABLE_NATIVE_INVALID'});
});

test('publisher never includes .env or untracked mode metadata',async t=>{
 const f=await fixture(t);await write(f.input,'.env','synthetic fixture, not credentials');await assert.rejects(f.prepare(),{code:'RELEASE_UNEXPECTED_CONFIG'});assert.deepEqual(await fs.readdir(f.builds),[]);
 await fs.unlink(path.join(f.input,'.env'));await write(f.input,'EXECUTABLE.json','{}');await seal(f.input);await assert.rejects(f.prepare(),{code:'RELEASE_EXECUTABLE_ALREADY_PREPARED'});
});

test('authenticated but malformed mode tables cannot enable unlisted or broad permissions',async t=>{
 const f=await fixture(t),built=await f.prepare();
 const profile=JSON.parse(await fs.readFile(path.join(built.root,'EXECUTABLE.json'),'utf8'));
 for(const mutate of [p=>{p.files[0].mode=0o777;},p=>{p.files.pop();},p=>{p.files.push({path:'unlisted',mode:0o700});},p=>{p.native[0].sha256='f'.repeat(64);},p=>{p.files.find(row=>row.path==='runtime/node.exe').mode=0o600;}]){
  const changed=structuredClone(profile);mutate(changed);await write(built.root,'EXECUTABLE.json',JSON.stringify(changed));await seal(built.root);
  const {accepted}=await f.archive(built.root);await assert.rejects(stageExecutableRelease(f.file,accepted,{directory:f.releases}),error=>/^RELEASE_EXECUTABLE_/.test(error.code??''));assert.deepEqual(await fs.readdir(f.releases),[]);
 }
});

test('Mac package requires external matching native identity pins, preserves the pinned tree and denies substituted binaries',async t=>{
 const f=await fixture(t,'darwin'),built=await f.prepare(),{accepted}=await f.archive(built.root),profile=JSON.parse(await fs.readFile(path.join(built.root,'EXECUTABLE.json'),'utf8'));
 await assert.rejects(stageExecutableRelease(f.file,accepted,{directory:f.releases}),{code:'RELEASE_NATIVE_PINS_REQUIRED'});assert.deepEqual(await fs.readdir(f.releases),[]);
 const pins={root:f.input,files:profile.native};
 const bad=structuredClone(pins);bad.files[0].sha256='f'.repeat(64);await assert.rejects(stageExecutableRelease(f.file,accepted,{directory:f.releases,nativePins:bad}),{code:'RELEASE_NATIVE_PIN_MISMATCH'});
 const staged=await stageExecutableRelease(f.file,accepted,{directory:f.releases,nativePins:pins});assert.equal(staged.nativePins.root,f.input);assert.deepEqual(staged.nativePins.files,profile.native);
 await fs.writeFile(path.join(f.input,'bin/komlan-ax'),'substituted pinned native');
 await assert.rejects(verifyExecutableReleaseTree(staged.root,accepted,{nativePins:pins}),{code:'RELEASE_NATIVE_PIN_MISMATCH'});
});

test('a failed atomic publication retains no runnable partial root and a later retry succeeds',async t=>{
 const f=await fixture(t),built=await f.prepare(),{accepted}=await f.archive(built.root),rename=fs.rename.bind(fs);let calls=0;
 fs.rename=async(from,to)=>{if(path.dirname(from)===f.releases&&path.basename(from).startsWith('pc-executable-stage-')){calls++;throw Object.assign(Error('owned publication fault'),{code:'OWNED_PUBLICATION_FAULT'});}return rename(from,to);};
 try{await assert.rejects(stageExecutableRelease(f.file,accepted,{directory:f.releases}),{code:'OWNED_PUBLICATION_FAULT'});assert.equal(calls,1);assert.deepEqual(await fs.readdir(f.releases),[]);}finally{fs.rename=rename;}
 assert.equal((await stageExecutableRelease(f.file,accepted,{directory:f.releases})).alreadyStaged,false);
});

test('an abandoned private extraction tree is never treated as a runnable retained release',async t=>{
 const f=await fixture(t),built=await f.prepare(),{accepted}=await f.archive(built.root),abandoned=path.join(f.releases,'pc-executable-stage-abandoned');await fs.mkdir(abandoned,{mode:0o700});await write(abandoned,'src/devices/runtime-child.mjs','incomplete');
 const staged=await stageExecutableRelease(f.file,accepted,{directory:f.releases});assert.notEqual(staged.root,abandoned);assert.equal(await fs.readFile(path.join(abandoned,'src/devices/runtime-child.mjs'),'utf8'),'incomplete');
});

test('a corrupt retained candidate cannot mask a verified copy and is preserved for diagnosis',async t=>{
 const f=await fixture(t),built=await f.prepare(),{accepted}=await f.archive(built.root),foreign=path.join(f.releases,accepted.artifact.treeDigest+'-00000000-0000-0000-0000-000000000000');await fs.mkdir(foreign,{mode:0o700});await write(foreign,'unrelated.txt','retain this foreign diagnostic');
 const staged=await stageExecutableRelease(f.file,accepted,{directory:f.releases});assert.equal(staged.rejectedRetainedCandidates,1);assert.notEqual(staged.root,foreign);
 const repeated=await stageExecutableRelease(f.file,accepted,{directory:f.releases});assert.equal(repeated.root,staged.root);assert.equal(repeated.rejectedRetainedCandidates,1);assert.equal(await fs.readFile(path.join(foreign,'unrelated.txt'),'utf8'),'retain this foreign diagnostic');
});

test('mode drift on a retained executable is rejected rather than silently repaired',{skip:process.platform==='win32'?'Windows does not expose POSIX file modes':false},async t=>{
 const f=await fixture(t),built=await f.prepare(),{accepted}=await f.archive(built.root),staged=await stageExecutableRelease(f.file,accepted,{directory:f.releases});await fs.chmod(path.join(staged.root,'runtime/node.exe'),0o600);
 await assert.rejects(verifyExecutableReleaseTree(staged.root,accepted),{code:'RELEASE_EXECUTABLE_MODE_DRIFT'});assert.equal((await fs.stat(path.join(staged.root,'runtime/node.exe'))).mode&0o777,0o600);
});

test('only inventoried internal node_modules file links are materialized',async t=>{
 const f=await fixture(t);await write(f.input,'node_modules/example/bin/run.js','// inert dependency executable\n');
 await fs.mkdir(path.join(f.input,'node_modules/.bin'),{recursive:true});
 try{await fs.symlink('../example/bin/run.js',path.join(f.input,'node_modules/.bin/example'),'file');}catch(error){if(process.platform==='win32'&&error.code==='EPERM'){t.skip('Windows token cannot create a symbolic link; no policy change attempted');return;}throw error;}
 await seal(f.input);const built=await f.prepare();assert.equal(built.normalizedLinks,1);assert.equal((await fs.lstat(path.join(built.root,'node_modules/.bin/example'))).isFile(),true);assert.equal(await fs.readFile(path.join(built.root,'node_modules/.bin/example'),'utf8'),'// inert dependency executable\n');
 await fs.symlink('node_modules/example/bin/run.js',path.join(f.input,'unqualified-link'),'file');await seal(f.input);await assert.rejects(f.prepare(),{code:'RELEASE_EXECUTABLE_LINK_DENIED'});
});
