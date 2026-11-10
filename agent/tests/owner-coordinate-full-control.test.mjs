import test from 'node:test';
import assert from 'node:assert/strict';
import {effectiveAuthorizationConfig} from '../src/authorization/effective-config.mjs';

const owner={verifiedOwnerTrust:async()=>true};
const revoked={verifiedOwnerTrust:async()=>false};
function base(overrides={}){
 return {mode:'developer',policyProfile:'personal_trusted_owner',
   authorizationPolicyEnforced:true,controlBasis:'local_user_consent',
   allowedExecutables:new Set(['git']),allowCoordinateClicks:false,
   enableUiAutomation:true,allowUnlistedExecutables:false,...overrides};
}

test('verified owner Full enables coordinate clicks without a second local env edit',async()=>{
 const configured=base();
 const policy=await effectiveAuthorizationConfig(configured,owner);
 assert.equal(policy.mode,'full');
 assert.equal(policy.allowCoordinateClicks,true);
 assert.equal(policy.enableUiAutomation,true);
 assert.equal(configured.allowCoordinateClicks,false,'original startup config must not be modified');
});

test('owner Full revocation immediately removes the inherited coordinate grant',async()=>{
 const configured=base();
 assert.equal((await effectiveAuthorizationConfig(configured,owner)).allowCoordinateClicks,true);
 const policy=await effectiveAuthorizationConfig(configured,revoked);
 assert.equal(policy.mode,'developer');
 assert.equal(policy.allowCoordinateClicks,false);
});

test('observe, untrusted profile, or unenforced policy never auto-enables clicking',async()=>{
 for(const override of [
   {mode:'observe'},
   {policyProfile:'commercial_guarded'},
   {authorizationPolicyEnforced:false},
   {policyProfile:'developer'}
 ]){
   const result=await effectiveAuthorizationConfig(base(override),owner);
   assert.equal(result.allowCoordinateClicks,false,JSON.stringify(override));
 }
});

test('Full coordinate grant never changes exceptional safety limits',async()=>{
 const configured=base({allowCatastrophic:false,allowUnsignedApps:false});
 const policy=await effectiveAuthorizationConfig(configured,owner);
 assert.equal(policy.allowCatastrophic,false);
 assert.equal(policy.allowUnsignedApps,false);
});

test('existing explicit Restricted coordinate policy is preserved without new blockers',async()=>{
 const configured=base({authorizationPolicyEnforced:false,allowCoordinateClicks:true});
 const policy=await effectiveAuthorizationConfig(configured,revoked);
 assert.equal(policy.allowCoordinateClicks,true);
});
