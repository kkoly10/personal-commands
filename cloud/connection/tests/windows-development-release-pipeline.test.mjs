import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {developmentManifest,updatedDownloadPage,verifyWindowsDevelopmentHttps} from '../scripts/windows-development-release.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const source='a'.repeat(40),oldSource='b'.repeat(40),newBytes=Buffer.from('new executable bytes'),oldBytes=Buffer.from('retained previous executable');
const build={kind:'windows-development-build-v1',sourceCommit:source,preparedTreeDigest:'c'.repeat(64),nodeVersion:'v24.22.2',sourceClean:true,installed:false,installer:{sourceCommit:source,payloadTreeDigest:'c'.repeat(64),publisherAuthenticated:false,distribution:'development',installer:'/tmp/PersonalCommands-Setup-aaaaaaaaaaaa-x64.exe',bytes:newBytes.length,sha256:hash(newBytes)}};
const stage={kind:'windows-development-stage-v1',sourceCommit:source,preparedTreeDigest:build.preparedTreeDigest,installerSha256:build.installer.sha256,qualified:true,stageOnly:true,taskAndControlsUnchanged:true,installed:false};
const previous={schemaVersion:1,channel:'development',sourceCommit:oldSource,file:'PersonalCommands-Setup-bbbbbbbbbbbb-x64.exe',bytes:oldBytes.length,sha256:hash(oldBytes)};
const manifest=developmentManifest(build,stage);
const pageTemplate=`<a href="/setup/${previous.file}">Download</a><p>${(previous.bytes/1e6).toFixed(1)} MB · Windows 10 or later, 64-bit</p><p><strong>This is an unsigned development installer.</strong> Previous note.</p><p>Source ${oldSource.slice(0,12)} · SHA-256: ${previous.sha256}</p>`;
const page=updatedDownloadPage(pageTemplate,previous,manifest);
const publication={kind:'windows-development-publication-v1',localBytesVerified:true,manifest,previous};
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
 for(const patch of [{qualified:false},{stageOnly:false},{installed:true},{taskAndControlsUnchanged:false},{sourceCommit:oldSource},{installerSha256:previous.sha256},{preparedTreeDigest:'d'.repeat(64)}])assert.throws(()=>developmentManifest(build,{...stage,...patch}),{code:'RELEASE_STAGE_EVIDENCE_INVALID'});
});
test('public page update selects only the exact new immutable artifact and retains recovery content',async()=>{
 const actual=await fs.readFile(new URL('../public/download/windows/index.html',import.meta.url),'utf8');
 const current=JSON.parse(await fs.readFile(new URL('../public/setup/windows-development-release.json',import.meta.url),'utf8'));
 const updated=updatedDownloadPage(actual,current,manifest);
 assert.match(updated,new RegExp(manifest.file));assert.match(updated,new RegExp(manifest.sha256));assert.match(updated,/stage-only check on Windows 11/);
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
