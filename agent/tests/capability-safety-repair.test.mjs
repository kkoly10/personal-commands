import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createFilesystemTools} from '../src/tools/filesystem.mjs';
import {ProcessManager} from '../src/process-manager.mjs';
import {DownloadManager} from '../src/download-manager.mjs';
import {tempConfig} from './helpers.mjs';
import {movePath} from '../src/filesystem-move.mjs';

async function fixture(t,overrides={}){const c=await tempConfig({mode:'full',...overrides});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));return c;}

test('CAP-05 same-path overwrite is a verified no-op and preserves bytes',async t=>{
 const c=await fixture(t),p=path.join(c.__root,'owned.txt');await fs.writeFile(p,'source must survive');
 const result=await createFilesystemTools(c).move({source:p,destination:p,overwrite:true});
 assert.equal(await fs.readFile(p,'utf8'),'source must survive');assert.equal(result.unchanged,true);assert.equal(result.verified,true);
});
test('CAP-05 replacing an ancestor never deletes the source',async t=>{
 const c=await fixture(t),parent=path.join(c.__root,'owned'),source=path.join(parent,'source');await fs.mkdir(source,{recursive:true});await fs.writeFile(path.join(source,'keep'),'retained');
 await assert.rejects(createFilesystemTools(c).move({source,destination:parent,overwrite:true}),{code:'FILESYSTEM_PATH_OVERLAP'});
 assert.equal(await fs.readFile(path.join(source,'keep'),'utf8'),'retained');
});

function wired(c){const p=new ProcessManager(c),child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();const s={sessionId:'owned',lines:[],baseLine:0,nextLine:0,status:'running',startedAt:new Date().toISOString(),pid:null};p.sessions.set(s.sessionId,s);p._wire(child,s);return {p,child,s};}
test('CAP-06 completed long lines retain the irreversible truncation warning',async t=>{
 const c=await fixture(t),{p,child}=wired(c);child.stdout.write('a'.repeat(20000)+'\n');
 const r=p.read('owned',{offset:0});assert.equal(r.lines[0].lineTruncated,true);assert.equal(r.truncated,true);assert.equal(r.outputComplete,false);
});
test('CAP-06 existing truncation flags survive managed readback',async t=>{
 const c=await fixture(t),{p,s}=wired(c);s.lines=[{n:0,kind:'stdout',text:'already clipped',lineTruncated:true}];s.nextLine=1;
 assert.equal(p.read('owned',{offset:0}).lines[0].lineTruncated,true);
});
test('CAP-06 split UTF-8 stream chunks decode without replacement or corruption',async t=>{
 const c=await fixture(t),{p,child}=wired(c),bytes=Buffer.from('Cotonou 🧪 Québec\n');
 for(const byte of bytes)child.stdout.write(Buffer.from([byte]));
 assert.equal(p.read('owned',{offset:0}).lines[0].text,'Cotonou 🧪 Québec');
});
test('CAP-10 corrupt persisted download history is distinct from an unknown ID',async t=>{
 const c=await fixture(t),id='12345678-1234-4234-8234-123456789abc';await fs.mkdir(path.join(c.stateDir,'downloads'));await fs.writeFile(path.join(c.stateDir,'downloads',id+'.json'),'{broken');
 await assert.rejects(new DownloadManager(c).status({id}),{code:'DOWNLOAD_STATE_CORRUPT'});
});

test('CAP-05 failed cross-device publication restores the original destination',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'destination');await fs.writeFile(source,'new');await fs.writeFile(destination,'old');
 const tool=createFilesystemTools(c,{moveOptions:{link:async()=>{throw Object.assign(Error('injected cross-device failure'),{code:'EXDEV'});}}});
 await assert.rejects(tool.move({source,destination,overwrite:true}),{code:'EXDEV'});
 assert.equal(await fs.readFile(source,'utf8'),'new');assert.equal(await fs.readFile(destination,'utf8'),'old');assert.deepEqual(await fs.readdir(path.join(c.stateDir,'file-moves')),[]);
});
test('CAP-05 a concurrently created destination is never overwritten by file publication',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'destination');await fs.writeFile(source,'new');
 const tool=createFilesystemTools(c,{moveOptions:{link:async(a,b)=>{await fs.writeFile(b,'concurrent');return fs.link(a,b);}}});
 await assert.rejects(tool.move({source,destination}),{code:'EEXIST'});
 assert.equal(await fs.readFile(source,'utf8'),'new');assert.equal(await fs.readFile(destination,'utf8'),'concurrent');
});
test('CAP-05 post-publication ACK loss reconciles actual target without moving twice',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'destination');await fs.writeFile(source,'new');await fs.writeFile(destination,'old');
 const args={source,destination,overwrite:true},fault=async phase=>{if(phase==='published')throw Error('lost ACK');};
 await assert.rejects(createFilesystemTools(c,{moveOptions:{fault}}).move(args),{code:'FILESYSTEM_MOVE_OUTCOME_UNCERTAIN'});
 const result=await createFilesystemTools(c).move(args);assert.equal(result.reconciled,true);assert.equal(result.verified,true);assert.equal(await fs.readFile(destination,'utf8'),'new');assert.equal(await fs.stat(source).catch(()=>null),null);
 assert.deepEqual(await fs.readdir(path.join(c.stateDir,'file-moves')),[]);
});
test('CAP-05 crash after exclusive link resumes without duplicating the effect',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'destination');await fs.writeFile(source,'retained');
 await assert.rejects(createFilesystemTools(c,{moveOptions:{fault:async phase=>{if(phase==='linked')throw Error('lost ACK');}}}).move({source,destination}),{code:'FILESYSTEM_MOVE_OUTCOME_UNCERTAIN'});
 const result=await createFilesystemTools(c).move({source,destination});assert.equal(result.reconciled,true);assert.equal(await fs.readFile(destination,'utf8'),'retained');assert.equal(await fs.stat(source).catch(()=>null),null);
});
test('CAP-05 directory move rollback preserves both complete trees',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'destination');await fs.mkdir(source);await fs.mkdir(destination);await fs.writeFile(path.join(source,'new'),'new');await fs.writeFile(path.join(destination,'old'),'old');
 const tool=createFilesystemTools(c,{moveOptions:{rename:async(a,b)=>{if(a===source)throw Object.assign(Error('injected rename denial'),{code:'EACCES'});return fs.rename(a,b);}}});
 await assert.rejects(tool.move({source,destination,overwrite:true}),{code:'EACCES'});
 assert.equal(await fs.readFile(path.join(source,'new'),'utf8'),'new');assert.equal(await fs.readFile(path.join(destination,'old'),'utf8'),'old');
});
test('CAP-06 a bounded process page exposes continuation and ring-buffer loss',async t=>{
 const c=await fixture(t,{processSessionMaxLines:2}),{p,child}=wired(c);child.stdout.write('one\ntwo\nthree\n');
 const r=p.read('owned',{offset:0,limit:1});assert.equal(r.droppedBeforeOffset,true);assert.equal(r.moreAvailable,true);assert.equal(r.nextOffset,2);assert.equal(r.outputComplete,false);
});
test('CAP-10 oversize is a transfer failure, not an owner cancellation',async t=>{
 const c=await fixture(t,{quarantineDownloads:false,maxDownloadBytes:1024}),manager=new DownloadManager(c,{fetchImpl:async()=>new Response(new Uint8Array(2048))}),destination=path.join(c.__root,'download');
 const started=await manager.start({url:'https://example.invalid/owned',destination,maxBytes:1024});let status;
 for(let n=0;n<100;n++){status=await manager.status({id:started.id});if(status.status!=='running')break;await new Promise(r=>setTimeout(r,5));}
 assert.equal(status.status,'failed');assert.equal(status.error.code,'DOWNLOAD_TOO_LARGE');assert.equal(await fs.stat(destination).catch(()=>null),null);
 assert.equal((await fs.readdir(manager.downloadStateDir)).filter(n=>n.includes('.tmp-')).length,0);
});
test('CAP-05 staged directory overwrite preserves unrelated destination entries',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'destination');await fs.mkdir(source);await fs.mkdir(destination);await fs.writeFile(path.join(source,'replace'),'new');await fs.writeFile(path.join(destination,'replace'),'old');await fs.writeFile(path.join(destination,'unrelated'),'retained');
 const r=await createFilesystemTools(c).copy({source,destination,overwrite:true});assert.equal(r.verified,true);assert.equal(await fs.readFile(path.join(destination,'replace'),'utf8'),'new');assert.equal(await fs.readFile(path.join(destination,'unrelated'),'utf8'),'retained');assert.equal(await fs.readFile(path.join(source,'replace'),'utf8'),'new');
});
test('CAP-05 partial staged-copy failure never changes the original destination',async t=>{
 const c=await fixture(t),source=path.join(c.__root,'source'),destination=path.join(c.__root,'destination');await fs.writeFile(source,'new');await fs.writeFile(destination,'old');
 const tools=createFilesystemTools(c,{copyImpl:async(_source,stage)=>{await fs.writeFile(stage,'partial');throw Object.assign(Error('owned fault'),{code:'EIO'});}});await assert.rejects(tools.copy({source,destination,overwrite:true}),{code:'EIO'});assert.equal(await fs.readFile(destination,'utf8'),'old');assert.equal(await fs.readFile(source,'utf8'),'new');assert.equal((await fs.readdir(c.__root)).some(n=>n.startsWith('.pc-copy-')),false);
});
