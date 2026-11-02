import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {SupervisorStatusProjection,createSupervisorStatusPublisher} from '../src/companion/supervisor-status.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
import {runSupervisorBootstrap} from '../src/companion/supervisor-bootstrap.mjs';

const selection={deviceId:'08808a32-c2cc-40f3-b94b-f1efad99ea75',sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64)};
const body=(pid,extra={})=>({status:'connected',deviceId:selection.deviceId,processId:pid,updatedAt:new Date().toISOString(),control:{configuredMode:'developer',effectiveMode:'developer',selectionReason:'LOCAL_CONTROL_NOT_SELECTED',sourceCommit:selection.sourceCommit},...extra});
async function owned(t){const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-status-projection-')));await fs.chmod(root,0o700);t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
function child(pid){const c=new EventEmitter();c.pid=pid;c.connected=true;c.acks=[];c.send=(message,done)=>{c.acks.push(message);done?.();};return c;}
const message=(nonce,sequence,value,digest=selection.digest)=>({protocol:1,type:'supervisor-status',nonce,digest,sequence,body:value});

test('only a current private nonce/PID/device/generation can project a persisted monitor heartbeat',async t=>{
 const root=await owned(t),projection=new SupervisorStatusProjection({stateDir:root,monitorPid:43210}),c=child(12345),nonce='d'.repeat(64),binding=projection.bind({child:c,nonce,selection});
 const observed=body(c.pid,{updatedAt:new Date(Date.now()-2000).toISOString()});assert.equal(binding.accept(message(nonce,1,observed)),true);assert.equal(c.acks.length,0,'IPC acceptance is not a persistence ACK');await projection.serial;
 const file=path.join(root,'connection-status.json'),saved=JSON.parse(await fs.readFile(file,'utf8'));assert.equal(saved.processId,43210);assert.equal(saved.supervisor.processId,c.pid);assert.equal(saved.supervisor.sourceCommit,selection.sourceCommit);assert.equal(saved.updatedAt,observed.updatedAt);assert.equal(c.acks[0].persisted,true);
 const before=await fs.readFile(file,'utf8');
 for(const invalid of [message('e'.repeat(64),2,body(c.pid)),message(nonce,2,body(c.pid),'f'.repeat(64)),message(nonce,2,body(c.pid+1)),message(nonce,2,body(c.pid,{deviceId:'foreign'})),message(nonce,2,body(c.pid,{updatedAt:new Date(Date.now()-300000).toISOString()})),message(nonce,2,body(c.pid,{unexpectedAuthority:true})),message(nonce,1,body(c.pid))])assert.equal(binding.accept(invalid),false);
 await projection.serial;assert.equal(await fs.readFile(file,'utf8'),before);assert.equal(binding.accept(message(nonce,2,body(c.pid))),true);await projection.serial;
 const lastObserved=JSON.parse(await fs.readFile(file,'utf8')).updatedAt;await binding.retire();const retired=JSON.parse(await fs.readFile(file,'utf8'));assert.equal(retired.status,'reconnecting');assert.equal(retired.updatedAt,lastObserved);assert.equal(binding.accept(message(nonce,3,body(c.pid))),false);
});

test('an old queued write and child loss drain before B can publish, retaining the observed timestamp',async t=>{
 const root=await owned(t),projection=new SupervisorStatusProjection({stateDir:root,monitorPid:43210}),a=child(12345),nonceA='d'.repeat(64),bindingA=projection.bind({child:a,nonce:nonceA,selection});
 let enter,release;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r),rename=fs.rename.bind(fs);let first=true;
 t.mock.method(fs,'rename',async(...args)=>{if(first){first=false;enter();await gate;}return rename(...args);});
 const old=body(a.pid);bindingA.accept(message(nonceA,1,old));await entered;const retiring=bindingA.retire();release();await retiring;
 const loss=JSON.parse(await fs.readFile(path.join(root,'connection-status.json'),'utf8'));assert.equal(loss.status,'reconnecting');assert.equal(loss.updatedAt,old.updatedAt);
 const b=child(23456),nonceB='e'.repeat(64),next={...selection,sourceCommit:'d'.repeat(40),digest:'e'.repeat(64),treeDigest:'f'.repeat(64)},bindingB=projection.bind({child:b,nonce:nonceB,selection:next});
 assert.equal(bindingA.accept(message(nonceA,2,body(a.pid))),false);assert.equal(bindingB.accept(message(nonceA,100,body(b.pid),next.digest)),false);
 assert.equal(bindingB.accept(message(nonceB,1,body(b.pid),next.digest)),true);await projection.serial;
 const current=JSON.parse(await fs.readFile(path.join(root,'connection-status.json'),'utf8'));assert.equal(current.supervisor.processId,b.pid);assert.equal(current.supervisor.sourceCommit,next.sourceCommit);await bindingB.retire();
});

test('a lost projection ACK remains bounded telemetry failure and cannot discard an already-claimed job',async t=>{
 const root=await owned(t),channel=new EventEmitter();channel.connected=true;channel.send=(_message,done)=>done?.();
 const publisher=createSupervisorStatusPublisher({nonce:'d'.repeat(64),digest:selection.digest},{channel,timeoutMs:30});t.after(()=>publisher.close());
 let effects=0,receipts=0;const target=path.join(root,'once.txt'),worker=new DeviceWorker({config:{deviceId:selection.deviceId},stateDir:root,statusPublisher:publisher,runtime:{call:async()=>{effects++;await fs.writeFile(target,'once');return {ok:true};}},request:async(_config,url)=>url.includes('/poll?')?{job:{id:'owned-claimed-job',principal:'a'.repeat(64),deadline:Date.now()+5000,tool:'owned.write',args:{}}}:(receipts++,{ok:true})});
 await worker.once();assert.equal(await fs.readFile(target,'utf8'),'once');assert.equal(effects,1);assert.equal(receipts,1);assert.equal(worker.failedStatusWrites,1);await assert.rejects(fs.stat(path.join(root,'connection-status.json')),{code:'ENOENT'});
});

test('a transient Windows sharing failure retries the same observation before acknowledging persistence',async t=>{
 const root=await owned(t),projection=new SupervisorStatusProjection({stateDir:root,monitorPid:43210}),c=child(12345),nonce='d'.repeat(64),binding=projection.bind({child:c,nonce,selection}),rename=fs.rename.bind(fs);let attempts=0;
 t.mock.method(fs,'rename',async(...args)=>{attempts++;if(attempts===1)throw Object.assign(Error('owned sharing refusal'),{code:'EPERM'});return rename(...args);});
 const observed=body(c.pid,{updatedAt:new Date(Date.now()-1000).toISOString()});assert.equal(binding.accept(message(nonce,1,observed)),true);await projection.serial;
 assert.equal(attempts,2);assert.equal(c.acks.length,1);assert.equal(c.acks[0].persisted,true);assert.equal(JSON.parse(await fs.readFile(path.join(root,'connection-status.json'),'utf8')).updatedAt,observed.updatedAt);await binding.retire();
});

test('terminal 77/78 wins over an earlier valid handoff intent without verifying or launching a replacement',async()=>{
 for(const code of [77,78]){
  let launches=0;const result=await runSupervisorBootstrap({config:{},bootstrap:{},kind:'cloud',select:async()=>({...selection,entryPath:'owned-entry',nodePath:process.execPath}),verifyHandoff:()=>assert.fail('a terminal generation cannot authorize a replacement'),spawnChild:(_file,args)=>{launches++;const c=new EventEmitter();c.pid=12345;queueMicrotask(()=>{c.emit('message',{protocol:1,type:'supervisor-handoff',nonce:args[1],fromDigest:selection.digest,toDigest:'e'.repeat(64),requestId:'owned-terminal-intent'});c.emit('exit',code,null);});return c;}});
  assert.equal(result.exitCode,code);assert.equal(launches,1);assert.equal(result.handoffs,0);
 }
});
