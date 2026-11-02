import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {tempConfig} from './helpers.mjs';
import {parseOwnedGithubRemote,validatedDevelopmentBranch,verifyOwnedGithubDevelopmentPush} from '../src/authorization/owned-github-verification.mjs';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
import {createActionManifest} from '../src/authorization/action-manifest.mjs';
import {evaluateAction} from '../src/authorization/decision-engine.mjs';

function fakeClients({root,branch='feature/mobile-test',url='https://github.com/example/testrepo.git',
  account='example',defaultBranch='main',push=true,archived=false,protectedBranch=false,
  branchAbsent=false,repoOwner='example',apiDown=false,otherURLs=null}={}) {
  const log={git:[],github:[]};
  const git=async(_exe,args)=>{
    log.git.push(args.join(' '));
    if(args[0]==='rev-parse')return {stdout:root+'\n'};
    if(args[0]==='branch')return {stdout:branch+'\n'};
    if(args[0]==='remote')return {stdout:(otherURLs??[url]).join('\n')+'\n'};
    throw Error('unexpected Git invocation');
  };
  const gh=async(_exe,args)=>{
    log.github.push(args.join(' '));
    if(apiDown)throw Object.assign(Error('offline'),{stderr:'HTTP 503'});
    if(args[3]==='user')return {stdout:account+'\n'};
    if(args[3]==='repos/example/testrepo')return {stdout:JSON.stringify({
      owner:{login:repoOwner},full_name:'example/testrepo',permissions:{push},default_branch:defaultBranch,
      archived,disabled:false
    })};
    if(args[3]?.startsWith('repos/example/testrepo/branches/')) {
      if(branchAbsent)throw Object.assign(Error('new branch'),{stderr:'HTTP 404 Not Found'});
      return {stdout:JSON.stringify({protected:protectedBranch})};
    }
    throw Error('unexpected GitHub API '+args.join(' '));
  };
  return {git,gh,log};
}
const args=(cwd,branch='feature/mobile-test')=>({cwd,remote:'origin',branch});
const meta={sideEffect:true,capability:'process',risk:'external'};
const owner={profile:'personal_trusted_owner',ownerAuthenticated:true};

test('phone-first owner GitHub verification requires the exact authenticated account and repo',async()=>{
  const fixture=await tempConfig();
  try{
    const f=fakeClients({root:fixture.__root});
    const result=await verifyOwnedGithubDevelopmentPush({...args(fixture.__root),git:f.git,gh:f.gh});
    assert.equal(result.verifiedExternalTarget,true);
    assert.equal(result.verifiedBy,'authenticated_owner_github_and_exact_local_branch');
    const ctx=createActionManifest({tool:'git.push',meta,args:args(fixture.__root),context:result});
    assert.equal(evaluateAction(ctx,owner).decision,'ALLOW');
    assert.equal(evaluateAction(ctx,{profile:'developer',ownerAuthenticated:false}).decision,'ASK');
    assert.equal(f.log.github.length,3);
  }finally{await fs.rm(fixture.__root,{recursive:true,force:true});}
});

test('no owner approval is inferred from a lookalike URL or a spoofed Github login',async()=>{
 const fixture=await tempConfig();
 try{
  for(const url of ['https://user:secret@github.com/example/testrepo.git',
    'https://github.com.evil.invalid/example/testrepo',
    'https://github.com/example/testrepo.git?token=x',
    'file:///tmp/fixture',
    'https://github.com/example/testrepo.git/more'])assert.equal(parseOwnedGithubRemote(url),null,url);
  assert.deepEqual(parseOwnedGithubRemote('https://github.com/example/testrepo.git'),{
    owner:'example',repo:'testrepo',canonical:'example/testrepo'});
  assert.equal(validatedDevelopmentBranch('feature/mobile-test'),true);
  for(const branch of ['main','master','HEAD','-x','feature/../evil','test..evil','feature//evil','foo.lock'])
    assert.equal(validatedDevelopmentBranch(branch),false,branch);
  const f=fakeClients({root:fixture.__root,account:'other'});
  assert.deepEqual(await verifyOwnedGithubDevelopmentPush({...args(fixture.__root),git:f.git,gh:f.gh}),{});
 }finally{await fs.rm(fixture.__root,{recursive:true,force:true});}
});

test('remote branch protection, archived repo, missing push rights and API failure fail closed',async()=>{
 const fixture=await tempConfig();
 try{
  for(const options of [
   {protectedBranch:true},{defaultBranch:'feature/mobile-test'},{push:false},{archived:true},
   {repoOwner:'somebodyelse'},{apiDown:true},{otherURLs:['https://github.com/example/testrepo.git','https://github.com/example/other.git']},
   {branch:'main'}
  ]){
   const f=fakeClients({root:fixture.__root,...options});
   assert.deepEqual(await verifyOwnedGithubDevelopmentPush({...args(fixture.__root),git:f.git,gh:f.gh}),{},JSON.stringify(options));
  }
  const f=fakeClients({root:fixture.__root,branchAbsent:true});
  assert.equal((await verifyOwnedGithubDevelopmentPush({...args(fixture.__root),git:f.git,gh:f.gh})).verifiedExternalTarget,true);
 }finally{await fs.rm(fixture.__root,{recursive:true,force:true});}
});

test('a branch change or non-origin remote cannot inherit owner grant',async()=>{
 const fixture=await tempConfig();
 try{
  const f=fakeClients({root:fixture.__root});
  assert.deepEqual(await verifyOwnedGithubDevelopmentPush({...args(fixture.__root,'feature/wrong'),git:f.git,gh:f.gh}),{});
  assert.deepEqual(await verifyOwnedGithubDevelopmentPush({cwd:fixture.__root,branch:'feature/mobile-test',remote:'upstream',git:f.git,gh:f.gh}),{});
  assert.deepEqual(await verifyOwnedGithubDevelopmentPush({cwd:path.dirname(fixture.__root),branch:'feature/mobile-test',git:f.git,gh:f.gh}),{});
 }finally{await fs.rm(fixture.__root,{recursive:true,force:true});}
});

test('explicit workspace grants cannot be widened by automatic verification',async()=>{
 const c=await tempConfig();
 try{
  const git=arr=>execFileSync('git',arr,{cwd:c.__root,stdio:'pipe'});
  git(['init','-b','feature/mobile-test']);
  git(['remote','add','origin','https://github.com/example/testrepo.git']);
  let calls=0;
  const ownerGithubVerifier=async()=>{calls++;return {verifiedExternalTarget:true}};
  const grant={provider:'git',id:'https://github.com/example/testrepo.git',workspaceRoot:c.__root,
    environment:'development',allowedBranches:['feature/explicit-only']};
  const registry=new VerifiedTargetRegistry([grant],{ownerGithubVerifier});
  assert.deepEqual(await registry.resolve({tool:'git.push',meta,args:args(c.__root)}),{ownerScopeRestricted:true});
  assert.equal(calls,0,'explicit owner decision should prevail');
  const other=new VerifiedTargetRegistry([],{ownerGithubVerifier});
  assert.equal((await other.resolve({tool:'git.push',meta,args:args(c.__root)})).verifiedExternalTarget,true);
  assert.equal(calls,1);
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
