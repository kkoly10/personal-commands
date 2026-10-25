import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {readMaintenanceReceipt,WindowsMaintenance} from '../src/platform/windows-maintenance.mjs';import {tempConfig} from './helpers.mjs';
async function receipt(t,text='{"version":1,"state":"running"}'){
 const config=await tempConfig();t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));const file=path.join(config.__root,'receipt.json');await fs.writeFile(file,text);return {config,file};
}
test('a transient Windows sharing denial retries only the receipt read',async t=>{
 const {file}=await receipt(t);let opens=0,waits=0;
 const io={...fs,open:async(...a)=>{if(++opens===1)throw Object.assign(Error('sharing'),{code:'EPERM'});return fs.open(...a);}};
 assert.equal((await readMaintenanceReceipt(file,{io,wait:async()=>{waits++;}})).state,'running');assert.equal(opens,2);assert.equal(waits,1);
});
test('a replacement between lstat and open is reconciled with a fresh complete snapshot',async t=>{
 const {file}=await receipt(t);let stats=0,closed=0;
 const io={...fs,open:async(...a)=>{const h=await fs.open(...a);return {stat:async options=>{const s=await h.stat(options);if(++stats===1)s.ino+=typeof s.ino==='bigint'?1n:1;return s;},readFile:()=>h.readFile(),close:async()=>{closed++;await h.close();}};}};
 assert.equal((await readMaintenanceReceipt(file,{io,wait:async()=>{}})).state,'running');assert.equal(stats,2);assert.equal(closed,2);
});
test('adjacent Windows file identities above Number precision remain distinct',async t=>{
 const {file}=await receipt(t);let stats=0;const base=9007199254740992n;
 const io={...fs,lstat:async(p,options)=>{const s=await fs.lstat(p,options);s.ino=options?.bigint?base:Number(base);return s;},open:async(...a)=>{const h=await fs.open(...a);return {stat:async options=>{const s=await h.stat(options),id=++stats===1?base+1n:base;s.ino=options?.bigint?id:Number(id);return s;},readFile:()=>h.readFile(),close:()=>h.close()};}};
 assert.equal((await readMaintenanceReceipt(file,{io,wait:async()=>{}})).state,'running');assert.equal(stats,2);
});
test('a permanent denial exhausts four reads and remains an error with bounded diagnostic codes',async t=>{
 const {file}=await receipt(t);let opens=0,waits=0;const io={...fs,open:async()=>{opens++;throw Object.assign(Error('secret local path'),{code:'EACCES'});}};
 await assert.rejects(readMaintenanceReceipt(file,{io,wait:async()=>{waits++;}}),e=>{assert.equal(e.code,'MAINTENANCE_RECEIPT_INVALID');assert.deepEqual(e.details,{receiptStage:'open',systemCode:'EACCES',snapshotChanged:false});assert(!JSON.stringify(e).includes('secret'));return true;});assert.equal(opens,4);assert.equal(waits,3);
});
test('malformed, oversized and nonregular receipts never become successful reads',async t=>{
 const {file}=await receipt(t,'{broken');let waits=0;const options={wait:async()=>{waits++;}};
 await assert.rejects(readMaintenanceReceipt(file,options),{code:'MAINTENANCE_RECEIPT_INVALID'});await fs.writeFile(file,'x'.repeat(32769));await assert.rejects(readMaintenanceReceipt(file,options),{code:'MAINTENANCE_RECEIPT_INVALID'});await fs.rm(file);await fs.mkdir(file);await assert.rejects(readMaintenanceReceipt(file,options),{code:'MAINTENANCE_RECEIPT_INVALID'});assert.equal(waits,0);
});
test('a missing receipt remains pending rather than cancelling a job or inventing completion',async t=>{
 const {file}=await receipt(t);await fs.rm(file);assert.equal(await readMaintenanceReceipt(file),null);
});
test('monitor failure records its actual stage and code without changing the protected result claim',async t=>{
 const {config}=await receipt(t),host=path.join(config.__root,'fixture-host');await fs.writeFile(host,'not executed');config.platform='win32';
 const m=new WindowsMaintenance(config,{hostPath:host,probe:async()=>({elevated:true,subjectPid:process.pid,subjectStartTicks:'123456789012345'}),launch:()=>({pid:null})});t.after(()=>m.close());
 const context={ownerClientId:'monitor-fixture-owner',actorKind:'ai',assertActive:async()=>{}},a={operationId:'monitor-diagnostic-001',plan:'probe'};await m.run(a,context);
 const realRead=m.readReceipt;m.readReceipt=async file=>{if(file.endsWith('result.json'))throw Object.assign(Error('private details'),{code:'MAINTENANCE_RECEIPT_INVALID',details:{receiptStage:'open',systemCode:'EPERM'}});return realRead(file);};
 await m.renewLeases();assert.equal(m.active.size,0);m.readReceipt=realRead;
 const result=await m.status(a,context);assert.equal(result.state,'submitted');assert.equal(result.requestedOutcomeVerified,false);assert.deepEqual(result.localMonitorObservation,{authoritative:false,source:'local_runtime_monitor',stage:'receipt_read',reasonCode:'MAINTENANCE_RECEIPT_INVALID',receiptStage:'open',systemCode:'EPERM',snapshotChanged:false});assert(!JSON.stringify(result).includes('private details'));
 const root=m.root(m.key(a.operationId,context));assert.equal(await fs.readFile(path.join(root,'cancel'),'utf8'),'cancelled');
});
