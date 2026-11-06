import test from 'node:test';
import assert from 'node:assert/strict';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
import {ProfilePolicyGate} from '../src/authorization/policy-gate.mjs';
const args={app:'DisposableApp',expectedPid:43210,action:'force_quit',force:true};
const meta={sideEffect:true,capability:'ui',risk:'full'};
const local={verifiedEnvironment:'local',targetVerified:true,verifiedExternalTarget:true};
const owner={verifiedOwnerTrust:async()=>true};
test('verified local app force-close is allowed through the shared owner gate',async()=>{
  let verified=0;
  const resolver=new VerifiedTargetRegistry([],{localAppVerifier:async actual=>{assert.equal(actual.expectedPid,43210);verified++;return local;}});
  const gate=new ProfilePolicyGate({mode:'full',policyProfile:'personal_trusted_owner'},{ownerAuthority:owner,targetResolver:resolver});
  const result=await gate.decide({tool:'app.recover',meta,args});
  assert.equal(result.result.decision,'ALLOW');
  assert.equal(result.manifest.resource.environment,'local');
  assert.equal(verified,1);
});
