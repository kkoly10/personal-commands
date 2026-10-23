import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {ResourceArbiter,resourcesForAction} from '../src/coordination/resource-arbiter.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig,directoryAlias} from './helpers.mjs';

const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const action=cwd=>({tool:'git.commit',args:{cwd},meta:{sideEffect:true}});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function rewritePointer(file,content){
 // Git for Windows marks .git hidden. Opening an existing hidden file with
 // CREATE_ALWAYS ('w') fails; replace only our owned fixture pointer via 'r+'.
 const h=await fs.open(file,'r+');try{await h.truncate(0);await h.writeFile(content);}finally{await h.close();}
}
async function fixture(work){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-worktree-lock-')));
 try{
  const main=path.join(root,'main'),linked=path.join(root,'linked'),other=path.join(root,'other');
  await fs.mkdir(main);git(main,'init','-b','main');git(main,'-c','user.name=QA','-c','user.email=qa@example.invalid','commit','--allow-empty','-m','fixture');git(main,'worktree','add','-b','qa-linked',linked);
  await fs.mkdir(other);git(other,'init','-b','main');
  await fs.mkdir(path.join(linked,'nested'));await directoryAlias(linked,path.join(root,'alias'));
  return await work({root,main,linked,other});
 }finally{await fs.rm(root,{recursive:true,force:true});}
}

test('actual linked Git worktrees share metadata ownership while unrelated repositories progress',()=>fixture(async({main,linked,other})=>{
 const c=new ResourceArbiter(),gate=deferred(),started=[];
 const a=c.run(action(main),async()=>{started.push('main');await gate.promise;});
 const b=c.run(action(path.join(linked,'nested')),async()=>{started.push('linked');});
 const independent=c.run(action(other),async()=>{started.push('other');});
 try{await independent;assert.deepEqual(started,['main','other']);assert.equal(c.status.queued,1);}
 finally{gate.resolve();await Promise.all([a,b]);}
 assert.deepEqual(started,['main','other','linked']);assert.equal(c.status.active,0);
}));

test('linked-worktree aliases resolve the same common metadata and preserve distinct workspace locks',()=>fixture(async({root,main,linked})=>{
 const primary=resourcesForAction('git.add',{sideEffect:true},{cwd:main});
 const direct=resourcesForAction('git.add',{sideEffect:true},{cwd:linked});
 const alias=resourcesForAction('git.add',{sideEffect:true},{cwd:path.join(root,'alias','nested')});
 assert.deepEqual(direct,alias);
 assert.ok(primary.some(a=>direct.some(b=>a.kind==='path'&&a.key===b.key)),'common Git metadata must have one canonical lock');
 assert.notDeepEqual(primary,direct);
}));

test('an alias pointing into a nested worktree directory still finds the real repository root',()=>fixture(async({root,linked})=>{
 const alias=path.join(root,'nested-alias');await directoryAlias(path.join(linked,'nested'),alias);
 assert.equal(path.normalize(git(alias,'rev-parse','--show-toplevel')),linked);
 assert.deepEqual(resourcesForAction('git.add',{sideEffect:true},{cwd:alias}),resourcesForAction('git.add',{sideEffect:true},{cwd:linked}));
}));

test('relative gitdir and absolute commondir resolve the actual shared repository',()=>fixture(async({main,linked})=>{
 const gitDir=git(linked,'rev-parse','--absolute-git-dir');
 await rewritePointer(path.join(linked,'.git'),'gitdir: '+path.relative(linked,gitDir).split(path.sep).join('/')+'\n');
 await fs.writeFile(path.join(gitDir,'commondir'),path.join(main,'.git')+'\n');
 assert.equal(path.normalize(git(linked,'rev-parse','--git-common-dir')),path.join(main,'.git'));
 const a=resourcesForAction('git.add',{sideEffect:true},{cwd:main}),b=resourcesForAction('git.add',{sideEffect:true},{cwd:linked});
 assert.ok(a.some(x=>b.some(y=>x.key===y.key)));
}));

test('malformed or oversized Git pointer metadata cannot create an under-scoped Git lock',()=>fixture(async({linked})=>{
 for(const value of ['not a Git pointer\n','gitdir: \n','gitdir: /missing/pc-qa-metadata\n','x'.repeat(9000)]){
  await rewritePointer(path.join(linked,'.git'),value);
  const resources=resourcesForAction('git.add',{sideEffect:true},{cwd:linked});
  assert.ok(resources.some(r=>r.kind==='host'),'unresolvable Git metadata requires conservative conflict coverage');
 }
}));

test('ordinary file edits in separate worktrees remain independent',()=>fixture(async({main,linked})=>{
 const c=new ResourceArbiter(),gate=deferred(),started=[];
 const edit=cwd=>({tool:'filesystem.write',meta:{sideEffect:true},args:{path:path.join(cwd,'feature.txt')}});
 const a=c.run(edit(main),async()=>{started.push('main');await gate.promise;});
 try{await c.run(edit(linked),async()=>{started.push('linked');});assert.deepEqual(started,['main','linked']);}
 finally{gate.resolve();await a;}
}));

test('a queued Git action refuses a changed repository pointer before invoking its handler',()=>fixture(async({main,linked,other})=>{
 const c=new ResourceArbiter(),gate=deferred();let ran=false;
 const first=c.run(action(main),async()=>gate.promise);
 const second=c.run(action(linked),async()=>{ran=true;});
 const refused=assert.rejects(second,e=>e.code==='ACTION_RESOURCE_CHANGED');
 try{await rewritePointer(path.join(linked,'.git'),'gitdir: '+path.join(other,'.git')+'\n');}
 finally{gate.resolve();await first;}
 await refused;assert.equal(ran,false);assert.equal(c.status.active,0);
}));

test('invalid shared-metadata pointers are bounded and conservatively coordinated',()=>fixture(async({linked})=>{
 const gitDir=git(linked,'rev-parse','--absolute-git-dir');
 for(const value of ['', '/missing/pc-common-metadata\n','../..\nsecond line\n','x'.repeat(9000)]){
  await fs.writeFile(path.join(gitDir,'commondir'),value);
  assert.ok(resourcesForAction('git.add',{sideEffect:true},{cwd:linked}).some(r=>r.kind==='host'));
 }
}));

test('a FIFO substituted for common metadata cannot hang resource selection',{skip:process.platform==='win32'},()=>fixture(async({linked})=>{
 const gitDir=git(linked,'rev-parse','--absolute-git-dir'),file=path.join(gitDir,'commondir');
 await fs.unlink(file);execFileSync('mkfifo',[file]);
 const module=new URL('../src/coordination/resource-arbiter.mjs',import.meta.url).href;
 const code='import {resourcesForAction} from '+JSON.stringify(module)+';console.log(JSON.stringify(resourcesForAction("git.add",{sideEffect:true},{cwd:'+JSON.stringify(linked)+'})));';
 const value=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:2000}));
 assert.ok(value.some(r=>r.kind==='host'));
}));

test('a task revalidates repository metadata between Git steps',()=>fixture(async({root,linked,other})=>{
 const config=await tempConfig({mode:'full',allowedRoots:[root]});const runtime=await new AgentRuntime(config).init();let calls=0;
 runtime.registry.get('git.add').handler=async()=>{calls++;await rewritePointer(path.join(linked,'.git'),'gitdir: '+path.join(other,'.git')+'\n');return {fixtureOnly:true};};
 try{
  const steps=[1,2].map(()=>({tool:'git.add',args:{cwd:linked,paths:['feature.txt']}}));
  await assert.rejects(runtime.runTask({operationId:'qa-g3-worktree-retarget',steps}),e=>e.code==='ACTION_RESOURCE_CHANGED');
  assert.equal(calls,1);
 }finally{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});}
}));
