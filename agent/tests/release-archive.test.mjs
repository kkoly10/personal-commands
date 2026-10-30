import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {generateKeyPairSync} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {Header,create as createTar} from 'tar';
import {inventory,sha256} from '../src/installation/release-kit.mjs';
import {signReleaseOffer,verifyReleaseOffer} from '../src/updates/release-offer.mjs';
import {verifyReleaseArchive,withVerifiedReleaseArchive} from '../src/updates/release-archive.mjs';
import {companionTarArguments} from '../src/companion/package.mjs';

async function fixture(t){
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-archive-test-'));
 t.after(async()=>{assert.equal(path.dirname(root),parent);assert(path.basename(root).startsWith('pc-archive-test-'));await fs.rm(root,{recursive:true,force:true});});
 const tree=path.join(root,'package'),file=path.join(root,'runtime.tar.gz'),sourceCommit='c'.repeat(40);
 await fs.mkdir(path.join(tree,'src/devices'),{recursive:true});await fs.writeFile(path.join(tree,'src/devices/runtime-child.mjs'),'// inert owned release fixture\n');
 await fs.writeFile(path.join(tree,'long-'+('x'.repeat(110))+'.txt'),'legitimate PAX long path');
 const files=await inventory(tree),treeDigest=sha256(JSON.stringify(files));await fs.writeFile(path.join(tree,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit,treeDigest,files}));
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const accepted=async()=>{const bytes=await fs.readFile(file),now=Date.now(),currentTree=JSON.parse(await fs.readFile(path.join(tree,'RELEASE.json'),'utf8')),manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'fixture',sourceCommit,sequence:1,channel:'owner-development',accountId:'owned-fixture',deviceIds:['owned-device'],issuedAt:now-1000,expiresAt:now+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:'x64',format:'tar.gz',url:'https://release.example.test/runtime.tar.gz',bytes:bytes.length,sha256:sha256(bytes),treeDigest:currentTree.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]};return verifyReleaseOffer(signReleaseOffer(manifest,{keyId:'publisher',privateKey}),{keys:new Map([['publisher',publicKey]]),channel:manifest.channel,accountId:manifest.accountId,deviceId:'owned-device',platform:'win32',arch:'x64',artifactOrigins:['https://release.example.test']});};
 return {root,tree,file,accepted};
}
function rawTar(entries){
 const blocks=[];
 for(const {name,type='File',body='',linkpath='',declaredSize} of entries){const bytes=Buffer.from(body),header=new Header({path:name,type,mode:type==='Directory'?0o755:0o644,size:declaredSize??bytes.length,linkpath}),block=Buffer.alloc(512);header.encode(block);blocks.push(block,bytes,Buffer.alloc((512-bytes.length%512)%512));}
 return gzipSync(Buffer.concat([...blocks,Buffer.alloc(1024)]));
}

test('real single-root companion-layout tar.gz binds extracted files to the signed tree and scopes callback lifetime',async t=>{
 const f=await fixture(t);await createTar({file:f.file,cwd:f.root,gzip:true,portable:true},['package']);const accepted=await f.accepted();let extracted;
 const result=await withVerifiedReleaseArchive(f.file,accepted,async(tree,verified)=>{extracted=tree;assert.equal(await fs.readFile(path.join(tree,'src/devices/runtime-child.mjs'),'utf8'),'// inert owned release fixture\n');return {digest:verified.treeDigest};});
 assert.equal(result.digest,accepted.artifact.treeDigest);await assert.rejects(fs.stat(extracted),{code:'ENOENT'});
 await assert.rejects(withVerifiedReleaseArchive(f.file,accepted,async(tree)=>{extracted=tree;throw Object.assign(Error('callback'),{code:'OWNED_CALLBACK_FAILURE'});}),{code:'OWNED_CALLBACK_FAILURE'});await assert.rejects(fs.stat(extracted),{code:'ENOENT'});
});

test('the actual companion builder tar command produces a compatible regular-file archive',{skip:!['win32','darwin'].includes(process.platform)},async t=>{
 const f=await fixture(t),executable=process.platform==='win32'?path.join(process.env.SystemRoot??'C:\\Windows','System32','tar.exe'):'/usr/bin/tar';
 execFileSync(executable,companionTarArguments({file:f.file,temporary:f.root,name:'package'}),{env:{...process.env,COPYFILE_DISABLE:'1'},windowsHide:true,timeout:30000,stdio:'pipe'});
 assert.equal((await verifyReleaseArchive(f.file,await f.accepted())).archiveTreeVerified,true);
});

test('a caller-fabricated accepted value cannot allocate an archive stage or inspect an unbounded file',async t=>{
 const f=await fixture(t);await createTar({file:f.file,cwd:f.root,gzip:true,portable:true},['package']);const accepted=await f.accepted(),forged=Object.freeze({...accepted,artifact:{...accepted.artifact,bytes:2**40}}),mkdir=fs.mkdtemp;
 fs.mkdtemp=async()=>{throw Object.assign(Error('must not allocate'),{code:'UNEXPECTED_STAGE_ALLOCATION'});};
 try{await assert.rejects(verifyReleaseArchive(f.file,forged),{code:'RELEASE_VERIFICATION_REQUIRED'});}
 finally{fs.mkdtemp=mkdir;}
});

test('archive copying attempts both handle closes when the input close reports a failure',async t=>{
 const f=await fixture(t);await createTar({file:f.file,cwd:f.root,gzip:true,portable:true},['package']);const accepted=await f.accepted(),open=fs.open.bind(fs),mkdtemp=fs.mkdtemp.bind(fs);let outputCloseAttempts=0,stage,outputClose;
 fs.mkdtemp=async prefix=>{const directory=await mkdtemp(prefix);if(path.basename(prefix).startsWith('pc-release-archive-'))stage=directory;return directory;};
 fs.open=async(file,...args)=>{const handle=await open(file,...args),close=handle.close.bind(handle);if(file===f.file)handle.close=async()=>{await close();throw Object.assign(Error('owned input close fault'),{code:'OWNED_INPUT_CLOSE_FAILURE'});};else if(path.basename(file)==='archive.tar.gz'){outputClose=close;handle.close=async()=>{outputCloseAttempts++;await close();};}return handle;};
 try{
  await assert.rejects(verifyReleaseArchive(f.file,accepted),{code:'OWNED_INPUT_CLOSE_FAILURE'});assert.equal(outputCloseAttempts,1);await assert.rejects(fs.stat(stage),{code:'ENOENT'});
  const changed=await fs.readFile(f.file);changed[changed.length-1]^=1;await fs.writeFile(f.file,changed);
  await assert.rejects(verifyReleaseArchive(f.file,accepted),{code:'RELEASE_ARCHIVE_CHANGED'});assert.equal(outputCloseAttempts,2);await assert.rejects(fs.stat(stage),{code:'ENOENT'});
 }
 finally{fs.open=open;fs.mkdtemp=mkdtemp;if(outputCloseAttempts===0)await outputClose?.();}
});

for(const [name,type='File',linkpath=''] of [
 ['package/../escape'],['/absolute'],['C:/drive'],['package\\windows'],['package/a:stream'],['package/con.txt'],['package/trailing.'],['package/trailing '],['package//empty'],['package/./dot'],
 ['package/symbolic','SymbolicLink','../../escape'],['package/hard','Link','package/src/devices/runtime-child.mjs'],['package/fifo','FIFO']
])test('archive refuses unsafe entry '+JSON.stringify(name)+' type '+type,async t=>{
 const f=await fixture(t);await fs.writeFile(f.file,rawTar([{name:'package/',type:'Directory'},{name,type,linkpath,body:type==='File'?'unsafe':''}]));
 await assert.rejects(verifyReleaseArchive(f.file,await f.accepted()),error=>/^RELEASE_ARCHIVE_/.test(error.code??''));
});

for(const entries of [
 [{name:'package/a',body:'one'},{name:'package/a',body:'two'}],
 [{name:'package/A',body:'one'},{name:'package/a',body:'two'}],
 [{name:'package/Dir/a',body:'one'},{name:'package/dir/b',body:'two'}],
 [{name:'package/a',body:'file'},{name:'package/a/b',body:'child'}],
 [{name:'other/',type:'Directory'}]
])test('archive refuses duplicate, case, ancestor or multiple-root collision '+entries.map(e=>e.name).join(','),async t=>{
 const f=await fixture(t);await fs.writeFile(f.file,rawTar([{name:'package/',type:'Directory'},...entries]));await assert.rejects(verifyReleaseArchive(f.file,await f.accepted()),error=>/^RELEASE_ARCHIVE_/.test(error.code??''));
});

test('entry count, per-file size and actual decompressed byte budgets abort extraction',async t=>{
 const f=await fixture(t);await createTar({file:f.file,cwd:f.root,gzip:true,portable:true},['package']);const accepted=await f.accepted();
 for(const options of [{maxEntries:1},{maxEntryBytes:1},{maxExpandedBytes:512}])await assert.rejects(verifyReleaseArchive(f.file,accepted,options),error=>/^RELEASE_ARCHIVE_/.test(error.code??''));
});

test('truncation and compressed-byte substitution fail closed',async t=>{
 const f=await fixture(t);await fs.writeFile(f.file,rawTar([{name:'package/',type:'Directory'},{name:'package/short',body:'short',declaredSize:4096}]));await assert.rejects(verifyReleaseArchive(f.file,await f.accepted()));
 await createTar({file:f.file,cwd:f.root,gzip:true,portable:true},['package']);const accepted=await f.accepted();await fs.appendFile(f.file,'changed');await assert.rejects(verifyReleaseArchive(f.file,accepted),{code:'RELEASE_ARCHIVE_CHANGED'});
});

test('unrecognized PAX sparse/link/type metadata is rejected before entry creation',async t=>{
 const f=await fixture(t),payload=' GNU.sparse.size=4096\n';let length=payload.length+1;while(String(length).length+payload.length!==length)length=String(length).length+payload.length;
 await fs.writeFile(f.file,rawTar([{name:'package/',type:'Directory'},{name:'PaxHeader/sparse',type:'ExtendedHeader',body:String(length)+payload},{name:'package/sparse',body:''}]));
 await assert.rejects(verifyReleaseArchive(f.file,await f.accepted()),{code:'RELEASE_ARCHIVE_METADATA_INVALID'});
});

test('COMPANION platform metadata, when present, must match the artifact target',async t=>{
 const f=await fixture(t),manifestFile=path.join(f.tree,'RELEASE.json'),manifest=JSON.parse(await fs.readFile(manifestFile,'utf8'));
 await fs.writeFile(path.join(f.tree,'COMPANION.json'),JSON.stringify({schemaVersion:1,sourceCommit:manifest.sourceCommit,platform:'darwin',arch:'arm64'}));
 const files=await inventory(f.tree);await fs.writeFile(manifestFile,JSON.stringify({...manifest,files,treeDigest:sha256(JSON.stringify(files))}));
 await createTar({file:f.file,cwd:f.root,gzip:true,portable:true},['package']);await assert.rejects(verifyReleaseArchive(f.file,await f.accepted()),{code:'RELEASE_ARCHIVE_PLATFORM_MISMATCH'});
});

test('a second archive hidden after the first tar end marker cannot bypass the single-root profile',async t=>{
 const f=await fixture(t);await createTar({file:f.file,cwd:f.root,gzip:true,portable:true},['package']);
 const valid=gunzipSync(await fs.readFile(f.file)),extra=gunzipSync(rawTar([{name:'other/',type:'Directory'}]));await fs.writeFile(f.file,gzipSync(Buffer.concat([valid,extra])));
 await assert.rejects(verifyReleaseArchive(f.file,await f.accepted()),{code:'RELEASE_ARCHIVE_TRAILING_DATA'});
});
