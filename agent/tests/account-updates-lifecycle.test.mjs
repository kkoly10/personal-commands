import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {PrototypeUpdateSupervisor,prototypeChildCount} from '../src/updates/prototype-supervisor.mjs';
import {PrototypeReceiptArchive} from '../src/updates/prototype-receipts.mjs';
import {sha256} from '../src/updates/prototype-manifest.mjs';
import {rig,makeRoot,effects,until} from './fixtures/account-update-fixture.mjs';

test('an exited worker rejects new work and explicit recovery never replays an old effect',async t=>{
 const {supervisor:s,root}=await rig(t);
 await s.submit('completed',{marker:'once'});await s.current.stop();
 await assert.rejects(s.submit('after-exit',{marker:'absent'}),{code:'UPDATE_WORKER_UNAVAILABLE'});
 assert.equal(s.queue.length,0);assert.equal((await effects(root)).length,1);
 await s.recoverWorker();assert.equal((await s.submit('completed',{marker:'once'})).replayed,true);
 assert.equal((await s.submit('after-recovery',{marker:'new'})).version,'v1');
 assert.equal((await effects(root)).length,2);
});

test('worker death rejects undispatched queued work and keeps dispatched outcomes unknown',async t=>{
 const {supervisor:s,root}=await rig(t);
 const jobs=Array.from({length:6},(_,i)=>s.submit('exit-'+i,{marker:'value-'+i,delayMs:1500}));
 const all=Promise.allSettled(jobs);await until(()=>s.active.size===4&&s.queue.length===2,'four active and two queued');
 assert.equal(s.current.child.kill(),true);await all;
 assert.equal(s.active.size,0);assert.equal(s.queue.length,0);
 for(let i=0;i<4;i++)assert.equal(s.journal.receipts['exit-'+i].status,'unknown');
 for(let i=4;i<6;i++)assert.equal(s.journal.receipts['exit-'+i].status,'not_started');
 await s.recoverWorker();await assert.rejects(s.submit('exit-0',{marker:'value-0',delayMs:1500}),{code:'OPERATION_OUTCOME_UNKNOWN'});
 assert.equal((await effects(root)).length,0);
});

test('terminal receipts archive beyond256 while replay and conflicts survive restart',{timeout:30000},async t=>{
 const setup=await rig(t),{supervisor:s,root}=setup;
 for(let i=0;i<270;i++)await s.submit('retained-'+i,{marker:'entry-'+i});
 assert.equal((await effects(root)).length,270);assert(s.status().retainedReceipts<=256);assert(s.status().archivedReceipts>=64);
 const replays=await Promise.all(Array.from({length:8},()=>s.submit('retained-0',{marker:'entry-0'})));
 assert(replays.every(r=>r.replayed));await assert.rejects(s.submit('retained-0',{marker:'changed'}),{code:'OPERATION_CONFLICT'});
 await s.current.stop();assert.equal((await s.submit('retained-0',{marker:'entry-0'})).replayed,true);await s.recoverWorker();
 await setup.close();const restored=await new PrototypeUpdateSupervisor({...s.options,root}).init();
 try{
  assert.equal((await restored.submit('retained-0',{marker:'entry-0'})).replayed,true);
  assert.equal((await restored.submit('retained-269',{marker:'entry-269'})).replayed,true);
  await restored.submit('new-after-restart',{marker:'new'});assert.equal((await effects(root)).length,271);
  await restored.close();const journalFile=path.join(root,'coordinator.json'),original=await fs.readFile(journalFile,'utf8'),missingShard=JSON.parse(original);delete missingShard.archiveIndex[sha256('retained-0').slice(0,2)];await fs.writeFile(journalFile,JSON.stringify(missingShard));
  await assert.rejects(new PrototypeUpdateSupervisor({...s.options,root}).init(),{code:'UPDATE_JOURNAL_INVALID'});assert.equal((await effects(root)).length,271);
  const missingRoots=JSON.parse(original);delete missingRoots.archiveIndex;await fs.writeFile(journalFile,JSON.stringify(missingRoots));
  await assert.rejects(new PrototypeUpdateSupervisor({...s.options,root}).init(),{code:'UPDATE_JOURNAL_INVALID'});assert.equal((await effects(root)).length,271);await fs.writeFile(journalFile,original);
  // Use a fresh supervisor after the rejected incomplete-journal start.
  const fresh=await new PrototypeUpdateSupervisor({...s.options,root}).init();
  try{
   const catalog=await fresh.receiptArchive.catalog('retained-0'),digest=catalog.entries[sha256('retained-0')];
   await fs.unlink(fresh.receiptArchive.file(digest,'receipts'));await assert.rejects(fresh.submit('retained-0',{marker:'entry-0'}),{code:'UPDATE_RECEIPT_ARCHIVE_INVALID'});
   assert.equal(fresh.journalFault,true);assert.equal((await effects(root)).length,271);
  }finally{await fresh.close();}
 }finally{await restored.close();}
});

test('receipt archive refuses unknown outcomes, identity conflicts and downgrade of completed receipts',async t=>{
 const root=await makeRoot();t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const archive=new PrototypeReceiptArchive(root,'a','d'),receipt={fingerprint:sha256('payload'),status:'not_started'};
 await archive.put('op',receipt);assert.deepEqual(await archive.read('op'),receipt);
 const completed={...receipt,status:'completed',result:{operationId:'op',version:'v1'}};
 await archive.put('op',completed);assert.deepEqual(await archive.read('op'),completed);
 await assert.rejects(archive.put('op',receipt),{code:'UPDATE_RECEIPT_ARCHIVE_CONFLICT'});
 await assert.rejects(archive.put('op',{...completed,fingerprint:sha256('different')}),{code:'UPDATE_RECEIPT_ARCHIVE_CONFLICT'});
 await assert.rejects(archive.put('unknown',{fingerprint:sha256('x'),status:'unknown'}),{code:'UPDATE_RECEIPT_ARCHIVE_INVALID'});
 const catalog=await archive.catalog('op');await fs.writeFile(archive.file(catalog.entries[sha256('op')],'receipts'),'{corrupt');
 await assert.rejects(archive.read('op'),{code:'UPDATE_RECEIPT_ARCHIVE_INVALID'});
});

test('admissions are bounded before asynchronous archive lookup and duplicate IDs coalesce',async t=>{
 const {supervisor:s}=await rig(t);const read=s.receiptArchive.read.bind(s.receiptArchive);let unblock;
 const blocked=new Promise(resolve=>{unblock=resolve;});s.receiptArchive.read=async id=>{await blocked;return read(id);};
 const requests=Array.from({length:100},(_,i)=>s.submit('bounded-'+i,{marker:'entry-'+i}));const settled=Promise.allSettled(requests);
 assert.equal(s.pendingAdmissions,64);assert.equal(s.admissions.size,64);
 const duplicate=s.submit('bounded-0',{marker:'entry-0'});assert.equal(duplicate,requests[0]);
 await assert.rejects(s.submit('bounded-0',{marker:'different'}),{code:'OPERATION_CONFLICT'});
 unblock();const results=await settled;assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.code==='UPDATE_QUEUE_FULL').length,36);assert.equal(s.pendingAdmissions,0);
});

test('compaction cannot archive a retry pending admission or exceed the hot receipt bound',async t=>{
 const {supervisor:s}=await rig(t);
 for(let i=0;i<255;i++)s.journal.receipts['unknown-'+i]={fingerprint:sha256('uncertain-'+i),status:'unknown'};
 s.journal.receipts.retry={fingerprint:sha256(JSON.stringify({delayMs:0,marker:'retry'})),status:'not_started'};
 const fresh=s.submit('fresh',{marker:'new'}),retry=s.submit('retry',{marker:'retry'});const results=await Promise.allSettled([fresh,retry]);
 assert.equal(results[0].status,'rejected');assert.equal(results[0].reason.code,'UPDATE_QUEUE_FULL');assert.equal(results[1].status,'fulfilled');
 assert.equal(Object.keys(s.journal.receipts).length,256);assert.equal(s.journal.receipts.retry.status,'completed');
});

for(const control of ['stop','private'])test('worker recovery refuses a changed '+control+' epoch even after it is cleared',async t=>{
 const {supervisor:s}=await rig(t);await s.current.stop();const start=s.start.bind(s);
 s.start=async(...args)=>{const worker=await start(...args),probe=worker.probe.bind(worker);worker.probe=async()=>{const result=await probe();control==='stop'?s.setStop(true):s.setPrivateHuman(true);control==='stop'?s.setStop(false):s.setPrivateHuman(false);return result;};return worker;};
 await assert.rejects(s.recoverWorker(),{code:'UPDATE_RECOVERY_UNAVAILABLE'});assert.equal(s.current.exited,true);assert.equal(prototypeChildCount(),0);
 s.start=start;await s.recoverWorker();assert.equal((await s.submit('after-epoch',{marker:'safe'})).version,'v1');
});

test('failed candidate retirement stays owned and defers later activation until reconciled',async t=>{
 let s,armed=false,candidate,stop;
 const setup=await rig(t,{hooks:{afterPreflight:async()=>{
  if(!armed)return;armed=false;candidate=s.candidate;stop=candidate.stop.bind(candidate);
  candidate.stop=async()=>{throw Object.assign(Error('fixture'),{code:'FIXTURE_STOP_FAILED'});};s.setStop(true);
 }}});s=setup.supervisor;
 t.after(async()=>{if(candidate){candidate.stop=stop;await s.reconcileRetirements();}});
 await s.receive(setup.channel.offer('v2',2));armed=true;
 await assert.rejects(s.activate(),{code:'FIXTURE_STOP_FAILED'});
 assert.equal(s.retired.has(candidate),true);assert.equal(s.candidate,null);s.setStop(false);
 await s.activate();assert.equal(s.current.version,'v1');assert(s.status().blockers.includes('worker-retirement-pending'));
 candidate.stop=stop;await s.reconcileRetirements();await s.activate();
 assert.equal(s.current.version,'v2');assert.equal(candidate.exited,true);assert.equal(prototypeChildCount(),1);
});

test('close attempts every owned worker and retains its authority until failed shutdown is reconciled',async t=>{
 const {supervisor:s}=await rig(t);const worker=s.current,stop=worker.stop.bind(worker);let attempts=0;
 worker.stop=async()=>{attempts++;throw Object.assign(Error('fixture'),{code:'FIXTURE_STOP_FAILED'});};
 try{await assert.rejects(s.close(),{code:'UPDATE_WORKER_SHUTDOWN_UNCONFIRMED'});assert.equal(s.retired.has(worker),true);assert.equal(attempts,1);}
 finally{worker.stop=stop;await s.close();}
 assert.equal(worker.exited,true);assert.equal(s.retired.size,0);
});

test('failed initialization retains a live worker and its authority until exact owned cleanup succeeds',async t=>{
 const setup=await rig(t),{root,supervisor:s}=setup;await setup.close();
 const candidate=new PrototypeUpdateSupervisor({...s.options,root,hooks:{beforePersist:async()=>{throw Object.assign(Error('fixture'),{code:'FIXTURE_INIT_DISK_FAILURE'});}}});
 const start=candidate.start.bind(candidate);let worker,stop;
 candidate.start=async(...args)=>{worker=await start(...args);stop=worker.stop.bind(worker);worker.stop=async()=>{throw Object.assign(Error('fixture'),{code:'FIXTURE_STOP_FAILED'});};return worker;};
 try{
  await assert.rejects(candidate.init(),error=>error.code==='FIXTURE_INIT_DISK_FAILURE'&&error.cleanupPending===true);
  assert.equal(candidate.retired.has(worker),true);assert.equal(worker.exited,false);
  await assert.rejects(new PrototypeUpdateSupervisor({...s.options,root}).init(),error=>['DEVICE_AUTHORITY_BUSY','DEVICE_AUTHORITY_UNAVAILABLE'].includes(error.code));
 }finally{if(worker)worker.stop=stop;await candidate.close();}
 assert.equal(worker.exited,true);
});

test('all lifecycle fixture children are gone',()=>assert.equal(prototypeChildCount(),0));
