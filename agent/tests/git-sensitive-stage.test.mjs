import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
import {isSensitiveGitPath,parseGitNulNames} from '../src/tools/git.mjs';

function git(dir,...args){
  const r=spawnSync('git',args,{cwd:dir,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  return r.stdout.trim();
}
test('common credential-bearing file names are guarded without blocking templates',()=>{
  for(const name of ['.env','.env.production','./.env.local','nested/.env.stage.local',
    '.envrc','.npmrc','.pypirc','.aws/credentials','.ssh/id_ed25519','private_key.pem',
    'certs/server.key','database.p12','terraform.tfvars','terraform.tfstate','secrets.json',
    'service-account-key.json','application_default_credentials.json'])
    assert.equal(isSensitiveGitPath(name),true,name);
  for(const name of ['.env.example','.env.production.example','.env.sample','.env.template',
    '.env.dist','src/app.mjs','README.md','docs/credentials-guide.md','public.key.example'])
    assert.equal(isSensitiveGitPath(name),false,name);
});
test('candidate filename inventory never accepts truncated or incomplete output',()=>{
  assert.deepEqual(parseGitNulNames({exitCode:0,lines:[{kind:'stdout',text:'readme.md\0nested/.env.production\0'}],truncated:false}),['readme.md','nested/.env.production']);
  assert.throws(()=>parseGitNulNames({exitCode:0,lines:[{kind:'stdout',text:'possible-secret'}],truncated:false}),/incomplete/);
  assert.throws(()=>parseGitNulNames({exitCode:0,lines:[{kind:'stdout',text:'.env.local\0'}],truncated:true}),/safely inspect/);
  assert.throws(()=>parseGitNulNames({exitCode:1,lines:[],truncated:false}),/safely inspect/);
});
test('Personal Commands git.add rejects fake secrets before staging and accepts normal files',async()=>{
  const config=await tempConfig();
  const repo=path.join(config.__root,'git-credential-guard');
  await fs.mkdir(repo,{recursive:true});
  git(repo,'init','-q');git(repo,'config','user.email','qa@example.invalid');git(repo,'config','user.name','PC QA');
  await fs.writeFile(path.join(repo,'README.md'),'safe file\n');
  await fs.writeFile(path.join(repo,'.env.production'),'QA_FAKE_TOKEN=not-a-real-secret\n');
  const agent=await new AgentRuntime(config).init();
  await assert.rejects(()=>agent.call('git.add',{cwd:repo,paths:['.env.production'],operationId:'sensitiveGitAdd01'}),e=>e.code==='GIT_SENSITIVE_PATH_DENIED');
  assert.equal(git(repo,'diff','--cached','--name-only'),'');
  await assert.rejects(()=>agent.call('git.add',{cwd:repo,paths:['.'],operationId:'sensitiveGitAdd02'}),e=>e.code==='GIT_SENSITIVE_PATH_DENIED');
  assert.equal(git(repo,'diff','--cached','--name-only'),'');
  await agent.call('git.add',{cwd:repo,paths:['README.md'],operationId:'safeGitAdd01'});
  assert.equal(git(repo,'diff','--cached','--name-only'),'README.md');
  await agent.call('git.commit',{cwd:repo,message:'safe README',operationId:'safeGitCommit01'});
  const base=git(repo,'rev-parse','HEAD');
  git(repo,'add','--','.env.production');
  await assert.rejects(()=>agent.call('git.commit',{cwd:repo,message:'unsafe dummy',operationId:'sensitiveGitCommit01'}),e=>e.code==='GIT_SENSITIVE_PATH_DENIED');
  assert.equal(git(repo,'rev-parse','HEAD'),base);
  assert.equal(git(repo,'diff','--cached','--name-only'),'.env.production');
  git(repo,'restore','--staged','--','.env.production');
  await fs.rm(path.join(repo,'.env.production'));
  await fs.writeFile(path.join(repo,'.env.example'),'PLACEHOLDER_ONLY=replace-me\n');
  await agent.call('git.add',{cwd:repo,paths:['.env.example'],operationId:'safeGitAddExample01'});
  assert.equal(git(repo,'diff','--cached','--name-only'),'.env.example');
  await agent.call('git.commit',{cwd:repo,message:'document env template',operationId:'safeGitCommitExample01'});
  assert.equal(git(repo,'status','--porcelain'),'');
});
