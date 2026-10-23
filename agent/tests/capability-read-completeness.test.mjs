import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createFilesystemTools} from '../src/tools/filesystem.mjs';
import {tempConfig} from './helpers.mjs';
async function fixture(t,overrides={}){const c=await tempConfig(overrides);t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));return {c,tools:createFilesystemTools(c)};}
test('CAP-07 a long Unicode line is resumed at the actual delivered character',async t=>{
 const {c,tools}=await fixture(t,{maxToolOutputBytes:4096}),file=path.join(c.__root,'owned.txt'),original='🧪Québec'.repeat(3000);await fs.writeFile(file,original);
 let next={offset:0,characterOffset:0},result='',sha;
 for(let n=0;n<100;n++){const r=await tools.read({path:file,length:2,...next,...(sha?{expectedSha256:sha}:{})});sha=r.sourceSha256;result+=r.content;assert(!r.content.includes('�'));if(!r.truncated)break;assert(r.nextOffset>next.offset||r.nextCharacterOffset>next.characterOffset);next={offset:r.nextOffset,characterOffset:r.nextCharacterOffset};}
 assert.equal(result,original);assert.match(sha,/^[a-f0-9]{64}$/);
});
test('CAP-07 stale file continuation fails against an independent source hash',async t=>{
 const {c,tools}=await fixture(t),file=path.join(c.__root,'owned.txt');await fs.writeFile(file,'one\ntwo');const first=await tools.read({path:file,length:1});await fs.writeFile(file,'changed\ntwo');
 await assert.rejects(tools.read({path:file,offset:1,expectedSha256:first.sourceSha256}),{code:'FILESYSTEM_SOURCE_CHANGED'});
});
test('CAP-07 listing exposes all pages and rejects a changed snapshot',async t=>{
 const {c,tools}=await fixture(t),dir=path.join(c.__root,'owned');await fs.mkdir(dir);for(let n=0;n<7;n++)await fs.writeFile(path.join(dir,String(n)),String(n));
 const first=await tools.list({path:dir,limit:3}),second=await tools.list({path:dir,limit:3,offset:first.nextOffset,expectedSnapshot:first.snapshotSha256}),last=await tools.list({path:dir,limit:3,offset:second.nextOffset,expectedSnapshot:first.snapshotSha256});
 assert.equal(first.totalEntries,7);assert.equal(last.moreAvailable,false);assert.equal(new Set([...first.entries,...second.entries,...last.entries].map(e=>e.path)).size,7);
 await fs.writeFile(path.join(dir,'new'),'new');await assert.rejects(tools.list({path:dir,expectedSnapshot:first.snapshotSha256}),{code:'FILESYSTEM_SOURCE_CHANGED'});
});
test('CAP-12 read_multiple obeys an aggregate JSON byte budget and discloses remaining files',async t=>{
 const {c,tools}=await fixture(t,{maxToolOutputBytes:8192}),paths=[];for(let n=0;n<4;n++){const p=path.join(c.__root,String(n));await fs.writeFile(p,'x'.repeat(5000));paths.push(p);}
 const r=await tools.readMultiple({paths});assert(Buffer.byteLength(JSON.stringify(r))<=c.maxToolOutputBytes);assert.equal(r.moreFilesAvailable,true);assert(r.nextIndex<paths.length);assert(r.nextIndex>0);
});
