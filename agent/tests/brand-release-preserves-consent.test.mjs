import test from 'node:test';
import assert from 'node:assert/strict';
import {expectedModeAcrossUpdate} from '../src/installation/release-kit.mjs';

const full={
 ok:true,mode:'full',ownerTrustActive:true,
 authorizationBasis:'local_user_consent',
 release:{sourceCommit:'a'.repeat(40)}
};
const dev={ok:true,mode:'developer',ownerTrustActive:false,authorizationBasis:'restricted'};
const fullCandidate={mode:'developer',policyProfile:'personal_trusted_owner',
 authorizationPolicyEnforced:true};
const restrictedCandidate={mode:'developer',policyProfile:'developer',authorizationPolicyEnforced:false};

test('new brand release preserves human-selected Full without asking again',()=>{
 assert.equal(expectedModeAcrossUpdate(full,fullCandidate),'full');
});
test('ordinary restricted deployment stays restricted',()=>{
 assert.equal(expectedModeAcrossUpdate(dev,restrictedCandidate),'developer');
});
test('update refuses to silently elevate a restricted user',()=>{
 assert.throws(()=>expectedModeAcrossUpdate(dev,fullCandidate),e=>e.code==='UPDATE_WOULD_ENABLE_FULL_UNEXPECTEDLY');
});
test('update refuses to silently disable selected Full',()=>{
 assert.throws(()=>expectedModeAcrossUpdate(full,restrictedCandidate),e=>e.code==='FULL_CONTROL_PERSISTENCE_MISMATCH');
});
test('a forged config profile cannot stand in for actual verified local choice',()=>{
 assert.throws(()=>expectedModeAcrossUpdate({...full,ownerTrustActive:false},fullCandidate),e=>e.code==='FULL_CONTROL_PERSISTENCE_MISMATCH');
 assert.throws(()=>expectedModeAcrossUpdate({...full,authorizationBasis:'legacy_configuration'},fullCandidate),e=>e.code==='FULL_CONTROL_PERSISTENCE_MISMATCH');
});
test('candidate mode cannot start already elevated in its base configuration',()=>{
 assert.throws(()=>expectedModeAcrossUpdate(dev,{...restrictedCandidate,mode:'full'}),e=>e.code==='CANDIDATE_BASE_MODE_INVALID');
});
