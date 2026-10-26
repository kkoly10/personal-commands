import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {assertWindowsHashBoundScriptEol} from '../scripts/windows-hash-bound-scripts.mjs';

const repository=fileURLToPath(new URL('../../../',import.meta.url));
const names=['windows-maintenance.ps1','windows-portable-os.ps1'];

test('Git checkout and packaged maintenance scripts retain LF on every build host',async()=>{
 for(const name of names){
  const relative='agent/src/platform/'+name;
  const attribute=execFileSync('git',['check-attr','eol','--',relative],{cwd:repository,encoding:'utf8'}).trim();
  assert.equal(attribute,`${relative}: eol: lf`);
  assert.equal((await fs.readFile(path.join(repository,relative))).includes(13),false);
 }
});

test('installer preflight rejects CRLF and lone CR in a hash-bound script',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-maintenance-eol-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const target=path.join(root,'agent','src','platform');await fs.mkdir(target,{recursive:true});
 for(const name of names)await fs.writeFile(path.join(target,name),'line one\nline two\n');
 await assertWindowsHashBoundScriptEol(root);
 for(const bad of ['line one\r\nline two\r\n','line one\rline two\n']){
  await fs.writeFile(path.join(target,names[0]),bad);
  await assert.rejects(assertWindowsHashBoundScriptEol(root),{code:'WINDOWS_HASH_BOUND_SCRIPT_EOL_INVALID'});
 }
});
