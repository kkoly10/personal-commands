import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {inventory,sha256,verifyRelease,ownerProfileEnvironment,healthMatches,switchWithRollback,currentManagedInstallRoot} from '../src/installation/release-kit.mjs';
import {readReleaseInfo} from '../src/installation/release-info.mjs';
import {tempConfig} from './helpers.mjs';

async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-release-test-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
async function seal(root){const files=await inventory(root);const m={schemaVersion:1,sourceCommit:'a'.repeat(40),treeDigest:sha256(JSON.stringify(files)),createdAt:'2026-10-15T00:00:00Z',files};await fs.writeFile(path.join(root,'RELEASE.json'),JSON.stringify(m));return m;}

test('release verification detects changed source bytes',async t=>{
 const root=await fixture(t);await fs.writeFile(path.join(root,'code.mjs'),'export const ok=true;');await seal(root);
 assert.equal((await verifyRelease(root)).sourceCommit,'a'.repeat(40));
 await fs.appendFile(path.join(root,'code.mjs'),'\n// changed');await assert.rejects(verifyRelease(root),e=>e.code==='RELEASE_CONTENT_DRIFT');
});

test('release verification rejects an unlisted new file',async t=>{
 const root=await fixture(t);await fs.writeFile(path.join(root,'code.mjs'),'fixture');await seal(root);
 await fs.writeFile(path.join(root,'extra.mjs'),'fixture');await assert.rejects(verifyRelease(root),e=>e.code==='RELEASE_CONTENT_DRIFT');
});

test('profile selection preserves unrelated options and still requires verified owner authority',()=>{
 const input='EDITOR=code\nAGENT_MODE=developer\nPOLICY_PROFILE=developer\n';
 const enabled=ownerProfileEnvironment(input,true);
 assert.match(enabled,/^EDITOR=code$/m);assert.match(enabled,/^AGENT_MODE=developer$/m);
 assert.match(enabled,/^POLICY_PROFILE=personal_trusted_owner$/m);
 const disabled=ownerProfileEnvironment(enabled,false);assert.match(disabled,/^POLICY_PROFILE=developer$/m);
 assert.equal((disabled.match(/^AGENT_MODE=/gm)||[]).length,1);
});

test('readiness rejects the old release and requires three matching responses',async()=>{
 let n=0;const fetchImpl=async()=>({ok:true,json:async()=>({ok:true,mode:'developer',release:{sourceCommit:++n<3?'old':'new'}})});
 const r=await healthMatches({url:'http://localhost',token:'test-fixture',sourceCommit:'new',mode:'developer',fetchImpl,attempts:6,delayMs:0});
 assert.equal(r.sourceCommit,'new');assert.equal(n,5);
});

test('a healthy but incorrect release does not pass readiness',async()=>{
 const fetchImpl=async()=>({ok:true,json:async()=>({ok:true,mode:'developer',release:{sourceCommit:'old'}})});
 await assert.rejects(healthMatches({url:'http://localhost',token:'test-fixture',sourceCommit:'new',fetchImpl,attempts:2,delayMs:0}),e=>e.code==='RELEASE_READINESS_FAILED');
});

test('failed verification invokes rollback and records recovery',async()=>{
 const phases=[];let restored=false;
 await assert.rejects(switchWithRollback({apply:async()=>{},verify:async()=>{throw Error('fixture');},rollback:async()=>{restored=true;},verifyRollback:async()=>{assert.equal(restored,true);},record:async x=>phases.push(x.phase)}),e=>e.code==='ROLLOUT_ROLLED_BACK');
 assert.deepEqual(phases,['applying','rolling_back','rolled_back']);
});

test('failure during rollback is reported as requiring recovery',async()=>{
 const phases=[];
 await assert.rejects(switchWithRollback({apply:async()=>{throw Error('fixture');},verify:async()=>{},rollback:async()=>{throw Error('fixture');},verifyRollback:async()=>{},record:async x=>phases.push(x.phase)}),e=>e.code==='ROLLOUT_RECOVERY_REQUIRED');
 assert.equal(phases.at(-1),'recovery_required');
});

test('successful switch never calls rollback',async()=>{
 const phases=[];const r=await switchWithRollback({apply:async()=>{},verify:async()=>({mode:'developer'}),rollback:async()=>{throw Error('unexpected');},verifyRollback:async()=>{},record:async x=>phases.push(x.phase)});
 assert.equal(r.ok,true);assert.deepEqual(phases,['applying','verified']);
});

test('source checkouts do not pretend to be installed releases',async t=>{
 const root=await fixture(t);assert.equal(await readReleaseInfo(root),null);
 await fs.writeFile(path.join(root,'RELEASE.json'),'{malformed');
 await assert.rejects(readReleaseInfo(root),e=>e.code==='RELEASE_METADATA_INVALID');
});

test('Finder metadata does not masquerade as application code drift',async t=>{
 const root=await fixture(t);await fs.writeFile(path.join(root,'code.mjs'),'fixture');await seal(root);
 await fs.writeFile(path.join(root,'.DS_Store'),'fixture metadata');assert.equal((await verifyRelease(root)).sourceCommit,'a'.repeat(40));
});

test('the native status code disables interaction and verifies with only the public key',async()=>{
 const trust=await fs.readFile(new URL('../native/OwnerTrust.swift',import.meta.url),'utf8');
 const verifier=await fs.readFile(new URL('../native/OwnerPublicVerifier.swift',import.meta.url),'utf8');
 assert.ok(verifier.includes('context.interactionNotAllowed = true'));
 assert.ok(verifier.includes('readPinnedPublicBytes()'));
 assert.ok(!verifier.includes('ownerKey(create: false'));
 assert.ok(trust.includes('ownerRecordStatus()'));
});

test('authorized UI input is not blocked merely by a legacy owner-control app name',async t=>{
 const {authorize}=await import('../src/policy.mjs');
 const config=await tempConfig({mode:'full',enableUiAutomation:true});t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
 await assert.doesNotReject(authorize(config, {capability:'ui',sideEffect:true},{expectedApp:'Personal Commands Owner',name:'Enable Trusted Owner'}));
});

test('transient bootstrap I/O failure gets only bounded same-operation retries',async()=>{
 const {bootstrapWithRetry}=await import('../src/installation/service-ops.mjs');
 let attempts=0,pauses=0;
 const result=await bootstrapWithRetry(async()=>{if(++attempts<3)throw Object.assign(Error('fixture'),{code:5});return 'started';},async()=>{pauses++;});
 assert.equal(result,'started');assert.equal(attempts,3);assert.equal(pauses,2);
});

test('bootstrap permission failure is not retried or converted to an elevation',async()=>{
 const {bootstrapWithRetry}=await import('../src/installation/service-ops.mjs');let attempts=0;
 await assert.rejects(bootstrapWithRetry(async()=>{attempts++;throw Object.assign(Error('fixture'),{code:1});},async()=>{}),e=>e.code==='SERVICE_START_EXIT_1');
 assert.equal(attempts,1);
});
