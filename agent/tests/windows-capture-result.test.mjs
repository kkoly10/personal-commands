import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {savedCaptureResult} from '../src/tools/saved-capture-result.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
async function owned(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-capture-result-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
test('large saved capture stays successful and supplies a source-bound chunk continuation',async t=>{
 const root=await owned(t),file=path.join(root,'large.png'),bytes=Buffer.alloc(3073,91);await fs.writeFile(file,bytes);await fs.writeFile(path.join(root,'unrelated.txt'),'preserve');
 const before=await fs.stat(file),r=await savedCaptureResult(file,{returnBase64:true,maxReadBytes:1024,width:1920,height:1080});
 assert.equal(r.path,file);assert.equal(r.bytes,bytes.length);assert.equal(r.sha256,hash(bytes));assert.equal(r.inlineAvailable,false);assert.equal(r.inlineReason,'CAPTURE_EXCEEDS_INLINE_LIMIT');assert.equal(r.data,undefined);assert.equal(r.width,1920);assert.equal(r.coordinateSpace,'physical_screen_pixels');
 assert.deepEqual(r.continuation,{tool:'filesystem.read',args:{path:file,encoding:'base64',byteOffset:0,byteLength:1024,expectedSha256:hash(bytes)}});
 assert.equal((await fs.stat(file)).mtimeMs,before.mtimeMs);assert.deepEqual(await fs.readFile(file),bytes);assert.equal(await fs.readFile(path.join(root,'unrelated.txt'),'utf8'),'preserve');assert.deepEqual((await fs.readdir(root)).sort(),['large.png','unrelated.txt']);
});
for(const size of [3,1024])test('capture at or below the actual byte limit returns exact original bytes: '+size,async t=>{
 const root=await owned(t),file=path.join(root,'small.png'),bytes=Buffer.alloc(size,29);await fs.writeFile(file,bytes);
 const r=await savedCaptureResult(file,{returnBase64:true,maxReadBytes:1024,width:10,height:20});assert.equal(r.inlineAvailable,true);assert.equal(r.preview,false);assert.equal(r.mimeType,'image/png');assert.deepEqual(Buffer.from(r.data,'base64'),bytes);assert.equal(r.sha256,hash(bytes));assert.equal(r.continuation,undefined);
});
test('path-only capture returns digest without pretending inline data was requested',async t=>{
 const root=await owned(t),file=path.join(root,'capture.png');await fs.writeFile(file,'owned');const r=await savedCaptureResult(file,{maxReadBytes:1,width:30,height:40});assert.equal(r.inlineRequested,false);assert.equal(r.inlineAvailable,false);assert.equal(r.inlineReason,'NOT_REQUESTED');assert.equal(r.data,undefined);assert.equal(r.sha256,hash(Buffer.from('owned')));
});
test('empty, nonregular, missing capture and invalid limits never claim success',async t=>{
 const root=await owned(t),empty=path.join(root,'empty.png');await fs.writeFile(empty,'');await assert.rejects(savedCaptureResult(empty,{maxReadBytes:1024}),{code:'CAPTURE_OUTPUT_INVALID'});await assert.rejects(savedCaptureResult(root,{maxReadBytes:1024}),{code:'CAPTURE_OUTPUT_INVALID'});await assert.rejects(savedCaptureResult(path.join(root,'absent.png'),{maxReadBytes:1024}),{code:'ENOENT'});
 const file=path.join(root,'valid.png');await fs.writeFile(file,'value');for(const limit of [0,-1,NaN,Infinity,1.2])await assert.rejects(savedCaptureResult(file,{maxReadBytes:limit}),{code:'CAPTURE_INLINE_LIMIT_INVALID'});
});
test('symlink capture is not followed', {skip:process.platform==='win32'?'Windows symlink privilege is not required by this test.':false},async t=>{
 const root=await owned(t),source=path.join(root,'original.png'),link=path.join(root,'link.png');await fs.writeFile(source,'owned');await fs.symlink(source,link);await assert.rejects(savedCaptureResult(link,{maxReadBytes:1024}),{code:'CAPTURE_OUTPUT_INVALID'});assert.equal(await fs.readFile(source,'utf8'),'owned');
});
