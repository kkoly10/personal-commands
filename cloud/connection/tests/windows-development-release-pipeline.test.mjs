import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {developmentManifest,prepareStaticPublication,updatedDownloadPage,verifiedTaskSnapshot,verifyWindowsDevelopmentHttps} from '../scripts/windows-development-release.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const source='a'.repeat(40),oldSource='b'.repeat(40),newBytes=Buffer.from('new executable bytes'),oldBytes=Buffer.from('retained previous executable');
const protectedBaselineSha256='f'.repeat(64);
const build={kind:'windows-development-build-v1',sourceCommit:source,preparedTreeDigest:'c'.repeat(64),nodeVersion:'v24.22.2',sourceClean:true,installed:false,protectedReuse:{kind:'windows-protected-byte-reuse-v1',checkedComponents:11,preparedComponents:11,baselineSha256:protectedBaselineSha256,processHost:{installedBytesReused:true}},installer:{sourceCommit:source,payloadTreeDigest:'c'.repeat(64),publisherAuthenticated:false,distribution:'development',installer:'/tmp/PersonalCommands-Setup-aaaaaaaaaaaa-x64.exe',bytes:newBytes.length,sha256:hash(newBytes)}};
const stage={kind:'windows-development-stage-v1',sourceCommit:source,preparedTreeDigest:build.preparedTreeDigest,installerSha256:build.installer.sha256,qualified:true,stageOnly:true,taskAndControlsUnchanged:true,protectedComponentsMatched:11,protectedBaselineSha256,installed:false};
const previous={schemaVersion:1,channel:'development',sourceCommit:oldSource,file:'PersonalCommands-Setup-bbbbbbbbbbbb-x64.exe',bytes:oldBytes.length,sha256:hash(oldBytes),architecture:'x64',publisherAuthenticated:false,windows10Qualified:false};
const manifest=developmentManifest(build,stage);
const pageTemplate=`<a href="/setup/${previous.file}">Download</a><p>${(previous.bytes/1e6).toFixed(1)} MB · Windows 10 or later, 64-bit</p><p><strong>This is an unsigned development installer.</strong> Previous note.</p><p>Source ${oldSource.slice(0,12)} · SHA-256: ${previous.sha256}</p>`;
const page=updatedDownloadPage(pageTemplate,previous,manifest);
const publication={kind:'windows-development-publication-v1',localBytesVerified:true,manifest,previous};
test('protected baseline SHA-256 option reaches build validation',()=>{
 const script=new URL('../scripts/windows-development-release.mjs',import.meta.url);
 const child=spawnSync(process.execPath,[fileURLToPath(script),'build','--protected-baseline-sha256','a'.repeat(64)],{encoding:'utf8',timeout:10000});
 assert.equal(child.status,1);assert.doesNotMatch(child.stderr,/"code":"RELEASE_USAGE"/);
});
function response(body,{attachment=false}={}){return new Response(body,{status:200,headers:attachment?{'content-disposition':'attachment; filename="installer.exe"'}:{}});}
function fetchFixture({liveManifest=manifest,livePage=page,liveExe=newBytes,rollback=oldBytes}={}){
 return async url=>{
  if(url.endsWith('/windows-development-release.json'))return response(JSON.stringify(liveManifest));
  if(url.endsWith('/download/windows/'))return response(livePage);
  if(url.endsWith('/'+manifest.file))return response(liveExe,{attachment:true});
  if(url.endsWith('/'+previous.file))return response(rollback);
  throw Error('unexpected URL '+url);
 };
}

test('publication requires the exact stage-only payload, installer hash and unchanged owner controls',()=>{
 assert.equal(manifest.sourceCommit,source);assert.equal(manifest.sha256,hash(newBytes));assert.equal(manifest.publisherAuthenticated,false);assert.equal(manifest.windows10Qualified,false);assert.equal(manifest.graphicalInstallationQualified,false);
 for(const patch of [{qualified:false},{stageOnly:false},{installed:true},{taskAndControlsUnchanged:false},{protectedComponentsMatched:10},{protectedBaselineSha256:'0'.repeat(64)},{sourceCommit:oldSource},{installerSha256:previous.sha256},{preparedTreeDigest:'d'.repeat(64)}])assert.throws(()=>developmentManifest(build,{...stage,...patch}),{code:'RELEASE_STAGE_EVIDENCE_INVALID'});
 assert.throws(()=>developmentManifest({...build,protectedReuse:{...build.protectedReuse,processHost:{installedBytesReused:false}}},stage),{code:'RELEASE_STAGE_EVIDENCE_INVALID'});
});
test('a failed or malformed scheduled-task query cannot qualify an unchanged task',()=>{
 const task=verifiedTaskSnapshot({status:0,stdout:'<?xml version="1.0"?><Task xmlns="urn:example" />'});
 assert.equal(task.xmlSha256,hash(Buffer.from('<?xml version="1.0"?><Task xmlns="urn:example" />')));
 for(const result of [{status:1,stdout:'ERROR: Access denied'},{status:1,stdout:'ERROR: task not found'},{status:0,stdout:'unrelated text'},{status:null,error:Error('launch failed'),stdout:''}])assert.throws(()=>verifiedTaskSnapshot(result),{code:'RELEASE_TASK_SNAPSHOT_FAILED'});
});
test('public page update selects only the exact new immutable artifact and retains recovery content',async()=>{
 const actual=await fs.readFile(new URL('../public/download/windows/index.html',import.meta.url),'utf8');
 const current=JSON.parse(await fs.readFile(new URL('../public/setup/windows-development-release.json',import.meta.url),'utf8'));
 const updated=updatedDownloadPage(actual,current,manifest);
 assert.match(updated,new RegExp(manifest.file));assert.match(updated,new RegExp(manifest.sha256));assert.match(updated,/stage-only check on Windows 10/);assert.match(updated,/does not qualify a graphical installation, a completed Windows 10 installation/);
 assert.match(updated,/Restore previous connection/);assert.doesNotMatch(updated,new RegExp(`href="/setup/${current.file}"`));
 assert.throws(()=>updatedDownloadPage(updated,current,manifest),{code:'RELEASE_PAGE_TEMPLATE_DRIFT'});
});
test('HTTPS verification reads the full new and rollback executables',async()=>{
 const verified=await verifyWindowsDevelopmentHttps({publicationReceipt:publication,baseUrl:'https://release.example/',fetcher:fetchFixture()});
 assert.equal(verified.sha256,manifest.sha256);assert.equal(verified.previousBytesVerified,true);
 await assert.rejects(verifyWindowsDevelopmentHttps({publicationReceipt:publication,baseUrl:'https://release.example/',fetcher:fetchFixture({liveExe:Buffer.from('corrupted')})}),{code:'RELEASE_HTTPS_INSTALLER_MISMATCH'});
 await assert.rejects(verifyWindowsDevelopmentHttps({publicationReceipt:publication,baseUrl:'https://release.example/',fetcher:fetchFixture({rollback:Buffer.from('corrupted')})}),{code:'RELEASE_HTTPS_ROLLBACK_MISSING'});
 await assert.rejects(verifyWindowsDevelopmentHttps({publicationReceipt:publication,baseUrl:'https://release.example/',fetcher:fetchFixture({liveManifest:{...manifest,sourceCommit:oldSource}})}),{code:'RELEASE_HTTPS_MANIFEST_MISMATCH'});
 await assert.rejects(verifyWindowsDevelopmentHttps({publicationReceipt:publication,baseUrl:'http://release.example/',fetcher:fetchFixture()}),{code:'RELEASE_PUBLIC_ORIGIN_INVALID'});
});
async function publicationFixture(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-release-transaction-')),publicDir=path.join(root,'public'),receiptDir=path.join(root,'receipts'),setup=path.join(publicDir,'setup'),download=path.join(publicDir,'download/windows'),candidate=path.join(root,'candidate.exe');
 await fs.mkdir(setup,{recursive:true});await fs.mkdir(download,{recursive:true});await fs.mkdir(receiptDir);
 await fs.writeFile(candidate,newBytes);await fs.writeFile(path.join(setup,previous.file),oldBytes);
 await fs.writeFile(path.join(setup,'windows-development-release.json'),JSON.stringify(previous,null,2)+'\n');await fs.writeFile(path.join(download,'index.html'),pageTemplate);
 return {root,publicDir,receiptDir,candidate,current:path.join(setup,'windows-development-release.json'),page:path.join(download,'index.html'),newFile:path.join(setup,manifest.file),versioned:path.join(setup,`windows-development-release-${source.slice(0,12)}.json`)};
}
test('copy, versioned manifest and pointer failures roll back and a retry selects the exact bytes',async()=>{
 for(const stop of ['copy','artifact','versioned','manifest']){
  const fixture=await publicationFixture();
  try{
   await assert.rejects(prepareStaticPublication({...fixture,manifest,onStep(step){if(step===stop)throw Error('interrupted '+step);}}),/interrupted/);
   assert.equal(await fs.readFile(fixture.current,'utf8'),JSON.stringify(previous,null,2)+'\n');
   assert.equal(await fs.readFile(fixture.page,'utf8'),pageTemplate);
   assert.equal((await fs.readFile(path.join(fixture.publicDir,'setup',previous.file))).toString(),oldBytes.toString());
   await assert.rejects(fs.stat(fixture.newFile),{code:'ENOENT'});await assert.rejects(fs.stat(fixture.versioned),{code:'ENOENT'});
   const done=await prepareStaticPublication({...fixture,manifest});
   assert.equal(done.manifest.sha256,manifest.sha256);assert.equal(hash(await fs.readFile(fixture.newFile)),manifest.sha256);
   assert.equal(await fs.readFile(fixture.page,'utf8'),page);
   assert.deepEqual(await prepareStaticPublication({...fixture,manifest}),done);
  }finally{await fs.rm(fixture.root,{recursive:true,force:true});}
 }
});
test('publication preflight refuses a contradictory immutable artifact without moving either pointer',async()=>{
 const fixture=await publicationFixture();
 try{
  await fs.writeFile(fixture.newFile,'unrelated');
  await assert.rejects(prepareStaticPublication({...fixture,manifest}),{code:'RELEASE_PUBLIC_ARTIFACT_EXISTS'});
  assert.equal(await fs.readFile(fixture.current,'utf8'),JSON.stringify(previous,null,2)+'\n');assert.equal(await fs.readFile(fixture.page,'utf8'),pageTemplate);
 }finally{await fs.rm(fixture.root,{recursive:true,force:true});}
});
test('a terminated publisher reconciles a half-switched manifest or a fully switched page on retry',async()=>{
 for(const stop of ['manifest','page']){
  const fixture=await publicationFixture();
  try{
   const script=`import {prepareStaticPublication} from ${JSON.stringify(new URL('../scripts/windows-development-release.mjs',import.meta.url).href)};const input=JSON.parse(process.argv[1]);await prepareStaticPublication({...input,onStep(step){if(step===${JSON.stringify(stop)})process.exit(72);}});`;
   const child=spawnSync(process.execPath,['--input-type=module','--eval',script,JSON.stringify({...fixture,manifest})],{encoding:'utf8',timeout:10000});
   assert.equal(child.status,72,child.stderr);
   const recovered=await prepareStaticPublication({...fixture,manifest});
   assert.equal(recovered.manifest.sha256,manifest.sha256);
   assert.equal(hash(await fs.readFile(fixture.newFile)),manifest.sha256);
   assert.equal(await fs.readFile(fixture.current,'utf8'),JSON.stringify(manifest,null,2)+'\n');
   assert.equal(await fs.readFile(fixture.page,'utf8'),page);
   assert.equal(hash(await fs.readFile(path.join(fixture.publicDir,'setup',previous.file))),previous.sha256);
  }finally{await fs.rm(fixture.root,{recursive:true,force:true});}
 }
});
test('a recycled PID with a different creation identity cannot strand an interrupted publication',async()=>{
 const fixture=await publicationFixture(),journalFile=path.join(fixture.receiptDir,'windows-publication-journal.json');
 try{
  await assert.rejects(prepareStaticPublication({...fixture,manifest,processIdentity:async()=> 'current-start',onStep(step){if(step==='manifest')throw Error('interrupted');}}),/interrupted/);
  const journal=JSON.parse(await fs.readFile(journalFile,'utf8')),reusedPid=process.pid+100000;
  journal.ownerPid=reusedPid;journal.ownerIdentity='old-start';await fs.writeFile(journalFile,JSON.stringify(journal,null,2)+'\n');
  await assert.rejects(prepareStaticPublication({...fixture,manifest,processIdentity:async pid=>pid===reusedPid?'old-start':'current-start'}),{code:'RELEASE_PUBLICATION_IN_PROGRESS'});
  assert.equal(await fs.readFile(fixture.current,'utf8'),JSON.stringify(previous,null,2)+'\n');
  const recovered=await prepareStaticPublication({...fixture,manifest,processIdentity:async pid=>pid===reusedPid?'new-start':'current-start'});
  assert.equal(recovered.manifest.sha256,manifest.sha256);assert.equal(hash(await fs.readFile(fixture.newFile)),manifest.sha256);
 }finally{await fs.rm(fixture.root,{recursive:true,force:true});}
});
