import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempConfig} from './helpers.mjs';
import {createGitTools} from '../src/tools/git.mjs';

function command(args,cwd) {
  const result=spawnSync('git',args,{cwd,encoding:'utf8',timeout:30000});
  return {exitCode:result.status??-1,
    rendered:[...(result.stdout??'').split(/\r?\n/).filter(Boolean).map(v=>'[stdout] '+v),
      ...(result.stderr??'').split(/\r?\n/).filter(Boolean).map(v=>'[stderr] '+v)].join('\n')};
}
function must(args,cwd) {
  const r=command(args,cwd);
  assert.equal(r.exitCode,0,r.rendered);
  return r;
}
async function fixture(t,{intercept=()=>null}={}) {
  const config=await tempConfig();
  t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
  const work=path.join(config.__root,'project');
  const bare=path.join(config.__root,'remote.git');
  await fs.mkdir(work);
  must(['init','-b','main'],work);
  must(['init','--bare','-b','main',bare],config.__root);
  must(['config','user.email','pc-qa@example.invalid'],work);
  must(['config','user.name','PC QA'],work);
  await fs.writeFile(path.join(work,'test.js'),"console.log('github-push-qa');\n");
  must(['add','test.js'],work);
  must(['commit','-m','initial test'],work);
  must(['remote','add','origin',bare],work);
  const calls=[];
  const processManager={exec:async options=>{
    assert.equal(options.executable,'git');
    calls.push(options.args);
    const injected=intercept(options.args,calls);
    return injected??command(options.args,options.cwd);
  }};
  return {work,bare,calls,config,tools:createGitTools(config,processManager)};
}

test('Git push independently verifies the exact remote branch SHA using a bare remote',async t=>{
  const f=await fixture(t);
  const x=await f.tools.push({cwd:f.work,remote:'origin',branch:'main'});
  const local=must(['rev-parse','refs/heads/main'],f.work).rendered.split(' ').at(-1);
  const remote=must(['--git-dir',f.bare,'rev-parse','refs/heads/main'],f.work).rendered.split(' ').at(-1);
  assert.equal(x.pushRequested,true);
  assert.equal(x.remoteVerified,true);
  assert.equal(x.verified,true);
  assert.equal(x.expectedSha,local);
  assert.equal(x.remoteSha,remote);
  assert.equal(remote,local);
  assert.equal(f.calls.filter(v=>v[0]==='push').length,1);
  assert.equal(f.calls.filter(v=>v[0]==='ls-remote').length,1);
});

test('A changed remote readback cannot be mistaken for successful verified push',async t=>{
  const bogus='f'.repeat(40);
  const f=await fixture(t,{intercept:(args)=>{
    if(args[0]==='ls-remote')return {exitCode:0,rendered:'[stdout] '+bogus+'\trefs/heads/main'};
    return null;
  }});
  const x=await f.tools.push({cwd:f.work,remote:'origin',branch:'main'});
  assert.equal(x.pushRequested,true);
  assert.equal(x.remoteVerified,false);
  assert.equal(x.reason,'REMOTE_SHA_NOT_CONFIRMED');
  assert.equal(x.retrySafe,false);
  assert.equal(f.calls.filter(v=>v[0]==='push').length,1);
  assert.equal(must(['--git-dir',f.bare,'rev-parse','refs/heads/main'],f.work).exitCode,0);
});

test('A remote readback exception is reported uncertain without retrying push',async t=>{
  const f=await fixture(t,{intercept:(args)=>{
    if(args[0]==='ls-remote')throw new Error('temporary network loss');
    return null;
  }});
  const x=await f.tools.push({cwd:f.work,remote:'origin',branch:'main'});
  assert.equal(x.pushRequested,true);
  assert.equal(x.remoteVerified,false);
  assert.equal(x.reason,'REMOTE_READBACK_UNAVAILABLE');
  assert.equal(x.retrySafe,false);
  assert.equal(f.calls.filter(v=>v[0]==='push').length,1);
});

test('No explicit target does not falsely claim an independently verified remote',async t=>{
  const f=await fixture(t);
  must(['push','-u','origin','main'],f.work);
  const x=await f.tools.push({cwd:f.work});
  assert.equal(x.pushRequested,true);
  assert.equal(x.verified,false);
  assert.equal(x.remoteVerified,false);
  assert.equal(x.reason,'EXPLICIT_REMOTE_AND_BRANCH_REQUIRED');
  assert.equal(f.calls.filter(v=>v[0]==='ls-remote').length,0);
});

test('Wrong, missing, or option-like branch is rejected before pushing anything',async t=>{
  const f=await fixture(t);
  for(const args of [
    {cwd:f.work,remote:'origin',branch:'../outside'},
    {cwd:f.work,remote:'--mirror',branch:'main'},
    {cwd:f.work,remote:'origin',branch:'-f'},
    {cwd:f.work,branch:'main'}
  ]) {
    await assert.rejects(f.tools.push(args),e=>e.code==='GIT_PUSH_TARGET_INVALID');
  }
  await assert.rejects(f.tools.push({cwd:f.work,remote:'origin',branch:'missing'}),
    e=>e.code==='GIT_PUSH_SOURCE_UNVERIFIED');
  assert.equal(f.calls.filter(v=>v[0]==='push').length,0);
});

test('Nonzero Git push is not reported as verified success',async t=>{
  const f=await fixture(t);
  const out=await f.tools.push({cwd:f.work,remote:'origin',branch:'main'});
  assert.equal(out.remoteVerified,true);
  // Non-fast-forward push now fails without overwrite/force after moving bare main.
  const other=path.join(f.config.__root,'foreign');
  await fs.mkdir(other);
  must(['clone',f.bare,other],f.config.__root);
  must(['config','user.email','external@example.invalid'],other);
  must(['config','user.name','Remote QA'],other);
  await fs.writeFile(path.join(other,'remote.txt'),'other history\n');
  must(['add','remote.txt'],other);
  must(['commit','-m','advance remote'],other);
  must(['push','origin','main'],other);
  await assert.rejects(f.tools.push({cwd:f.work,remote:'origin',branch:'main'}),e=>e.code==='GIT_ERROR');
  assert.equal(f.calls.filter(v=>v[0]==='push').length,2);
});
