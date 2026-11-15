import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {WindowsMaintenance,writeMaintenanceLease} from '../src/platform/windows-maintenance.mjs';
import {shellInvocation} from '../src/platform/contracts.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-maintenance-lease-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const id='a'.repeat(64),file=path.join(root,'lease.json');
 const original=JSON.stringify({version:1,id,expiresAt:Date.now()+5000});
 await fs.writeFile(file,original);return {root,id,file,original};
}

async function holdWithoutDeleteSharing(t,file,milliseconds){
 const hold=milliseconds===null?"$null=[Console]::In.ReadLine()":`Start-Sleep -Milliseconds ${milliseconds}`;
 const script=`$ErrorActionPreference='Stop';$h=[IO.File]::Open('${file.replaceAll("'","''")}',[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);try{[Console]::Out.WriteLine('LOCKED');[Console]::Out.Flush();${hold}}finally{$h.Dispose()}`;
 const child=spawn(shellInvocation('','win32').executable,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
 child.stdin.on('error',()=>{});
 let stderr='';child.stderr.on('data',b=>{stderr+=b;});
 const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));});
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();await exited;});
 await new Promise((resolve,reject)=>{
  let text='';const timer=setTimeout(()=>reject(Error('fixture lock unavailable: '+stderr)),8000);
  const done=()=>{clearTimeout(timer);child.stdout.off('data',onData);child.off('exit',onExit);};
  const onData=b=>{text+=b;if(text.includes('LOCKED')){done();resolve();}};
  const onExit=()=>{done();reject(Error('fixture exited before acquiring lock: '+stderr));};
  child.stdout.on('data',onData);child.once('exit',onExit);
 });
 return {child,exited};
}

test('native transient Windows lease sharing does not cancel an authorized renewal',{skip:process.platform!=='win32'},async t=>{
 const {root,id,file}=await fixture(t);await holdWithoutDeleteSharing(t,file,200);
 await WindowsMaintenance.prototype.writeLease.call({},root,id);
 const actual=JSON.parse(await fs.readFile(file,'utf8'));
 assert.equal(actual.version,1);assert.equal(actual.id,id);assert(actual.expiresAt>Date.now());
 assert.deepEqual((await fs.readdir(root)).sort(),['lease.json']);
});

test('native persistent Windows lease sharing fails without deleting the previous lease',{skip:process.platform!=='win32'},async t=>{
 const {root,id,file,original}=await fixture(t);const held=await holdWithoutDeleteSharing(t,file,null);
 await assert.rejects(WindowsMaintenance.prototype.writeLease.call({},root,id),e=>['EPERM','EACCES','EBUSY'].includes(e.code));
 assert.equal(await fs.readFile(file,'utf8'),original);
 assert.deepEqual((await fs.readdir(root)).sort(),['lease.json']);held.child.stdin.end('\n');assert.equal((await held.exited).code,0);
});

test('a transient denial retries the same complete lease without changing its original expiry',async t=>{
 const {root,id,file,original}=await fixture(t);let attempts=0;const waits=[];const time=Date.now();
 const io={...fs,rename:async(...args)=>{
  if(++attempts<3){assert.equal(await fs.readFile(file,'utf8'),original);throw Object.assign(Error('sharing'),{code:'EPERM'});}
  assert.equal(JSON.parse(await fs.readFile(args[0],'utf8')).expiresAt,time+5000);return fs.rename(...args);
 }};
 await writeMaintenanceLease(root,id,{io,now:()=>time,wait:async ms=>{waits.push(ms);}});
 assert.equal(attempts,3);assert.deepEqual(waits,[50,100]);assert.equal(JSON.parse(await fs.readFile(file,'utf8')).expiresAt,time+5000);
 assert.deepEqual(await fs.readdir(root),['lease.json']);
});

for(const code of ['EPERM','EACCES','EBUSY'])test(`permanent ${code} exhausts only bounded replacement retries and preserves the old lease`,async t=>{
 const {root,id,file,original}=await fixture(t);let attempts=0,waits=0;
 const io={...fs,rename:async()=>{attempts++;throw Object.assign(Error('denied'),{code});}};
 await assert.rejects(writeMaintenanceLease(root,id,{io,wait:async()=>{waits++;}}),{code});
 assert.equal(attempts,8);assert.equal(waits,7);assert.equal(await fs.readFile(file,'utf8'),original);assert.deepEqual(await fs.readdir(root),['lease.json']);
});

test('lease diagnostics identify the failed primitive without exposing filesystem paths',async t=>{
 const {root,id}=await fixture(t);
 await assert.rejects(writeMaintenanceLease(root,id,{wait:async()=>{},io:{...fs,rename:async()=>{throw Object.assign(Error('private filesystem path'),{code:'EPERM'});}}}),error=>{
  assert.equal(error.code,'EPERM');assert.deepEqual(error.details,{leaseStage:'rename',leaseAttempts:8});assert(!JSON.stringify(error).includes('private'));return true;
 });
});

test('an actual monitor cancellation retains bounded lease diagnostics without certifying an OS effect',async t=>{
 const {root}=await fixture(t),host=path.join(root,'fixture-host');await fs.writeFile(host,'not executed');
 const manager=new WindowsMaintenance({stateDir:root,platform:'win32'},{hostPath:host,probe:async()=>({elevated:true,subjectPid:process.pid,subjectStartTicks:'123456789012345'}),launch:()=>({pid:null})});
 clearInterval(manager.monitor);t.after(()=>manager.close());
 const context={ownerClientId:'lease-monitor-fixture-owner',assertActive:async()=>{}},request={operationId:'lease-monitor-diagnostic-001',plan:'probe'};
 await manager.run(request,context);
 manager.writeLease=(r,i,check)=>writeMaintenanceLease(r,i,{check,wait:async()=>{},io:{...fs,rename:async()=>{throw Object.assign(Error('private details'),{code:'EPERM'});}}});
 await manager.renewLeases();const result=await manager.status(request,context);
 assert.equal(result.state,'submitted');assert.equal(result.requestedOutcomeVerified,false);
 assert.equal(result.localMonitorObservation.authoritative,false);assert.equal(result.localMonitorObservation.reasonCode,'EPERM');
 assert.equal(result.localMonitorObservation.leaseStage,'rename');assert.equal(result.localMonitorObservation.leaseAttempts,8);assert(!JSON.stringify(result).includes('private details'));
 const task=manager.root(manager.key(request.operationId,context));assert.equal(await fs.readFile(path.join(task,'cancel'),'utf8'),'cancelled');
});

test('non-sharing failures are not retried or turned into successful authority',async t=>{
 const {root,id,file,original}=await fixture(t);let attempts=0,waits=0;
 const io={...fs,rename:async()=>{attempts++;throw Object.assign(Error('disk'),{code:'ENOSPC'});}};
 await assert.rejects(writeMaintenanceLease(root,id,{io,wait:async()=>{waits++;}}),{code:'ENOSPC'});
 assert.equal(attempts,1);assert.equal(waits,0);assert.equal(await fs.readFile(file,'utf8'),original);assert.deepEqual(await fs.readdir(root),['lease.json']);
});

test('partial temporary writes are cleaned without modifying the current lease',async t=>{
 const {root,id,file,original}=await fixture(t);
 const io={...fs,open:async(...args)=>{const handle=await fs.open(...args);return {writeFile:async()=>{await handle.writeFile('{partial');throw Object.assign(Error('disk'),{code:'EIO'});},sync:()=>handle.sync(),close:()=>handle.close()};}};
 await assert.rejects(writeMaintenanceLease(root,id,{io}),{code:'EIO'});
 assert.equal(await fs.readFile(file,'utf8'),original);assert.deepEqual(await fs.readdir(root),['lease.json']);
});

for(const code of ['KILL_SWITCH_ACTIVE','PRIVATE_HUMAN_ACTIVE','CLIENT_REVOKED','AGENT_CLOSED'])test(`${code} during a retry stops renewal before a later replacement`,async t=>{
 const {root,id,file,original}=await fixture(t);let attempts=0,revoked=false;
 const io={...fs,rename:async()=>{attempts++;throw Object.assign(Error('sharing'),{code:'EPERM'});}};
 await assert.rejects(writeMaintenanceLease(root,id,{io,wait:async()=>{revoked=true;},check:async()=>{if(revoked)throw Object.assign(Error('stop'),{code});}}),{code});
 assert.equal(attempts,1);assert.equal(await fs.readFile(file,'utf8'),original);assert.deepEqual(await fs.readdir(root),['lease.json']);
});

test('an expired pending snapshot is never published by extending its lease',async t=>{
 const {root,id,file,original}=await fixture(t);let now=Date.now(),attempts=0;
 const io={...fs,rename:async()=>{attempts++;throw Object.assign(Error('sharing'),{code:'EPERM'});}};
 await assert.rejects(writeMaintenanceLease(root,id,{io,now:()=>now,wait:async()=>{now+=6000;}}),{code:'MAINTENANCE_AUTHORITY_LEASE_EXPIRED'});
 assert.equal(attempts,1);assert.equal(await fs.readFile(file,'utf8'),original);assert.deepEqual(await fs.readdir(root),['lease.json']);
});

for(const permanent of [false,true])test(`the actual renewal monitor ${permanent?'cancels a persistent denial':'preserves an active task after transient sharing'}`,async t=>{
 const {root,id,file,original}=await fixture(t);let attempts=0,cancellations=0;
 const manager=new WindowsMaintenance({stateDir:root});clearInterval(manager.monitor);t.after(()=>manager.close());
 manager.active.set(id,{root,resultRoot:root,check:async()=>{},cancel:()=>{cancellations++;}});
 manager.writeLease=(r,i,check)=>writeMaintenanceLease(r,i,{check,wait:async()=>{},io:{...fs,rename:async(...args)=>{if(permanent||++attempts===1)throw Object.assign(Error('sharing'),{code:'EPERM'});return fs.rename(...args);}}});
 await manager.renewLeases();
 assert.equal(cancellations,permanent?1:0);assert.equal(manager.active.size,permanent?0:1);
 if(permanent)assert.equal(await fs.readFile(file,'utf8'),original);else assert.equal(JSON.parse(await fs.readFile(file,'utf8')).id,id);
 assert.deepEqual(await fs.readdir(root),['lease.json']);
});

test('a known failure before durable dispatch is not left submitted forever or blindly replayed',async t=>{
 const {root}=await fixture(t),host=path.join(root,'fixture-host');await fs.writeFile(host,'not executed');let launches=0;
 const manager=new WindowsMaintenance({stateDir:root,platform:'win32'},{hostPath:host,probe:async()=>({elevated:true,subjectPid:process.pid,subjectStartTicks:'123456789012345'}),launch:()=>{launches++;return {pid:null};}});
 clearInterval(manager.monitor);t.after(()=>manager.close());
 const context={ownerClientId:'prepare-fixture-owner',assertActive:async()=>{}},request={operationId:'lease-prepare-failed-001',plan:'probe'};
 manager.writeLease=async()=>{throw Object.assign(Error('sharing'),{code:'EPERM'});};
 await assert.rejects(manager.run(request,context),{code:'EPERM'});
 const result=await manager.status(request,context);assert.equal(result.state,'failed');assert.equal(result.effectOutcome,'not_dispatched');assert.equal(result.requestedOutcomeVerified,false);
 const replay=await manager.run(request,context);assert.equal(replay.state,'failed');assert.equal(replay.idempotentReplay,true);assert.equal(launches,0);
 const task=manager.root(manager.key(request.operationId,context));assert.equal(await fs.stat(path.join(task,'dispatch.json')).catch(()=>null),null);
});

test('an uncertain reply after durable dispatch is never described as not dispatched',async t=>{
 const {root}=await fixture(t),host=path.join(root,'fixture-host');await fs.writeFile(host,'not executed');let launches=0;
 const manager=new WindowsMaintenance({stateDir:root,platform:'win32'},{hostPath:host,probe:async()=>({elevated:true,subjectPid:process.pid,subjectStartTicks:'123456789012345'}),launch:()=>{launches++;throw Error('ACK unavailable');}});
 clearInterval(manager.monitor);t.after(()=>manager.close());
 const context={ownerClientId:'ack-fixture-owner',assertActive:async()=>{}},request={operationId:'lease-dispatch-uncertain-001',plan:'probe'};
 await assert.rejects(manager.run(request,context),/ACK unavailable/);
 const result=await manager.status(request,context);assert.equal(result.state,'submitted');assert.equal(result.effectOutcome,'unconfirmed');
 assert.equal((await manager.run(request,context)).idempotentReplay,true);assert.equal(launches,1);
});
