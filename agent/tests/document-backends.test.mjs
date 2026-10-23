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

test('LibreOffice private Python helpers are rejected before any dependency probe, including environment overrides',async t=>{
 const r=await fixture(t),renderer=path.join(r,'soffice');
 for(const python of [
  path.join(r,'LibreOffice.app/Contents/Frameworks/LibreOfficePython.framework/Versions/3.13/bin/python3.13'),
  path.join(r,'LibreOffice.app/Contents/Frameworks/LibreOfficePython.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/LibreOfficePython')
 ]){
  await fs.writeFile(path.join(r,'document-backends.json'),JSON.stringify({version:1,python,renderer,rendererKind:'libreoffice'}));
  assert.equal((await documentBackends(r,r,{})).configurationError,'DOCUMENT_PYTHON_HELPER_UNSUPPORTED');
  await fs.writeFile(path.join(r,'document-backends.json'),JSON.stringify({version:1,python:path.join(r,'healthy-python'),renderer,rendererKind:'libreoffice'}));
  assert.equal((await documentBackends(r,r,{PC_DOCUMENT_PYTHON:python})).configurationError,'DOCUMENT_PYTHON_HELPER_UNSUPPORTED');
 }
});

test('an innocently named symlink cannot select the same unsupported LibreOffice helper',async t=>{
 const r=await fixture(t),helper=path.join(r,'LibreOffice.app/Contents/Frameworks/LibreOfficePython.framework/Versions/3.13/bin/python3.13');
 await fs.mkdir(path.dirname(helper),{recursive:true});await fs.writeFile(helper,'never execute this helper');
 const alias=path.join(r,'document-python');
 try{await fs.symlink(helper,alias);}catch(e){if(process.platform==='win32'&&e.code==='EPERM'){t.skip('Windows symlink privilege unavailable; real alias coverage runs on Mac.');return;}throw e;}
 assert.equal((await documentBackends(r,r,{PC_DOCUMENT_PYTHON:alias})).configurationError,'DOCUMENT_PYTHON_HELPER_UNSUPPORTED');
});

test('normal Homebrew framework Python and a separate virtual environment remain valid choices',async t=>{
 const r=await fixture(t);
 for(const python of [path.join(r,'documents-py313/bin/python3'),'/opt/homebrew/Cellar/python@3.13/3.13.16/Frameworks/Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python']){
  const v=await documentBackends(r,r,{PC_DOCUMENT_PYTHON:python});
  assert.equal(v.configurationError,undefined);assert.equal(v.python,python);
 }
});
