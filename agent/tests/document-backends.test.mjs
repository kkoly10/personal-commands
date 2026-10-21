import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {documentBackends} from '../src/documents/backends.mjs';
async function fixture(t){const r=await fs.mkdtemp(path.join(os.tmpdir(),'pc-doc-backend-'));t.after(()=>fs.rm(r,{recursive:true,force:true}));return r;}
test('absent backend selection preserves optional document dependencies',async t=>{
 const r=await fixture(t),v=await documentBackends(r,r,{});assert.equal(v.python,'python3');assert.equal(v.rendererKind,'libreoffice');
});
test('local backend paths survive versioned releases without changing control state',async t=>{
 const r=await fixture(t),value={version:1,python:path.join(r,'python'),renderer:path.join(r,'renderer'),rendererKind:'libreoffice'};
 await fs.writeFile(path.join(r,'document-backends.json'),JSON.stringify(value));
 const v=await documentBackends(r,r,{});assert.equal(v.python,value.python);assert.equal(v.soffice,value.renderer);
 assert.deepEqual((await fs.readdir(r)),['document-backends.json']);
 assert.equal((await documentBackends(r,r,{PC_DOCUMENT_PYTHON:path.join(r,'explicit-python')})).python,path.join(r,'explicit-python'));
});
test('malformed, unknown, relative and injected backend selections fail locally without blocking core health',async t=>{
 const r=await fixture(t),file=path.join(r,'document-backends.json'),v={version:1,python:path.join(r,'python'),renderer:path.join(r,'renderer'),rendererKind:'microsoft'};
 for(const raw of ['{bad',JSON.stringify({...v,python:'python'}),JSON.stringify({...v,rendererKind:'shell'}),JSON.stringify({...v,args:['arbitrary']})]){
  await fs.writeFile(file,raw);assert.equal((await documentBackends(r,r,{})).configurationError,'DOCUMENT_BACKEND_CONFIG_INVALID');
 }
});
test('backend selection rejects aliases rather than silently following mutable metadata',async t=>{
 const r=await fixture(t),target=path.join(r,'actual.json');await fs.writeFile(target,'{}');
 if(process.platform==='win32'){t.skip('File symlink creation requires a separate Windows privilege; malformed record controls still run.');return;}
 await fs.symlink(target,path.join(r,'document-backends.json'));assert.equal((await documentBackends(r,r,{})).configurationError,'DOCUMENT_BACKEND_CONFIG_INVALID');
});
