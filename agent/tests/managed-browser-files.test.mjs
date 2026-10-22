import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {readBrowserArtifact} from '../src/browser/artifacts.mjs';

test('browser upload and download preserve actual bytes, path scope and owner binding',{timeout:60000},async t=>{
  const stateDir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-files-'))),upload=path.join(stateDir,'owned-upload.txt'),expected=Buffer.from('Verified download — café 日本語\n');await fs.writeFile(upload,'owned upload bytes');
  const server=http.createServer((req,res)=>{if(req.url==='/download'){res.writeHead(200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="fixture.txt"'});res.end(expected);return;}res.setHeader('content-type','text/html');res.end('<title>Owned transfer fixture</title><input type="file" aria-label="Fixture upload"><a href="/download" download>Download fixture</a>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const sourceConfig={allowedRoots:[stateDir],protectedRoots:[],accessScope:'custom'},manager=new BrowserSessions({stateDir,headless:true,sourceConfig}),owner={ownerClientId:'files-owner',actorKind:'ai'};
  t.after(async()=>{await manager.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(stateDir,{recursive:true,force:true});});
  const opened=await manager.open({profileId:'transfers',operationId:'open-files',url:'http://127.0.0.1:'+server.address().port},owner),binding={sessionId:opened.sessionId};
  let observation=await manager.observe(binding,owner),file=observation.nodes.find(n=>n.name==='Fixture upload');assert(file);
  await manager.act({...binding,operationId:'upload-owned',observationId:observation.observationId,action:{kind:'upload',ref:file.ref,paths:[upload]}},owner);
  const s=manager.sessions.get(opened.sessionId);assert.equal(await manager.evaluate(s,'document.querySelector("input").files[0].name'),'owned-upload.txt');
  observation=await manager.observe(binding,owner);file=observation.nodes.find(n=>n.name==='Fixture upload');
  await assert.rejects(manager.act({...binding,operationId:'upload-refused',observationId:observation.observationId,action:{kind:'upload',ref:file.ref,paths:[path.join(stateDir,'..','outside.txt')]}},owner));
  observation=await manager.observe(binding,owner);const link=observation.nodes.find(n=>n.name==='Download fixture');
  const result=await manager.act({...binding,operationId:'download-owned',observationId:observation.observationId,action:{kind:'download',ref:link.ref}},owner);assert.equal(result.artifacts.length,1);
  let artifact;for(let i=0;i<50;i++){artifact=(await manager.status(binding,owner)).artifacts[0];if(artifact?.state==='completed')break;await delay(50);}assert.equal(artifact.state,'completed');
  const first=await manager.artifactRead({...binding,artifactId:artifact.artifactId,limit:9},owner),second=await manager.artifactRead({...binding,artifactId:artifact.artifactId,offset:first.nextOffset,expectedSha256:first.sha256},owner);
  assert.equal(first.sha256,createHash('sha256').update(expected).digest('hex'));assert.deepEqual(Buffer.concat([Buffer.from(first.data,'base64'),Buffer.from(second.data,'base64')]),expected);
  await assert.rejects(manager.artifactRead({...binding,artifactId:artifact.artifactId},{ownerClientId:'other',actorKind:'ai'}),{code:'BROWSER_OWNER_MISMATCH'});
});

test('large artifact chunks have an independent full-file hash and detect modification between chunks',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-large-artifact-')),file=path.join(root,'owned.bin'),size=40*1024*1024;
  try{
    const handle=await fs.open(file,'wx');await handle.truncate(size);await handle.close();
    const digest=createHash('sha256'),zeros=Buffer.alloc(1024*1024);for(let i=0;i<40;i++)digest.update(zeros);const expected=digest.digest('hex'),cache={};
    const first=await readBrowserArtifact({file,maxBytes:64*1024*1024,limit:65536,cache});assert.equal(first.sha256,expected);assert.equal(first.totalBytes,size);assert.deepEqual(Buffer.from(first.data,'base64'),Buffer.alloc(65536));
    const last=await readBrowserArtifact({file,maxBytes:64*1024*1024,offset:size-9,limit:9,expectedSha256:expected,cache});assert.equal(last.complete,true);assert.equal(Buffer.from(last.data,'base64').length,9);
    const changed=await fs.open(file,'r+');await changed.write(Buffer.from('changed'),0,7,0);await changed.close();
    await assert.rejects(readBrowserArtifact({file,maxBytes:64*1024*1024,offset:65536,expectedSha256:expected,cache}),{code:'BROWSER_ARTIFACT_CHANGED'});
    await assert.rejects(readBrowserArtifact({file,maxBytes:1024}),{code:'BROWSER_ARTIFACT_TOO_LARGE'});
    let checks=0;await assert.rejects(readBrowserArtifact({file,maxBytes:64*1024*1024,fence:async()=>{if(++checks>2)throw Object.assign(Error(),{code:'STOP_FIXTURE'});}}),{code:'STOP_FIXTURE'});
  }finally{const resolved=path.resolve(root);if(path.dirname(resolved)!==path.resolve(os.tmpdir()))throw Error('Owned fixture cleanup changed');await fs.rm(resolved,{recursive:true,force:true});}
});
