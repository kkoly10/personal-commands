import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {RuntimeBridge,currentRuntimeChild} from '../src/devices/runtime-bridge.mjs';
import {tempConfig} from './helpers.mjs';
import {DeviceAuthority} from '../src/device-authority.mjs';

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

test('exact historical unknown disposition preserves unknown rows and does not absorb new uncertainty',{skip:process.platform!=='darwin'},async t=>{
 const config=await tempConfig(),stateDir=path.join(config.__root,'dispatch');
 config.platform='darwin';await fs.mkdir(stateDir,{mode:0o700});
 const make=()=>new RuntimeBridge({config,stateDir,deviceToken:'owned-historical-fixture-token-12345',hosted:{},verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:'c'.repeat(64)})});
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const old=hash('owned-historical-request'),file=path.join(stateDir,old+'.json');
 const raw=JSON.stringify({version:1,jobSha256:old,dispatchSha256:'a'.repeat(64),generation:1,state:'unknown'});
 await fs.writeFile(file,raw,{mode:0o600});
 const disposition=[{name:old+'.json',sha256:hash(raw)}],bridges=[];
 t.after(async()=>{for(const b of bridges)b.controlWatcher?.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const boot=async options=>{const b=make();bridges.push(b);return b.init(options);};
 const ordinary=await boot();assert.equal(ordinary.unknownJobs.size,1);assert.equal(ordinary.historicalUnknownCount,0);
 const recovered=await boot({historicalUnknown:disposition});
 assert.equal(recovered.unknownJobs.size,0);assert.equal(recovered.historicalUnknownCount,1);
 assert.equal(await fs.readFile(file,'utf8'),raw);
 const fresh=hash('owned-new-unknown-request');
 await fs.writeFile(path.join(stateDir,fresh+'.json'),JSON.stringify({version:1,jobSha256:fresh,dispatchSha256:'a'.repeat(64),generation:2,state:'unknown'}),{mode:0o600});
 const restarted=await boot({historicalUnknown:disposition});
 assert.equal(restarted.historicalUnknownCount,1);assert.equal(restarted.unknownJobs.size,1);
 assert.equal(restarted.unknownJobs.has(fresh),true);assert.equal((await restarted.retire()).decision,'defer');
 await fs.writeFile(file,raw+'\n',{mode:0o600});
 await assert.rejects(boot({historicalUnknown:disposition}),{code:'RUNTIME_HISTORICAL_UNKNOWN_INVALID'});
 await fs.unlink(file);
 await assert.rejects(boot({historicalUnknown:disposition}),{code:'RUNTIME_HISTORICAL_UNKNOWN_INVALID'});
});


test('Mac recovery retains exact replay fence while an independent new native command executes',{skip:process.platform!=='darwin',timeout:15000},async t=>{
 const config=await tempConfig(),stateDir=path.join(config.__root,'dispatch'),custodyDirectory=path.join(config.__root,'custody');
 config.platform='darwin';await fs.mkdir(stateDir,{mode:0o700});await fs.mkdir(custodyDirectory,{mode:0o700});
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const ids=['owned-old-cloud-request','host:owned-old-local-request'],rows=[];
 for(const id of ids){
  const jobSha256=hash(id),name=jobSha256+'.json';
  const raw=JSON.stringify({version:1,jobSha256,dispatchSha256:'a'.repeat(64),generation:1,state:'unknown'});
  await fs.writeFile(path.join(stateDir,name),raw,{mode:0o600});rows.push({name,sha256:hash(raw),raw});
 }
 rows.sort((a,b)=>a.name.localeCompare(b.name));
 const authority=new DeviceAuthority(config);await authority.acquire();
 let bridge;
 t.after(async()=>{try{await bridge?.retire({shutdownOnly:true});}finally{bridge?.controlWatcher?.close();await authority.release();await fs.rm(config.__root,{recursive:true,force:true});}});
 bridge=await new RuntimeBridge({config,stateDir,custodyDirectory,deviceToken:'owned-historical-runtime-token-12345',hosted:{legacyOwnerPrincipal:null},
  authorityCustody:()=>authority,assertHostAuthority:()=>authority.assertHeld(),
  verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:'c'.repeat(64)})}).init({historicalUnknown:rows.map(({name,sha256})=>({name,sha256}))});
 assert.equal((await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease('owned-reviewed-test'))).decision,'activated');
 const principal='a'.repeat(64),invocation=requestId=>({clientId:'hub-'+principal,deviceJob:{requestId,deadline:Date.now()+10000,principal}});
 await assert.rejects(bridge.call('system.info',{},invocation(ids[0])),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});
 await assert.rejects(bridge.hostOperation({kind:'call',tool:'system.info',args:{}},{requestId:'owned-old-local-request',identity:{clientId:'owned',kind:'ai'}}),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});
 const target=path.join(config.__root,'owned-new-effect.txt');
 await bridge.call('filesystem.write',{path:target,content:'new independent effect',operationId:'owned-new-effect'},invocation('owned-new-cloud-request'));
 assert.equal(await fs.readFile(target,'utf8'),'new independent effect');
 for(const {name,raw} of rows)assert.equal(await fs.readFile(path.join(stateDir,name),'utf8'),raw);
 assert.equal(bridge.historicalUnknownCount,2);
 assert.equal((await bridge.retire()).decision,'retired');
});

test('interrupted dispatch replacement retains committed replay fence, reports residue and never promotes temporary result',async t=>{
 const {randomUUID}=await import('node:crypto');
 const {snapshotDispatchJournal}=await import('../src/devices/dispatch-journal.mjs');
 const config=await tempConfig(),stateDir=path.join(config.__root,'dispatch');await fs.mkdir(stateDir,{mode:0o700});
 const name=createHash('sha256').update('owned-replay-fence').digest('hex')+'.json',file=path.join(stateDir,name),temporary=file+'.'+randomUUID()+'.tmp';
 const row={version:1,jobSha256:name.slice(0,-5),dispatchSha256:'a'.repeat(64),generation:1,state:'intent'};
 const original=JSON.stringify(row),candidate=JSON.stringify({...row,state:'completed',resultSha256:'b'.repeat(64)});
 await fs.writeFile(file,original,{mode:0o600});await fs.writeFile(temporary,candidate,{mode:0o600});
 const bridge=new RuntimeBridge({config,stateDir,deviceToken:'owned-journal-fixture-token-123456789',verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:'c'.repeat(64)})});
 t.after(async()=>{bridge.controlWatcher?.close();await fs.rm(config.__root,{recursive:true,force:true});});
 await bridge.init();
 assert.equal(bridge.dispatchResidueCount,1);assert.equal(bridge.unknownJobs.has(row.jobSha256),true);
 assert.equal(bridge.deliveryUnknownJobs.size,0);assert.equal((await bridge.retire()).decision,'defer');
 const observed=await snapshotDispatchJournal(stateDir,r=>assert.equal(r.state,'intent'));
 assert.deepEqual(observed.dispatch,[{name,sha256:createHash('sha256').update(original).digest('hex'),bytes:Buffer.byteLength(original)}]);
 assert.equal(observed.dispatchResidues.length,1);assert.equal(observed.dispatchResidues[0].canonicalSha256,observed.dispatch[0].sha256);
 assert.equal(await fs.readFile(file,'utf8'),original);assert.equal(await fs.readFile(temporary,'utf8'),candidate);
 // An orphan cannot be ignored: its committed reservation/replay fence is missing.
 await fs.unlink(file);
 await assert.rejects(snapshotDispatchJournal(stateDir,()=>{}),{code:'RUNTIME_DISPATCH_STORE_INVALID'});
 await fs.writeFile(file,'{"torn', {mode:0o600});
 await assert.rejects(snapshotDispatchJournal(stateDir,()=>{}),{code:'RUNTIME_DISPATCH_STORE_INVALID'});
 await fs.writeFile(file,original,{mode:0o600});
 const invalid=path.join(stateDir,'unrecognized.tmp');await fs.writeFile(invalid,'',{mode:0o600});
 await assert.rejects(snapshotDispatchJournal(stateDir,()=>{}),{code:'RUNTIME_DISPATCH_STORE_INVALID'});
 await fs.unlink(invalid);
 await fs.unlink(temporary);await fs.link(file,temporary);
 await assert.rejects(snapshotDispatchJournal(stateDir,()=>{}),{code:'RUNTIME_DISPATCH_STORE_INVALID'});
});
