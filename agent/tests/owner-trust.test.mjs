import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NativeOwnerTrustAuthority } from '../src/authorization/native-owner-authority.mjs';
import {localControlBuildVerified} from '../src/authorization/local-control-build.mjs';
import { effectiveAuthorizationConfig } from '../src/authorization/effective-config.mjs';
import { tempConfig } from './helpers.mjs';
import { AgentRuntime } from '../src/runtime.mjs';

const sha = x => createHash('sha256').update(x).digest('hex');
async function testHelperFixture(t, probe) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pc-owner-helper-fixture-'));
  t.after(async()=>fs.rm(root,{recursive:true,force:true}));
  await fs.mkdir(path.join(root,'bin')); await fs.mkdir(path.join(root,'native'));
  const source='synthetic-swift-source';
  const binary='synthetic-binary';
  await fs.writeFile(path.join(root,'native/OwnerTrust.swift'),source);
  await fs.writeFile(path.join(root,'bin/komlan-owner-trust'),binary);
  await fs.writeFile(path.join(root,'bin/owner-trust-build.json'),JSON.stringify({
    version:1,sourceSha256:sha(source),binarySha256:sha(binary)
  }));
  return {
    root,
    authority:new NativeOwnerTrustAuthority({platform:'darwin',rootDir:root,probe})
  };
}

test('the simple local control panel matches its locally built manifest',async()=>{
  if(process.platform!=='darwin')return;
  assert.equal(await localControlBuildVerified(),true);
});

test('helper drift fails closed before its status result is trusted',async(t)=>{
  let called=0;
  const fixture=await testHelperFixture(t,(exe,args,opt,cb)=>{
    called++;
    cb(null,JSON.stringify({active:true,persistent:true,profile:'personal_trusted_owner'}),'');
  });
  assert.equal(await fixture.authority.verifiedOwnerTrust(),true);
  await fs.appendFile(path.join(fixture.root,'bin/komlan-owner-trust'),'tampered');
  const status=await fixture.authority.status();
  assert.equal(status.active,false);
  assert.equal(status.reasonCode,'OWNER_HELPER_UNVERIFIED');
  assert.equal(called,1);
});

test('native status rejects malformed or merely claimed owner proof',async(t)=>{
  const fixture=await testHelperFixture(t,(exe,args,opt,cb)=>cb(null,'{"active":true,"profile":"developer","persistent":true}',''));
  assert.equal(await fixture.authority.verifiedOwnerTrust(),false);
  const bad=await testHelperFixture(t,(exe,args,opt,cb)=>cb(null,'garbage',''));
  assert.equal((await bad.authority.status()).reasonCode,'OWNER_HELPER_UNAVAILABLE');
});

test('unverified owner profile cannot elevate developer mode or add cloud CLIs',async()=>{
  const c=await tempConfig({mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  const x=await effectiveAuthorizationConfig(c,{verifiedOwnerTrust:async()=>false});
  assert.equal(x.mode,'developer');
  assert.equal(x.allowGitPush,false);
  assert.equal(x.allowedExecutables.has('vercel'),false);
});

test('verified persistent owner grants routine full-stack tools, never catastrophic privileges',async()=>{
  const c=await tempConfig({mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  const x=await effectiveAuthorizationConfig(c,{verifiedOwnerTrust:async()=>true});
  assert.equal(x.mode,'full');
  for(const cli of ['git','npm','npx','node','vercel','supabase','gh'])assert.equal(x.allowedExecutables.has(cli),true);
  assert.equal(x.enableHostShell,true);
  assert.equal(x.allowGitPush,true);
  assert.equal(x.allowMailSend,true);
  assert.equal(x.allowCatastrophic,false);
  assert.equal(x.allowUnsignedApps,false);
  assert.equal(x.enableAppleScript,false);
});

test('explicit Observe mode wins over a remembered owner trust record',async()=>{
  const c=await tempConfig({mode:'observe',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  assert.equal((await effectiveAuthorizationConfig(c,{verifiedOwnerTrust:async()=>true})).mode,'observe');
});

test('policy enforcement defaults off until native activation and migration',async()=>{
  const c=await tempConfig({mode:'developer',policyProfile:'personal_trusted_owner'});
  const x=await effectiveAuthorizationConfig(c,{verifiedOwnerTrust:async()=>true});
  assert.equal(x,c);
});

test('runtime health reports effective mode when verified-owner enforcement is active',async()=>{
  const c=await tempConfig({mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  const r=await new AgentRuntime(c,{ownerAuthority:{verifiedOwnerTrust:async()=>true}}).init();
  try{
    const health=await r.call('system.health',{});
    assert.equal(health.mode,'full');
    assert.equal(health.configuredMode,'developer');
    assert.equal(health.ownerTrustActive,true);
    const policy=await r.call('policy.status',{});
    assert.equal(policy.allowGitPush,true);
    assert.equal(policy.allowMailSend,true);
    assert.equal(policy.allowCatastrophic,false);
  }finally{r.close();}
});

test('an untrusted owner profile cannot execute raw terminal commands',async()=>{
  const c=await tempConfig({mode:'full',enableHostShell:true,policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  const r=await new AgentRuntime(c,{ownerAuthority:{verifiedOwnerTrust:async()=>false}}).init();
  try {
    await assert.rejects(r.call('terminal.exec',{command:'pwd',cwd:c.__root}),e=>e.code==='FULL_MODE_REQUIRED');
  }finally{r.close();}
});
