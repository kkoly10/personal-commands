import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tempConfig } from './helpers.mjs';
import { AgentRuntime } from '../src/runtime.mjs';
import { ProfilePolicyGate } from '../src/authorization/policy-gate.mjs';

test('runtime cannot enable owner Full from a profile string alone', async () => {
  const config = await tempConfig({
    mode: 'full', policyProfile: 'personal_trusted_owner',
    authorizationPolicyEnforced: true
  });
  const runtime = await new AgentRuntime(config).init();
  try {
    const output = path.join(config.__root, 'denied.txt');
    await assert.rejects(runtime.call('filesystem.write', {path:output, content:'x', operationId:'owner-unverified-runtime-1'}), error => {
      assert.equal(error.code, 'AUTHORIZATION_REQUIRED');
      assert.equal(error.details.reasonCode, 'OWNER_AUTHENTICATION_REQUIRED');
      return true;
    });
    assert.equal(await fs.stat(output).catch(() => null), null);
  } finally { runtime.close(); }
});

test('a runtime-provided verified authority allows ordinary local writes', async () => {
  const config = await tempConfig({
    mode: 'full', policyProfile: 'personal_trusted_owner',
    authorizationPolicyEnforced: true
  });
  const runtime = await new AgentRuntime(config, {
    ownerAuthority: { verifiedOwnerTrust: async () => true }
  }).init();
  try {
    const output = path.join(config.__root, 'allowed.txt');
    await runtime.call('filesystem.write', {path:output, content:'allowed', operationId:'owner-verified-runtime-1'});
    assert.equal(await fs.readFile(output,'utf8'),'allowed');
  } finally { runtime.close(); }
});

test('new profile policy blocks AI reads under a kill switch even when owner is trusted', async () => {
  const config = await tempConfig({
    mode:'full', policyProfile:'personal_trusted_owner',
    authorizationPolicyEnforced:true
  });
  const runtime = await new AgentRuntime(config, {
    ownerAuthority:{verifiedOwnerTrust:async()=>true}
  }).init();
  try {
    await fs.writeFile(config.killSwitchFile, 'STOP');
    await assert.rejects(runtime.call('filesystem.list', {path:config.__root}), error => {
      assert.equal(error.code, 'KILL_SWITCH_ACTIVE');
      return true;
    });
    const health = await runtime.call('system.health', {});
    assert.equal(health.killSwitchActive, true);
  } finally { runtime.close(); }
});

test('Private Human remains authoritative even with a verified Trusted Owner', async () => {
  const config = await tempConfig({mode:'full',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true});
  const runtime = await new AgentRuntime(config,{
    ownerAuthority:{verifiedOwnerTrust:async()=>true}
  }).init();
  try {
    const pairing = runtime.remoteSessions.createPairing({mode:'PRIVATE_HUMAN'});
    await runtime.remoteSessions.redeemPairing({pairingToken:pairing.pairingToken});
    await assert.rejects(runtime.call('filesystem.list',{path:config.__root}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
    const health = await runtime.call('system.health',{});
    assert.equal(typeof health.ok, 'boolean');
  } finally {runtime.close();}
});

test('target resolution is trusted-source-only and tool arguments cannot fake Development', async () => {
  const config = { policyProfile:'personal_trusted_owner' };
  const authority = { verifiedOwnerTrust:async()=>true };
  const tool = 'supabase.migration.apply';
  const meta = {capability:'cloud',sideEffect:true};
  const args = {project:'prod',environment:'development'};
  const without = new ProfilePolicyGate(config,{ownerAuthority:authority});
  const unknown = await without.decide({tool,meta,args});
  assert.equal(unknown.result.decision,'ASK');
  const withResolver = new ProfilePolicyGate(config,{
    ownerAuthority:authority,
    targetResolver:{
      resolve:async({args:claimed})=>({
        verifiedEnvironment:claimed.project==='prod'?'production':'development',
        targetVerified:true,verifiedExternalTarget:true,externalWrite:true
      })
    }
  });
  const result = await withResolver.decide({tool,meta,args});
  assert.equal(result.manifest.resource.environment,'production');
  assert.equal(result.result.reasonCode,'PRODUCTION_EXTERNAL_CHANGE');
});

test('the default runtime remains backward-compatible until owner native activation exists', async () => {
  const config=await tempConfig();
  const runtime=await new AgentRuntime(config).init();
  try{
    const pathName=path.join(config.__root,'legacy.txt');
    await runtime.call('filesystem.write',{path:pathName,content:'legacy',operationId:'legacy-runtime-write-1'});
    assert.equal(await fs.readFile(pathName,'utf8'),'legacy');
  } finally{runtime.close();}
});
