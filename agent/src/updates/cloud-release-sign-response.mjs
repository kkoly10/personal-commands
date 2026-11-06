import {verifyReleaseOffer} from './release-offer.mjs';
import {canonical} from './prototype-manifest.mjs';

const fail=()=>{throw Object.assign(Error('FLEET_CLOUD_SIGN_RESPONSE_INVALID'),{code:'FLEET_CLOUD_SIGN_RESPONSE_INVALID'});};

// The first device proves the signature can be used by that device. Exact
// manifest equality additionally prevents a signed response from broadening
// the audience, changing validity times, or substituting another artifact.
export function verifyCloudSigningResponse(value,plan,pinned){
 if(value?.prepared!==true||typeof value.digest!=='string'||!value.envelope||!Array.isArray(plan?.artifacts)||!plan.artifacts.length)fail();
 const expected={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:plan.releaseId,sourceCommit:plan.sourceCommit,
  sequence:plan.sequence,channel:plan.channel,accountId:plan.accountId,deviceIds:plan.deviceIds,
  issuedAt:plan.issuedAt,expiresAt:plan.expiresAt,protocolVersion:1,stateVersion:1,
  artifacts:plan.artifacts.map(a=>({platform:a.platform,arch:a.arch,format:a.format,url:a.url,
   bytes:a.bytes,sha256:a.sha256,treeDigest:a.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}))};
 for(const artifact of plan.artifacts){
  let accepted;try{accepted=verifyReleaseOffer(value.envelope,{...pinned,channel:plan.channel,deviceId:plan.deviceIds[0],platform:artifact.platform,arch:artifact.arch});}catch{fail();}
  if(accepted.digest!==value.digest||canonical(accepted.manifest)!==canonical(expected))fail();
 }
 return value.envelope;
}
