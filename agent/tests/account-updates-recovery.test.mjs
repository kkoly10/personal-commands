import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PrototypeUpdateSupervisor} from '../src/updates/prototype-supervisor.mjs';
import {rig,fixtureChannel,makeRoot,effects,until} from './fixtures/account-update-fixture.mjs';

for(const mode of ['before-selection','after-selection','effect-receipt'])test('actual isolated coordinator crash: '+mode,{timeout:15000},async t=>{
 const channel=await fixtureChannel(),root=await makeRoot();t.after(async()=>{await channel.close();await fs.rm(root,{recursive:true,force:true});});
 const child=fork(fileURLToPath(new URL('./fixtures/account-update-crash.mjs',import.meta.url)),[],{execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});child.stdout.resume();child.stderr.resume();
 const messages=[];child.on('message',m=>messages.push(m));const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));});
 child.send({mode,root,origin:channel.origin,publicKey:channel.publicKey.export({format:'der',type:'spki'}).toString('base64'),first:channel.offer('v1',1),second:channel.offer('v2',2)});
 const end=await exited;assert.equal(end.code,mode==='effect-receipt'?78:77);assert.equal(end.signal,null);const injected=messages.find(m=>m.faultInjected);assert(injected);assert(!messages.some(m=>m.error));
 // Every PID here was returned by this disposable child, never an installed
 // service PID. Observe its normal IPC-disconnect cleanup; do not kill it.
 for(const pid of injected.workerPids)await until(()=>{try{process.kill(pid,0);return false;}catch{return true;}},'fixture grandchild natural exit');
 const before=await effects(root);assert.equal(before.length,1);const disk=JSON.parse(await fs.readFile(path.join(root,'coordinator.json'),'utf8'));
 const s=await new PrototypeUpdateSupervisor({root,keys:channel.keys,origin:channel.origin,accountId:'fixture-account',deviceId:'fixture-device',capabilities:['commands','receipts','browser-media'],autoActivate:false}).init();
 try{
  if(mode==='effect-receipt'){
   assert.equal(disk.receipts['crash-after-effect'].status,'intent');await assert.rejects(s.submit('crash-after-effect',{marker:'once-before-lost-receipt'}),{code:'OPERATION_OUTCOME_UNKNOWN'});assert(s.status().blockers.includes('unknown-effect'));
  }else{
   assert(disk.transaction);assert.equal(s.status().phase,'recovery_required');assert.equal(s.status().activeRelease,mode==='before-selection'?'v1':'v2');await assert.rejects(s.submit('during-recovery',{marker:'must-wait'}),{code:'UPDATE_ADMISSION_PAUSED'});
   await s.reconcile();assert.equal(s.status().gateClosed,false);const replay=await s.submit('completed-before-crash',{marker:'completed'});assert.equal(replay.replayed,true);assert.equal(replay.version,'v1');
   const result=await s.submit('after-reconciliation',{marker:'resumed'});assert.equal(result.version,mode==='before-selection'?'v1':'v2');
  }
  const observed=await effects(root);assert.equal(observed.filter(x=>x.operationId===before[0].operationId).length,1);
 }finally{await s.close();}
});

test('a newer offer that fails download cannot accidentally activate a superseded older stage',async t=>{
 const {supervisor:s,channel}=await rig(t);await s.receive(channel.offer('v2',2));channel.faults.unavailable=true;await assert.rejects(s.receive(channel.offer('v3',3)),{code:'UPDATE_DOWNLOAD_FAILED'});assert.equal(s.status().staged,false);await s.activate();assert.equal(s.current.version,'v1');channel.faults.unavailable=false;
});

test('a corrupt coordinator journal fails closed and releases its isolated mutex',async t=>{
 const setup=await rig(t);await setup.close();const file=path.join(setup.root,'coordinator.json'),original=await fs.readFile(file);await fs.writeFile(file,'{invalid');const options={...setup.supervisor.options};await assert.rejects(new PrototypeUpdateSupervisor(options).init());await fs.writeFile(file,original);const s=await new PrototypeUpdateSupervisor(options).init();await s.close();
});

test('receiving duplicate concurrent offers does not start competing active workers',async t=>{
 const {supervisor:s,channel}=await rig(t);const envelope=channel.offer('v2',2);await Promise.all([s.receive(envelope),s.receive(envelope)]);await Promise.all([s.activate(),s.activate()]);assert.equal(s.current.version,'v2');assert.equal(s.journal.generation,2);assert.equal(s.events.filter(e=>e.event==='activated'&&e.release==='v2').length,1);
});
