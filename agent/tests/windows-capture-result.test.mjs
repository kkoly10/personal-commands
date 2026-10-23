import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {savedCaptureResult} from '../src/tools/saved-capture-result.mjs';
import {createFilesystemTools} from '../src/tools/filesystem.mjs';
import {tempConfig} from './helpers.mjs';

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

test('large capture continuation is consumable through the real scoped filesystem reader',async t=>{
 const c=await tempConfig({maxReadBytes:1024,maxToolOutputBytes:4096}),tools=createFilesystemTools(c);t.after(async()=>{await tools.searches.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const file=path.join(c.__root,'actual-large.png'),bytes=Buffer.alloc(3073,91);await fs.writeFile(file,bytes);
 const capture=await savedCaptureResult(file,{returnBase64:true,maxReadBytes:c.maxReadBytes,width:1920,height:1080});
 let cursor=capture.continuation.args,parts=[];
 for(let i=0;i<5;i++){const read=await tools.read(cursor);assert.equal(read.sourceSha256,capture.sha256);assert(read.bytesReturned<=c.maxReadBytes);assert(Buffer.byteLength(JSON.stringify(read))<=c.maxToolOutputBytes);parts.push(Buffer.from(read.data,'base64'));if(!read.truncated)break;cursor={...cursor,byteOffset:read.nextByteOffset};}
 assert.deepEqual(Buffer.concat(parts),bytes);await assert.rejects(tools.read({path:file,encoding:'base64'}),{code:'FILE_TOO_LARGE'});await assert.rejects(tools.read({path:file}),{code:'FILE_TOO_LARGE'});
 await fs.writeFile(file,Buffer.alloc(bytes.length,92));await assert.rejects(tools.read(capture.continuation.args),{code:'FILESYSTEM_SOURCE_CHANGED'});
 const secret=path.join(c.stateDir,'protected.png');await fs.writeFile(secret,bytes);await assert.rejects(tools.read({...capture.continuation.args,path:secret}),e=>['PATH_PROTECTED','OUTSIDE_ALLOWED_ROOTS'].includes(e.code));
});

test('explicit byte ranges keep EOF, output, cancellation and isolated stop bounds',async t=>{
 const c=await tempConfig({maxReadBytes:1024,maxToolOutputBytes:4096}),tools=createFilesystemTools(c);t.after(async()=>{await tools.searches.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const file=path.join(c.__root,'owned.bin'),bytes=Buffer.alloc(4097,23);await fs.writeFile(file,bytes);const args={path:file,encoding:'base64',byteLength:65536,expectedSha256:hash(bytes)};
 const r=await tools.read(args);assert.equal(r.bytesReturned,1024);assert.equal(r.nextByteOffset,1024);assert.equal(r.truncated,true);assert(Buffer.byteLength(JSON.stringify(r))<=4096);
 const end=await tools.read({...args,byteOffset:bytes.length});assert.equal(end.bytesReturned,0);assert.equal(end.nextByteOffset,null);assert.equal(end.truncated,false);assert.equal(end.data,'');
 await assert.rejects(tools.read(args,{outputBudget:100}),{code:'FILESYSTEM_OUTPUT_LIMIT'});
 await assert.rejects(tools.read(args,{signal:AbortSignal.abort()}),{code:'TASK_CANCELLED'});
 await fs.writeFile(c.killSwitchFile,'STOP');await assert.rejects(tools.read(args),{code:'KILL_SWITCH_ACTIVE'});
});

test('explicit byte ranges reject sources outside the finite hashing envelope',async t=>{
 const c=await tempConfig({maxReadBytes:1024}),tools=createFilesystemTools(c);t.after(async()=>{await tools.searches.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const file=path.join(c.__root,'owned-sparse.bin'),handle=await fs.open(file,'wx');try{await handle.truncate(64*1024*1024+1);}finally{await handle.close();}
 await assert.rejects(tools.read({path:file,encoding:'base64',byteLength:10}),{code:'FILE_TOO_LARGE'});
});
