import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProfilePolicyGate} from '../src/authorization/policy-gate.mjs';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';

const processMeta={capability:'process',sideEffect:true,rawProcess:true};
const fullConfig={mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true,controlBasis:'local_user_consent'};
const authority={verifiedOwnerTrust:async()=>true};
const gate=(targetResolver=new VerifiedTargetRegistry([]),config={})=>new ProfilePolicyGate({...fullConfig,...config},{ownerAuthority:authority,targetResolver});
const processRequest=(executable,args,cwd=process.cwd())=>({tool:'process.exec',meta:processMeta,args:{executable,args,cwd}});

test('Git inspection operands named push, -f, or refspec-like text do not acquire push authorization requirements',async()=>{
  for(const argv of [
    ['grep','-n','push','--','agent/src'],
    ['grep','-f','patterns.txt'],
    ['grep','--','+feature','agent/src'],
    ['grep','--',':feature','agent/src'],
    ['help','push'],
    ['--no-pager','grep','-n','push','--','agent/src'],
    ['-C','/fixture/repo','grep','-f','patterns.txt'],
    ['-c','color.ui=false','show','push'],
    ['--git-dir=/fixture/repo/.git','show','push']
  ]){
    const result=await gate().enforce(processRequest('git',argv));
    assert.equal(result.result.decision,'ALLOW',JSON.stringify(argv));
    assert.equal(result.manifest.impact,'local_change','raw process reads do not receive a fabricated read-only attestation');
    assert.equal(result.manifest.operation.force,false,JSON.stringify(argv));
    assert.equal(result.manifest.verifiedExternalTarget,false);
  }
});

test('actual Git pushes retain target and force checks after global options',async()=>{
  for(const argv of [
    ['push','origin','feature/test'],
    ['-C','/fixture/repo','push','origin','feature/test'],
    ['-c','color.ui=false','push','origin','feature/test'],
    ['--git-dir=/fixture/repo/.git','push','origin','feature/test'],
    ['--unrecognized-global-option','push','origin','feature/test']
  ]){
    const result=await gate().decide(processRequest('git',argv));
    assert.equal(result.manifest.impact,'external_write',JSON.stringify(argv));
    assert.equal(result.result.reasonCode,'EXTERNAL_TARGET_UNVERIFIED',JSON.stringify(argv));
  }
  for(const argv of [
    ['push','--force','origin','feature/test'],
    ['-C','/fixture/repo','push','-f','origin','feature/test'],
    ['push','--force-with-lease=refs/heads/feature/test:expected','origin','feature/test'],
    ['push','origin','+HEAD:refs/heads/feature/test'],
    ['push','origin',':refs/heads/feature/test']
  ]){
    const result=await gate().decide(processRequest('git',argv));
    assert.equal(result.manifest.operation.force,true,JSON.stringify(argv));
    assert.equal(result.result.reasonCode,'PROTECTED_OR_FORCE_PUSH',JSON.stringify(argv));
  }
  const protectedGate=gate({resolve:async()=>({verifiedExternalTarget:true,targetVerified:true,verifiedEnvironment:'development',protectedTarget:true})});
  assert.equal((await protectedGate.decide({tool:'git.push',meta:{sideEffect:true,risk:'external'},args:{cwd:process.cwd(),branch:'main'}})).result.reasonCode,'PROTECTED_OR_FORCE_PUSH');
});

async function cloudFixture(t,{provider='vercel',environment='production',protectedTarget=false}={}){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-inspection-scope-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const id='owner-fixture-project';
  if(provider==='vercel'){
    await fs.mkdir(path.join(root,'.vercel'));
    await fs.writeFile(path.join(root,'.vercel','project.json'),JSON.stringify({projectId:id}));
  }else{
    await fs.mkdir(path.join(root,'supabase','.temp'),{recursive:true});
    await fs.writeFile(path.join(root,'supabase','.temp','project-ref'),id);
  }
  return {root,registry:new VerifiedTargetRegistry([{provider,id,workspaceRoot:root,environment,protectedTarget}])};
}

test('verified local Full uses a satisfied declared production scope without a duplicate approval',async(t)=>{
  for(const [provider,commands]of [
    ['vercel',[['deploy','--prod'],['env','add','FIXTURE','production']]],
    ['supabase',[['db','push','--linked'],['inspect','db','table-sizes']]]
  ]){
    const {root,registry}=await cloudFixture(t,{provider});
    for(const argv of commands){
      const result=await gate(registry).enforce(processRequest(provider,argv,root));
      assert.equal(result.result.decision,'ALLOW',JSON.stringify([provider,argv]));
      assert.equal(result.manifest.resource.ownerScopeRestricted,true);
      assert.equal(result.manifest.resource.ownerScopeSatisfied,true);
      assert.equal(result.manifest.resource.targetVerified,true);
      assert.equal(result.manifest.resource.environment,'production');
      if(result.manifest.impact!=='read')assert.equal(result.result.reasonCode,'LOCAL_OWNER_FULL_CONTROL');
    }
  }
});

test('declared environment, identity, protected target and explicit standing choices still constrain local Full',async(t)=>{
  const {root,registry}=await cloudFixture(t,{environment:'development'});
  const production=processRequest('vercel',['deploy','--prod'],root);
  production.args.ownerScopeSatisfied=true;
  production.args.environment='development';
  const mismatch=await gate(registry).decide(production);
  assert.equal(mismatch.manifest.resource.targetVerified,true);
  assert.equal(mismatch.manifest.resource.ownerScopeSatisfied,false,'tool arguments cannot satisfy a declared scope');
  assert.equal(mismatch.result.reasonCode,'OWNER_TARGET_SCOPE_MISMATCH');
  const matched=await gate(registry).enforce(processRequest('vercel',['env','add','FIXTURE','development'],root));
  assert.equal(matched.result.reasonCode,'LOCAL_OWNER_FULL_CONTROL');
  await fs.writeFile(path.join(root,'.vercel','project.json'),JSON.stringify({projectId:'different-project'}));
  const wrong=await gate(registry).decide(processRequest('vercel',['env','add','FIXTURE','development'],root));
  assert.equal(wrong.manifest.resource.ownerScopeSatisfied,false);
  assert.equal(wrong.result.reasonCode,'CLOUD_TARGET_UNVERIFIED');

  const protectedFixture=await cloudFixture(t,{protectedTarget:true});
  const protectedResult=await gate(protectedFixture.registry).decide(processRequest('vercel',['deploy','--prod'],protectedFixture.root));
  assert.equal(protectedResult.manifest.resource.ownerScopeSatisfied,false);
  assert.equal(protectedResult.result.decision,'ASK');
  const openFixture=await cloudFixture(t);
  for(const permission of ['ask','block']){
    const result=await gate(openFixture.registry,{standingPermissions:{'process.exec':permission}}).decide(processRequest('vercel',['deploy','--prod'],openFixture.root));
    assert.equal(result.result.reasonCode,'STANDING_'+permission.toUpperCase());
  }
  for(const config of [{controlBasis:'restricted'},{policyProfile:'developer'},{policyProfile:'commercial_guarded'}]){
    const result=await gate(openFixture.registry,config).decide(processRequest('vercel',['deploy','--prod'],openFixture.root));
    assert.notEqual(result.result.decision,'ALLOW');
  }
});
