import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
import {loadOwnerSettings} from '../src/authorization/owner-settings.mjs';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
const trust={verifiedOwnerTrust:async()=>true};
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve};};

test('registered ordinary Git target is allowed but changed remote is denied without a real push',async()=>{
 const c=await tempConfig({mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
 const git=args=>execFileSync('git',args,{cwd:c.__root,stdio:'pipe'});
 git(['init','-b','main']);git(['remote','add','origin','https://example.invalid/owner/fixture.git']);
 c.trustedTargets=[{provider:'git',id:'https://example.invalid/owner/fixture.git',workspaceRoot:c.__root,environment:'development'}];
 const r=await new AgentRuntime(c,{ownerAuthority:trust}).init();let pushes=0;r.registry.get('git.push').handler=async()=>{pushes++;return {fixtureOnly:true};};
 try{
  await r.call('git.push',{cwd:c.__root,remote:'origin',branch:'feature/fixture'});
  await assert.rejects(r.call('git.push',{cwd:c.__root,remote:'origin',branch:'main'}),e=>e.code==='AUTHORIZATION_REQUIRED');
  git(['remote','set-url','origin','https://example.invalid/wrong/target.git']);
  await assert.rejects(r.call('git.push',{cwd:c.__root,remote:'origin',branch:'feature/fixture'}),e=>e.code==='AUTHORIZATION_REQUIRED');
  assert.equal(pushes,1);
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('unverified CLI routing override cannot inherit a workspace standing grant',async()=>{
 const c=await tempConfig();try{
  await fs.mkdir(path.join(c.__root,'supabase','.temp'),{recursive:true});await fs.writeFile(path.join(c.__root,'supabase','.temp','project-ref'),'fixture');
  const registry=new VerifiedTargetRegistry([{provider:'supabase',id:'fixture',workspaceRoot:c.__root,environment:'development'}]);
  const base={tool:'process.exec',meta:{sideEffect:true},args:{cwd:c.__root,executable:'supabase',args:['db','push']}};
  assert.equal((await registry.resolve(base)).targetVerified,true);
  for(const args of [['db','push','--db-url','https://example.invalid'],['db','push','--workdir=/different']])assert.deepEqual(await registry.resolve({...base,args:{...base.args,args}}),{ownerScopeRestricted:true});
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});

test('owner settings validate locally and malformed authority data fails closed',async()=>{
 const c=await tempConfig();try{
  assert.deepEqual(await loadOwnerSettings(c.stateDir),{version:1,trustedTargets:[],standingPermissions:{}});
  const valid={version:1,trustedTargets:[],standingPermissions:{'filesystem.read':'block'}};
  await fs.writeFile(path.join(c.stateDir,'owner-settings.json'),JSON.stringify(valid));assert.deepEqual(await loadOwnerSettings(c.stateDir),valid);
  await fs.writeFile(path.join(c.stateDir,'owner-settings.json'),'{broken');await assert.rejects(loadOwnerSettings(c.stateDir),e=>e.code==='OWNER_SETTINGS_INVALID');
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});

test('revoking an authenticated client suppresses its already pending result',async()=>{
 const c=await tempConfig();const r=await new AgentRuntime(c,{authenticateClient:async()=>({verified:true,kind:'ai',clientId:'fixture-client'})}).init();
 const entered=defer(),release=defer();r.registry.get('filesystem.read').handler=async()=>{entered.resolve();await release.promise;return {fixtureOnly:true};};
 try{const client=await r.connectClient({});const pending=client.call('filesystem.read',{path:path.join(c.__root,'fixture')});const denied=assert.rejects(pending,e=>e.code==='CLIENT_REVOKED');await entered.promise;client.revoke();release.resolve();await denied;await assert.rejects(client.taskStatus('anything'),e=>e.code==='CLIENT_REVOKED');}
 finally{release.resolve();await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('verified owner effective mode reaches filesystem move handler without a global mode mutation',async()=>{
 const c=await tempConfig({mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});const r=await new AgentRuntime(c,{ownerAuthority:trust}).init();
 try{const source=path.join(c.__root,'source.txt'),destination=path.join(c.__root,'destination.txt');await fs.writeFile(source,'new');await fs.writeFile(destination,'old');
  await r.call('filesystem.move',{source,destination,overwrite:true});assert.equal(await fs.readFile(destination,'utf8'),'new');assert.equal(r.config.mode,'developer');
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
