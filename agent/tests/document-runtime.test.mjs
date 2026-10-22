import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {documentEnvironment,documentEnvironmentOverrides,assertDocumentPython,isolatedPythonArguments} from '../src/documents/isolated-runtime.mjs';
import {prepareManagedProcessEnvironment} from '../src/process-resource-policy.mjs';

async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-document-runtime-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}
const poison={PYTHONPATH:'foreign-uno',PYTHONHOME:'missing-python-home',PYTHONUSERBASE:'foreign-user',PYTHONSTARTUP:'foreign-startup',DYLD_LIBRARY_PATH:'foreign-libraries',DYLD_INSERT_LIBRARIES:'foreign-library',UNO_PATH:'foreign-uno',URE_BOOTSTRAP:'foreign-runtime',LD_LIBRARY_PATH:'foreign-library',LD_PRELOAD:'foreign-library'};

test('document environment removes foreign runtimes without changing the caller or ordinary settings',()=>{
 const parent={...process.env,...poison,PC_FIXTURE_KEEP:'kept'},clean=documentEnvironment(parent);
 for(const key of Object.keys(poison)){assert.equal(clean[key],undefined);assert.equal(parent[key],poison[key]);}
 assert.equal(clean.PC_FIXTURE_KEEP,'kept');assert.equal(clean.PATH,parent.PATH);
});

test('ProcessManager merge cannot reintroduce stripped document environment variables',()=>{
 const parent={...process.env,...poison,PC_FIXTURE_KEEP:'kept'};
 const {env}=prepareManagedProcessEnvironment(process.execPath,[],documentEnvironmentOverrides(parent),parent);
 const child=spawnSync(process.execPath,['-e','process.stdout.write(JSON.stringify(Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PYTHON|DYLD_|UNO_|URE_|LD_LIBRARY_PATH|LD_PRELOAD|PC_FIXTURE_KEEP)/i.test(k)))))'],{env,encoding:'utf8'});
 assert.equal(child.status,0,child.stderr);assert.deepEqual(JSON.parse(child.stdout),{PC_FIXTURE_KEEP:'kept'});
});

test('isolated invocation preserves direct-code arguments and rejects ambiguous script paths',()=>{
 assert.deepEqual(isolatedPythonArguments(['-c','print(1)','à']),['-I','-B','-c','print(1)','à']);
 for(const args of [[],['codec.py'],['-m','uno']])assert.throws(()=>isolatedPythonArguments(args),{code:'DOCUMENT_PYTHON_INVOCATION_INVALID'});
});

test('configuration refuses a private helper before dependency execution or file creation',async t=>{
 const dir=await fixture(t),state=path.join(dir,'state'),helper=path.join(dir,'LibreOffice.app/Contents/MacOS/LibreOfficePython');
 const script=fileURLToPath(new URL('../scripts/configure-document-backends.mjs',import.meta.url));
 const r=spawnSync(process.execPath,[script,state,helper,path.join(dir,'soffice')],{encoding:'utf8',env:documentEnvironment()});
 assert.equal(r.status,1);assert.equal(JSON.parse(r.stderr).code,'DOCUMENT_PYTHON_HELPER_UNSUPPORTED');
 await assert.rejects(fs.stat(state),{code:'ENOENT'});
});

test('PATH lookup follows the executable helper alias after a non-executable decoy',{skip:process.platform==='win32'?'POSIX execvp and symlink behavior; covered on the Mac':false},async t=>{
 const dir=await fixture(t),first=path.join(dir,'first'),second=path.join(dir,'second'),helper=path.join(dir,'LibreOffice.app/Contents/Frameworks/LibreOfficePython.framework/Versions/3.13/bin/python3.13');
 await fs.mkdir(first);await fs.mkdir(second);await fs.mkdir(path.dirname(helper),{recursive:true});
 await fs.writeFile(path.join(first,'python3'),'not executable',{mode:0o600});await fs.writeFile(helper,'never execute',{mode:0o700});
 await fs.symlink(helper,path.join(second,'python3'));
 await assert.rejects(assertDocumentPython('python3',{cwd:dir,env:{PATH:[first,second].join(path.delimiter)}}),{code:'DOCUMENT_PYTHON_HELPER_UNSUPPORTED'});
});

const python=process.env.PC_DOCUMENT_TEST_PYTHON;
test('real isolated Python ignores a poisoned cwd and PYTHONPATH while trusted codec siblings and Unicode argv work',{skip:python?false:'Supply PC_DOCUMENT_TEST_PYTHON for real interpreter acceptance'},async t=>{
 const dir=await fixture(t),cwd=path.join(dir,'untrusted'),code=path.join(dir,'trusted');await fs.mkdir(cwd);await fs.mkdir(code);
 const marker=path.join(dir,'poison-loaded');
 const malicious='from pathlib import Path\nPath('+JSON.stringify(marker)+').write_text("loaded")\nraise RuntimeError("foreign runtime loaded")\n';
 await fs.writeFile(path.join(cwd,'sitecustomize.py'),malicious);await fs.writeFile(path.join(cwd,'json.py'),malicious);
 await fs.writeFile(path.join(code,'sibling.py'),'VALUE="codec sibling"\n');
 const script=path.join(code,'codec.py');await fs.writeFile(script,'import json,sys,sibling,os\nprint(json.dumps({"sibling":sibling.VALUE,"args":sys.argv[1:],"isolated":sys.flags.isolated,"bytecode":sys.dont_write_bytecode,"foreign":[k for k in os.environ if k.startswith(("PYTHON","DYLD_","UNO_","URE_"))]}))\n');
 const env=documentEnvironment({...process.env,...poison,PYTHONPATH:cwd});
 const r=spawnSync(python,isolatedPythonArguments([script,'Québec 🧪']),{cwd,env,encoding:'utf8',timeout:15000});
 assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{sibling:'codec sibling',args:['Québec 🧪'],isolated:1,bytecode:true,foreign:[]});
 await assert.rejects(fs.stat(marker),{code:'ENOENT'});await assert.rejects(fs.stat(path.join(code,'__pycache__')),{code:'ENOENT'});
 // -I must independently ignore PYTHONHOME/PYTHONPATH even when a caller supplies them.
 const direct=spawnSync(python,isolatedPythonArguments(['-c','import json,sys;print(json.dumps({"isolated":sys.flags.isolated}))']),{cwd,env:{...env,PYTHONHOME:path.join(cwd,'missing'),PYTHONPATH:cwd},encoding:'utf8',timeout:15000});
 assert.equal(direct.status,0,direct.stderr);assert.deepEqual(JSON.parse(direct.stdout),{isolated:1});await assert.rejects(fs.stat(marker),{code:'ENOENT'});
});
