import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {execFileSync} from 'node:child_process';
import {createGitTools} from '../src/tools/git.mjs';import {ProcessManager} from '../src/process-manager.mjs';import {tempConfig} from './helpers.mjs';
test('CAP-06 large NUL path inventories remain usable and inspect the final credential candidate',async t=>{
 const c=await tempConfig(),manager=new ProcessManager(c),repo=path.join(c.__root,'repo');await fs.mkdir(repo);t.after(async()=>{manager.stopAll();await fs.rm(c.__root,{recursive:true,force:true});});execFileSync('git',['init','-q'],{cwd:repo});
 for(let n=0;n<350;n++)await fs.writeFile(path.join(repo,'owned-'+String(n).padStart(4,'0')+'-'+'x'.repeat(70)),String(n));
 const tools=createGitTools(c,manager);await tools.add({cwd:repo,paths:['.']});const actual=execFileSync('git',['diff','--cached','--name-only','-z'],{cwd:repo,encoding:'utf8'}).split('\0').filter(Boolean);assert.equal(actual.length,350);
 await fs.mkdir(path.join(repo,'zz-owned'));await fs.writeFile(path.join(repo,'zz-owned','.env'),'OWNED_SYNTHETIC=example');await assert.rejects(tools.add({cwd:repo,paths:['.']}),{code:'GIT_SENSITIVE_PATH_DENIED'});
 assert.throws(()=>execFileSync('git',['ls-files','--error-unmatch','zz-owned/.env'],{cwd:repo,stdio:'ignore',encoding:'utf8'}),e=>e.status===1);
});
test('Git staging preserves configured protected roots even inside the selected repository',async t=>{
 const c=await tempConfig(),manager=new ProcessManager(c);t.after(async()=>{manager.stopAll();await fs.rm(c.__root,{recursive:true,force:true});});execFileSync('git',['init','-q'],{cwd:c.__root});await fs.writeFile(path.join(c.stateDir,'owned-private-data'),'synthetic private state');const tools=createGitTools(c,manager);await assert.rejects(tools.add({cwd:c.__root,paths:['.state/owned-private-data']}),{code:'PATH_PROTECTED'});assert.equal(execFileSync('git',['diff','--cached','--name-only'],{cwd:c.__root,encoding:'utf8'}),'');
});
