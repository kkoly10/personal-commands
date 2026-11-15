import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {verifyCloudSigningResponse} from '../src/updates/cloud-release-sign-response.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const now=Date.now();
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const pinned={keys:new Map([['fixture',publicKey]]),accountId:'a'.repeat(64),artifactOrigins:['https://example.test']};
const plan={releaseId:'targeted-v1-fixture',sourceCommit:'b'.repeat(40),sequence:6,channel:'owner-development',
 accountId:pinned.accountId,deviceIds:[randomUUID()],issuedAt:now,expiresAt:now+3600000,
 artifacts:[{platform:'darwin',arch:'arm64',format:'tar.gz',url:'https://example.test/mac.tar.gz',bytes:100,sha256:'c'.repeat(64),treeDigest:'d'.repeat(64)},
  {platform:'win32',arch:'x64',format:'tar.gz',url:'https://example.test/win.tar.gz',bytes:200,sha256:'e'.repeat(64),treeDigest:'f'.repeat(64)}]};
const manifest=()=>({schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:plan.releaseId,sourceCommit:plan.sourceCommit,
 sequence:plan.sequence,channel:plan.channel,accountId:plan.accountId,deviceIds:[...plan.deviceIds],issuedAt:plan.issuedAt,
 expiresAt:plan.expiresAt,protocolVersion:1,stateVersion:1,artifacts:plan.artifacts.map(a=>({...a,entrypoint:'src/devices/runtime-child.mjs'}))});
const response=body=>{const envelope=signReleaseOffer(body,{keyId:'fixture',privateKey});return {prepared:true,digest:sha(Buffer.from(envelope.payload,'base64')),envelope};};

test('local preparation accepts only the exact signed cloud manifest',()=>{
 const good=response(manifest());assert.deepEqual(verifyCloudSigningResponse(good,plan,pinned),good.envelope);
 for(const changed of [
  body=>{body.deviceIds.push(randomUUID());},
  body=>{body.issuedAt-=1000;},
  body=>{body.expiresAt+=1000;},
  body=>{body.artifacts[0].bytes++;},
  body=>{body.artifacts.reverse();}
 ]){const body=manifest();changed(body);assert.throws(()=>verifyCloudSigningResponse(response(body),plan,pinned),{code:'FLEET_CLOUD_SIGN_RESPONSE_INVALID'});}
});
