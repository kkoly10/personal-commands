import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {reconcileWindowsTerminalDelivery} from '../scripts/reconcile-windows-terminal-delivery.mjs';
import {RuntimeBridge,currentRuntimeChild} from '../src/devices/runtime-bridge.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
async function fixture(t){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-delivery-'))),stateDir=path.join(root,'device'),controlDir=path.join(root,'control'),dispatch=path.join(stateDir,'runtime-dispatch');
 await fs.mkdir(dispatch,{recursive:true,mode:0o700});await fs.mkdir(controlDir,{mode:0o700});
 const deviceId=randomUUID(),requestId=randomUUID(),selfRequestId=randomUUID(),jobSha256=sha(requestId),selfSha=sha(selfRequestId),dispatchSha256='a'.repeat(64),resultSha256='b'.repeat(64);
 const row=Buffer.from(JSON.stringify({version:1,jobSha256,dispatchSha256,generation:1,state:'unknown',resultSha256}));
 await fs.writeFile(path.join(dispatch,jobSha256+'.json'),row,{mode:0o600});
 await fs.writeFile(path.join(dispatch,selfSha+'.json'),JSON.stringify({version:1,jobSha256:selfSha,dispatchSha256:'c'.repeat(64),generation:1,state:'intent'}),{mode:0o600});
 await fs.writeFile(path.join(controlDir,'full-control.json'),JSON.stringify({version:1,mode:'full',noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}),{mode:0o600});
 await fs.writeFile(path.join(stateDir,'connection-status.json'),JSON.stringify({deviceId,status:'working',activeCommands:1,updatedAt:new Date().toISOString(),lastDeliveryFailure:{requestId,reasonCode:'CONNECTION_DATABASE_TIMEOUT',at:new Date().toISOString(),outcome:'delivery_unconfirmed'}}),{mode:0o600});
 const options={stateDir,controlDir,deviceId,requestId,selfRequestId,dispatchSha256,resultSha256,originalSha256:sha(row)};
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 return {root,stateDir,controlDir,dispatch,requestId,selfRequestId,jobSha256,row,options};
}

test('exact terminal result repairs old-host startup while retaining original bytes and replay tombstone',async t=>{
 const f=await fixture(t),result=await reconcileWindowsTerminalDelivery(f.options);
 assert.equal(result.reconciled,true);assert.equal(result.deliveryConfirmed,false);assert.equal(result.restartPerformed,false);
 assert.deepEqual(await fs.readFile(result.backup),f.row);
 const ledger=JSON.parse(await fs.readFile(result.ledger,'utf8'));
 assert.equal(ledger.kind,'runtime_result_confirmed_delivery_unconfirmed');assert.equal(ledger.requestId,f.requestId);assert.equal(ledger.originalSha256,sha(f.row));
 const saved=JSON.parse(await fs.readFile(path.join(f.dispatch,f.jobSha256+'.json'),'utf8'));
 assert.equal(saved.state,'completed');assert.equal(saved.resultSha256,f.options.resultSha256);
 const repeated=await reconcileWindowsTerminalDelivery(f.options);assert.equal(repeated.idempotent,true);assert.equal(repeated.completedSha256,result.completedSha256);
 await assert.rejects(fs.open(path.join(f.dispatch,f.jobSha256+'.json'),'wx'),{code:'EEXIST'});
 const bridge=await new RuntimeBridge({config:{stateDir:f.controlDir},deviceToken:'disposable-test-device-token-123456',stateDir:f.dispatch,verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:'d'.repeat(64)})}).init();
 assert.equal(bridge.unknownJobs.size,1); // Only the current call's intent is still in flight.
 bridge.controlWatcher?.close();
});

test('a linked backup is rejected even if its bytes match the expected original',async t=>{
 const f=await fixture(t),operation=path.join(f.stateDir,'terminal-delivery-reconciliation',f.jobSha256);
 await fs.mkdir(operation,{recursive:true});
 try{await fs.symlink(path.join(f.dispatch,f.jobSha256+'.json'),path.join(operation,'original.json'));}
 catch(error){
  // A standard Windows user may lack the symlink privilege. The same rejection
  // assertion still runs on hosts that can create the fixture.
  if(process.platform==='win32'&&error.code==='EPERM'){t.skip('Windows denied symlink fixture creation (EPERM)');return;}
  throw error;
 }
 await assert.rejects(reconcileWindowsTerminalDelivery(f.options),{code:'TERMINAL_DELIVERY_FILE_INVALID'});
 assert.deepEqual(await fs.readFile(path.join(f.dispatch,f.jobSha256+'.json')),f.row);
});

test('unconfirmed runtime effect, another live job, changed row or owner controls fail closed without edits',async t=>{
 for(const change of [
  async f=>{const file=path.join(f.dispatch,f.jobSha256+'.json');const row=JSON.parse(await fs.readFile(file,'utf8'));delete row.resultSha256;await fs.writeFile(file,JSON.stringify(row));},
  async f=>{const other=sha('other');await fs.writeFile(path.join(f.dispatch,other+'.json'),JSON.stringify({version:1,jobSha256:other,dispatchSha256:'a'.repeat(64),generation:1,state:'intent'}));},
  async f=>{await fs.writeFile(path.join(f.dispatch,f.jobSha256+'.json'),JSON.stringify({...JSON.parse(f.row),resultSha256:'e'.repeat(64)}));},
  async f=>{await fs.writeFile(path.join(f.controlDir,'PRIVATE_HUMAN'),'1');},
  async f=>{await fs.writeFile(path.join(f.stateDir,'CONNECTION_PAUSED'),'1');}
 ]){
  await t.test('negative '+String(change).slice(0,32),async sub=>{
   const f=await fixture(sub);await change(f);const before=await fs.readFile(path.join(f.dispatch,f.jobSha256+'.json'));
   await assert.rejects(reconcileWindowsTerminalDelivery(f.options),error=>/^TERMINAL_DELIVERY_/.test(error.code??''));
   assert.deepEqual(await fs.readFile(path.join(f.dispatch,f.jobSha256+'.json')),before);
  });
 }
});

test('stale or contradictory delivery status cannot reclassify a journal',async t=>{
 const f=await fixture(t),file=path.join(f.stateDir,'connection-status.json');
 const status=JSON.parse(await fs.readFile(file,'utf8'));status.lastDeliveryFailure.reasonCode='OTHER_FAILURE';await fs.writeFile(file,JSON.stringify(status));
 await assert.rejects(reconcileWindowsTerminalDelivery(f.options),{code:'TERMINAL_DELIVERY_STATUS_INVALID'});
 assert.deepEqual(await fs.readFile(path.join(f.dispatch,f.jobSha256+'.json')),f.row);
});
