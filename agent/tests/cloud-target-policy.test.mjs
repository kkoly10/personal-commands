import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
import {ProfilePolicyGate} from '../src/authorization/policy-gate.mjs';

const owner={verifiedOwnerTrust:async()=>true};
const meta={sideEffect:true,capability:'process',rawProcess:true};
async function harness(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cloud-target-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.mkdir(path.join(root,'.vercel'));
  await fs.writeFile(path.join(root,'.vercel/project.json'),JSON.stringify({projectId:'prj_DISPOSABLE_DEV'}));
  const entries=[
    {provider:'vercel',id:'prj_DISPOSABLE_DEV',workspaceRoot:root,environment:'development'},
    {provider:'supabase',id:'dev-project-ref',environment:'development'},
    {provider:'supabase',id:'prod-project-ref',environment:'production',protectedTarget:true},
    {provider:'github',id:'kkoly10/disposable-demo',environment:'development'}
  ];
  const registry=new VerifiedTargetRegistry(entries);
  const gate=new ProfilePolicyGate({policyProfile:'personal_trusted_owner'},{
    ownerAuthority:owner,targetResolver:registry
  });
  return {root,gate};
}

test('Vercel linked disposable Development env change is allowed without prompting',async(t)=>{
  const {root,gate}=await harness(t);
  const {result,manifest}=await gate.decide({tool:'process.exec',meta,args:{
    executable:'vercel',args:['env','add','PERSONAL_COMMANDS_CAPABILITY_TEST','development'],cwd:root
  }});
  assert.equal(manifest.resource.kind,'cloud_resource');
  assert.equal(manifest.resource.environment,'development');
  assert.equal(result.decision,'ALLOW');
});

test('Vercel Production changes ask, even when linked to the correct project',async(t)=>{
  const {root,gate}=await harness(t);
  const {result,manifest}=await gate.decide({tool:'process.exec',meta,args:{
    executable:'vercel',args:['env','add','BENCHMARK','production'],cwd:root
  }});
  assert.equal(manifest.resource.environment,'production');
  assert.equal(result.reasonCode,'PRODUCTION_EXTERNAL_CHANGE');
});

test('wrong Vercel project link refuses claimed development target',async(t)=>{
  const {root,gate}=await harness(t);
  await fs.writeFile(path.join(root,'.vercel/project.json'),JSON.stringify({projectId:'prj_REAL_PRODUCTION'}));
  const {result}=await gate.decide({tool:'process.exec',meta,args:{
    executable:'vercel',args:['env','add','BENCHMARK','development'],cwd:root
  }});
  assert.equal(result.reasonCode,'CLOUD_TARGET_UNVERIFIED');
});

test('ambiguous or unspecified Vercel env scopes do not silently become development',async(t)=>{
  const {root,gate}=await harness(t);
  const {result}=await gate.decide({tool:'process.exec',meta,args:{
    executable:'vercel',args:['env','add','BENCHMARK'],cwd:root,environment:'development'
  }});
  assert.equal(result.reasonCode,'CLOUD_ENVIRONMENT_UNVERIFIED');
});

test('Supabase project-ref binding distinguishes safe dev from production',async(t)=>{
  const {root,gate}=await harness(t);
  const dev=await gate.decide({tool:'process.exec',meta,args:{
    executable:'supabase',args:['db','push','--project-ref','dev-project-ref'],cwd:root
  }});
  assert.equal(dev.result.decision,'ALLOW');
  const prod=await gate.decide({tool:'process.exec',meta,args:{
    executable:'supabase',args:['db','push','--project-ref','prod-project-ref'],cwd:root
  }});
  assert.equal(prod.result.reasonCode,'PRODUCTION_EXTERNAL_CHANGE');
});

test('unknown Supabase project cannot inherit credentials of a registered project',async(t)=>{
  const {root,gate}=await harness(t);
  const r=await gate.decide({tool:'process.exec',meta,args:{
    executable:'supabase',args:['db','push','--project-ref','unregistered-project'],cwd:root
  }});
  assert.equal(r.result.reasonCode,'CLOUD_TARGET_UNVERIFIED');
});

test('GitHub known repository may accept normal PR workflow but unknown targets ask',async(t)=>{
  const {root,gate}=await harness(t);
  const allowed=await gate.decide({tool:'process.exec',meta,args:{
    executable:'gh',args:['pr','create','--repo','kkoly10/disposable-demo'],cwd:root
  }});
  assert.equal(allowed.result.decision,'ALLOW');
  const blocked=await gate.decide({tool:'process.exec',meta,args:{
    executable:'gh',args:['pr','create','--repo','kkoly10/production-project'],cwd:root
  }});
  assert.equal(blocked.result.reasonCode,'CLOUD_TARGET_UNVERIFIED');
});

test('read-only CLI identity and listing work without a registered project',async(t)=>{
  const {root,gate}=await harness(t);
  for(const [executable,args] of [['vercel',['whoami']],['supabase',['projects','list']],['gh',['--version']]]) {
    const r=await gate.decide({tool:'process.exec',meta,args:{executable,args,cwd:root}});
    assert.equal(r.result.decision,'ALLOW',executable);
  }
});

test('lookalike workspace path does not match trusted target',async(t)=>{
  const {root,gate}=await harness(t);
  const r=await gate.decide({tool:'process.exec',meta,args:{
    executable:'vercel',args:['env','add','X','development'],cwd:root+'-lookalike'
  }});
  assert.equal(r.result.reasonCode,'CLOUD_TARGET_UNVERIFIED');
});

test('Vercel project deletion cannot be hidden behind a read-only projects prefix',async(t)=>{
  const {root,gate}=await harness(t);
  const result=await gate.decide({tool:'process.exec',meta,args:{
    executable:'vercel',args:['projects','rm','prj_DISPOSABLE_DEV'],cwd:root
  }});
  assert.equal(result.manifest.impact,'destructive');
  assert.equal(result.result.reasonCode,'CLOUD_DESTRUCTIVE_ACTION');
});

test('Supabase project deletion is always an exceptional action, including dev',async(t)=>{
  const {root,gate}=await harness(t);
  const result=await gate.decide({tool:'process.exec',meta,args:{
    executable:'supabase',args:['projects','delete','--project-ref','dev-project-ref'],cwd:root
  }});
  assert.equal(result.result.reasonCode,'CLOUD_DESTRUCTIVE_ACTION');
});

test('GitHub repo deletion is never auto-approved merely because repo is known',async(t)=>{
  const {root,gate}=await harness(t);
  const result=await gate.decide({tool:'process.exec',meta,args:{
    executable:'gh',args:['repo','delete','--repo','kkoly10/disposable-demo'],cwd:root
  }});
  assert.equal(result.result.reasonCode,'CLOUD_DESTRUCTIVE_ACTION');
});

test('mutating commands are not treated as read-only by a list-like prefix',async(t)=>{
  const {root,gate}=await harness(t);
  const r=await gate.decide({tool:'process.exec',meta,args:{
    executable:'vercel',args:['projects','add','test-project'],cwd:root
  }});
  assert.notEqual(r.manifest.impact,'read');
});

test('the Supabase CLI must match a linked project when a workspace binding exists',async(t)=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-supabase-link-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.mkdir(path.join(root,'supabase/.temp'),{recursive:true});
  await fs.writeFile(path.join(root,'supabase/.temp/project-ref'),'prod-project-ref');
  const registry=new VerifiedTargetRegistry([{provider:'supabase',id:'dev-project-ref',workspaceRoot:root,environment:'development'}]);
  const gate=new ProfilePolicyGate({policyProfile:'personal_trusted_owner'},{ownerAuthority:owner,targetResolver:registry});
  const r=await gate.decide({tool:'process.exec',meta,args:{
    executable:'supabase',args:['db','push','--project-ref','dev-project-ref'],cwd:root
  }});
  assert.equal(r.result.reasonCode,'CLOUD_TARGET_UNVERIFIED');
});
