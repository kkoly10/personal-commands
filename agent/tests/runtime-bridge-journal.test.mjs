import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {RuntimeBridge,currentRuntimeChild} from '../src/devices/runtime-bridge.mjs';
import {tempConfig} from './helpers.mjs';

test('streaming dispatch recovery preserves more than 10000 completed tombstones without a lifetime startup cliff',async t=>{
  const config=await tempConfig(),stateDir=path.join(config.__root,'dispatch');await fs.mkdir(stateDir,{mode:0o700});
  let bridge;t.after(async()=>{bridge?.controlWatcher?.close();await fs.rm(config.__root,{recursive:true,force:true});});
  for(let start=0;start<10001;start+=128)await Promise.all(Array.from({length:Math.min(128,10001-start)},async(_,offset)=>{
    const jobSha256=createHash('sha256').update(String(start+offset)).digest('hex');
    await fs.writeFile(path.join(stateDir,jobSha256+'.json'),JSON.stringify({version:1,jobSha256,dispatchSha256:'a'.repeat(64),generation:1,state:'completed',resultSha256:'b'.repeat(64)}),{mode:0o600});
  }));
  bridge=await new RuntimeBridge({config,stateDir,deviceToken:'isolated-journal-fixture-token-12345',verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:'c'.repeat(64)})}).init();
  assert.equal(bridge.unavailable,false);assert.equal(bridge.unknownJobs.size,0);assert.equal((await fs.readdir(stateDir)).length,10001);
});

test('cold hosted journal separates terminal cloud delivery uncertainty from an unknown runtime outcome',async t=>{
  const config=await tempConfig(),stateDir=path.join(config.__root,'dispatch');await fs.mkdir(stateDir,{mode:0o700});
  let bridge;t.after(async()=>{bridge?.controlWatcher?.close();await fs.rm(config.__root,{recursive:true,force:true});});
  for(const [requestId,state,resultSha256] of [
    ['cloud-result-ack-lost','unknown','b'.repeat(64)],
    ['cloud-result-upload-interrupted','awaiting_delivery','c'.repeat(64)],
    ['runtime-response-lost','unknown',undefined]
  ]){
    const jobSha256=createHash('sha256').update(requestId).digest('hex');
    await fs.writeFile(path.join(stateDir,jobSha256+'.json'),JSON.stringify({version:1,jobSha256,dispatchSha256:'a'.repeat(64),generation:1,state,...(resultSha256?{resultSha256}:{})}),{mode:0o600});
  }
  bridge=await new RuntimeBridge({config,stateDir,deviceToken:'isolated-journal-fixture-token-12345',hosted:{},verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:'c'.repeat(64)})}).init();
  assert.equal(bridge.deliveryUnknownJobs.size,2);
  assert.equal(bridge.unknownJobs.size,1);
  assert.equal(bridge.unavailable,false);
});
