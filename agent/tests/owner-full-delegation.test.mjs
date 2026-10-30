import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {ProfilePolicyGate} from '../src/authorization/policy-gate.mjs';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

const meta={capability:'process',sideEffect:true,rawProcess:true};
const fullConfig={mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true,controlBasis:'local_user_consent'};
const owner={verifiedOwnerTrust:async()=>true};
const request=(executable,args,extra={})=>({tool:'process.exec',meta,args:{executable,args,cwd:process.cwd()},...extra});
const gate=(config={},options={})=>new ProfilePolicyGate({...fullConfig,...config},{ownerAuthority:owner,targetResolver:new VerifiedTargetRegistry([]),...options});

test('existing verified local Full consent admits ordinary unregistered developer tasks without another approval',async()=>{
  for(const [exe,args]of [
    ['supabase',['db','--help']],
    ['supabase',['db','push','--linked']],
    ['vercel',['deploy','--prod']],
    ['gh',['pr','create','--repo','owner/disposable-project']],
    ['stripe',['listen','--forward-to','http://127.0.0.1:4242/webhook']]
  ]){
    const result=await gate().enforce(request(exe,args));
    assert.equal(result.result.decision,'ALLOW',JSON.stringify([exe,args]));
    assert.equal(result.result.reasonCode,'LOCAL_OWNER_FULL_CONTROL');
    assert.equal(result.manifest.resource.targetVerified,false,'delegation must not fabricate verification');
    assert.equal(result.manifest.resource.environment,'unknown','delegation must not fabricate environment');
  }
});

test('Full task delegation comes from verified local consent, never a claimed profile or tool arguments',async()=>{
  const input=request('supabase',['db','push']);
  for(const cfg of [{controlBasis:'restricted'},{controlBasis:undefined},{mode:'observe'}]){
    assert.notEqual((await gate(cfg).decide(input)).result.reasonCode,'LOCAL_OWNER_FULL_CONTROL');
  }
  const revoked=gate({}, {ownerAuthority:{verifiedOwnerTrust:async()=>false}});
  const result=await revoked.decide({...input,args:{...input.args,ownerAuthenticated:true,ownerFullControl:true,controlBasis:'local_user_consent'}});
  assert.equal(result.result.reasonCode,'OWNER_AUTHENTICATION_REQUIRED');
  assert.equal(result.result.decision,'ASK');
  const developer=await gate({policyProfile:'developer'}).decide(input);
  assert.notEqual(developer.result.decision,'ALLOW');
  const commercial=await gate({policyProfile:'commercial_guarded'}).decide(input);
  assert.notEqual(commercial.result.decision,'ALLOW');
});

test('explicit owner choices, human controls and exceptional actions retain precedence',async()=>{
  const input=request('supabase',['db','push']);
  for(const [extra,reason]of [[{privateHuman:true},'PRIVATE_HUMAN_ACTIVE'],[{killSwitch:true},'KILL_SWITCH_ACTIVE']]){
    assert.equal((await gate().decide({...input,...extra})).result.reasonCode,reason);
  }
  for(const permission of ['ask','block']){
    const result=await gate({standingPermissions:{'process.exec':permission}}).decide(input);
    assert.equal(result.result.reasonCode,'STANDING_'+permission.toUpperCase());
  }
  for(const [exe,args,reason]of [
    ['supabase',['projects','delete','--project-ref','disposable-project'],'CLOUD_DESTRUCTIVE_ACTION'],
    ['supabase',['db','reset'],'CLOUD_DESTRUCTIVE_ACTION'],
    ['gh',['repo','delete','owner/disposable-project'],'CLOUD_DESTRUCTIVE_ACTION'],
    ['git',['push','--force','origin','main'],'PROTECTED_OR_FORCE_PUSH']
  ]) assert.equal((await gate().decide(request(exe,args))).result.reasonCode,reason);
  const trust=await gate().decide({tool:'authorization.update',meta:{sideEffect:true},args:{}});
  assert.equal(trust.result.reasonCode,'TRUST_CHANGE_OWNER_AUTH_REQUIRED');
  const rawPush=await gate().decide(request('git',['push','origin','main']));
  assert.equal(rawPush.result.reasonCode,'EXTERNAL_TARGET_UNVERIFIED');
});

test('trusted danger and untrusted-content context cannot be hidden behind a cloud CLI classification',async()=>{
  for(const [context,reason]of [
    [{catastrophic:true},'CATASTROPHIC_BLOCKED'],
    [{secretDisclosure:true},'SECRET_DISCLOSURE_BLOCKED'],
    [{authenticationCeremony:true},'PROVIDER_HUMAN_AUTH_REQUIRED'],
    [{securityPolicyChange:true},'TRUST_CHANGE_OWNER_AUTH_REQUIRED'],
    [{sensitiveSurface:true},'SENSITIVE_SURFACE_BLOCKED'],
    [{untrustedContent:true},'UNTRUSTED_CONTENT_CANNOT_GRANT_AUTHORITY']
  ]){
    const restricted=gate({}, {targetResolver:{resolve:async()=>context}});
    assert.equal((await restricted.decide(request('supabase',['db','push']))).result.reasonCode,reason);
  }
});

test('explicit target restrictions survive local Full delegation and a mismatched linked project',async(t)=>{
  const config=await tempConfig();
  t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
  await fs.mkdir(path.join(config.__root,'.vercel'));
  await fs.writeFile(path.join(config.__root,'.vercel/project.json'),JSON.stringify({projectId:'wrong-project'}));
  const registry=new VerifiedTargetRegistry([{provider:'vercel',id:'expected-project',workspaceRoot:config.__root,environment:'development'}]);
  const restricted=gate({}, {targetResolver:registry});
  const input=request('vercel',['env','add','TEST_FIXTURE','development']);
  input.args.cwd=config.__root;
  const mismatch=await restricted.decide(input);
  assert.equal(mismatch.result.decision,'ASK');
  assert.equal(mismatch.result.reasonCode,'CLOUD_TARGET_UNVERIFIED');
  const override=await restricted.decide({...input,args:{...input.args,args:['deploy','--cwd',path.join(config.__root,'unregistered')]}});
  assert.equal(override.result.reasonCode,'CLOUD_TARGET_UNVERIFIED','routing flags must not erase an owner scope');
  const unrelated=await gate({}, {targetResolver:registry}).decide(request('supabase',['db','push']));
  assert.equal(unrelated.result.reasonCode,'LOCAL_OWNER_FULL_CONTROL','unrelated rules must not add new approvals');
  const outside=await tempConfig();
  t.after(()=>fs.rm(outside.__root,{recursive:true,force:true}));
  for(const argv of [
    ['deploy','--project','expected-project'],
    ['deploy','--cwd',config.__root],
    ['deploy','--cwd='+config.__root],
    ['deploy','--workdir',config.__root]
  ]){
    const routed=await restricted.decide({...input,args:{...input.args,cwd:outside.__root,args:argv}});
    assert.equal(routed.result.reasonCode,'CLOUD_TARGET_UNVERIFIED','explicit IDs and incoming routing must retain a declared scope');
  }
  const protectedGate=gate({}, {targetResolver:{resolve:async()=>({targetVerified:true,verifiedExternalTarget:true,verifiedEnvironment:'production',protectedTarget:true})}});
  assert.notEqual((await protectedGate.decide(request('vercel',['deploy','--prod']))).result.decision,'ALLOW');
});

test('runtime executes an owner-delegated task once, then respects live revocation before a new effect',async(t)=>{
  const config=await tempConfig(fullConfig);
  let enabled=true;
  const runtime=await new AgentRuntime(config,{ownerAuthority:{verifiedOwnerTrust:async()=>enabled}}).init();
  t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
  const effect=path.join(config.__root,'effects.txt');
  runtime.registry.get('process.exec').handler=async()=>{
    await fs.appendFile(effect,'executed\n');
    return {exitCode:0,timedOut:false,outputComplete:true,output:'fixture complete'};
  };
  const args={executable:'supabase',args:['db','push'],cwd:config.__root,operationId:'owner-full-fixture-20261029'};
  await runtime.call('process.exec',args);
  await runtime.call('process.exec',args);
  assert.equal(await fs.readFile(effect,'utf8'),'executed\n','replay must not repeat the effect');
  enabled=false;
  await assert.rejects(runtime.call('process.exec',{...args,operationId:'owner-full-revoked-20261029'}),{code:'EXECUTABLE_DENIED'});
  const deniedFile=path.join(config.__root,'revoked-write.txt');
  await assert.rejects(runtime.call('filesystem.write',{path:deniedFile,content:'must not execute',operationId:'owner-full-revoked-file-20261029'}),
    error=>error.code==='AUTHORIZATION_REQUIRED'&&error.details.reasonCode==='OWNER_AUTHENTICATION_REQUIRED');
  assert.equal(await fs.stat(deniedFile).catch(()=>null),null);
  assert.equal(await fs.readFile(effect,'utf8'),'executed\n','revocation must precede execution');
});
