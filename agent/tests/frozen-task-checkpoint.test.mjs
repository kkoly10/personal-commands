import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {frozenUncertainProcessCheckpoint,observeFrozenTaskCheckpoint,recheckFrozenTaskCheckpoints} from '../src/updates/frozen-task-checkpoint.mjs';
import {taskFailureEvidence} from '../src/tasks/task-execution-evidence.mjs';

const record=()=>({version:1,id:'a'.repeat(64),fingerprint:'b'.repeat(64),status:'uncertain',steps:2,completedSteps:0,createdAt:'2026-10-25T16:13:54.100Z',updatedAt:'2026-10-25T16:13:55.100Z',reasonCode:'TASK_RECONCILIATION_REQUIRED',inFlight:{index:0,tool:'process.exec',sideEffect:true,uncertainOutcome:true}});
const complete=()=>new Map([['old-operation',{tool:'process.exec',status:'failed_or_uncertain'}]]);
test('a frozen legacy task checkpoint is business uncertainty, without claiming process exit or success',()=>{
 for(const reasonCode of ['TASK_RECONCILIATION_REQUIRED','TASK_STEP_FAILED','TASK_CANCELLED']){
  const r={...record(),reasonCode},before=JSON.stringify(r);assert.equal(frozenUncertainProcessCheckpoint(r,complete()),true);assert.equal(JSON.stringify(r),before);assert.equal(r.status,'uncertain');assert(r.inFlight.uncertainOutcome);
 }
 // Changing calendar time is irrelevant to this no-auto-resume classification.
 assert.equal(frozenUncertainProcessCheckpoint({...record(),createdAt:'2099-01-01',updatedAt:'1900-01-01'},complete()),true);
});
test('legacy UI and mail checkpoints stay uncertain without permanently blocking software updates',()=>{
 for(const [tool,reasonCode] of [['ui.click_coordinates','COORDINATE_CLICK_DISABLED'],['ui.click_element','CONTROL_MISSING'],['ui.type','CONTROL_MISSING'],['mail.open','MAIL_WINDOW_UNAVAILABLE']]){
  const r={...record(),reasonCode,inFlight:{index:0,tool,sideEffect:true}},before=JSON.stringify(r);
  assert.equal(frozenUncertainProcessCheckpoint(r,complete()),true);
  assert.equal(JSON.stringify(r),before);
  assert.equal(frozenUncertainProcessCheckpoint({...r,inFlight:{...r.inFlight,uncertainOutcome:true}},complete()),true);
  for(const patch of [{uncertainOutcome:false},{sideEffect:false},{index:1},{futureFlag:true}])assert.equal(frozenUncertainProcessCheckpoint({...r,inFlight:{...r.inFlight,...patch}},complete()),false);
  for(const patch of [{reasonCode:''},{reasonCode:'private message'},{reasonCode:'x'.repeat(97)},{status:'running'},{status:'paused'}])assert.equal(frozenUncertainProcessCheckpoint({...r,...patch},complete()),false);
  const failure=taskFailureEvidence(tool,0,{executionVerified:false});
  assert.equal(frozenUncertainProcessCheckpoint({...r,failure},complete()),true);
  assert.equal(frozenUncertainProcessCheckpoint({...r,failure:{...failure,tool:'process.exec'}},complete()),false);
  assert.equal(frozenUncertainProcessCheckpoint(r,new Map([['live',{tool,status:'reserved'}]])),false);
 }
 // Other effects have no qualified dormant-checkpoint contract here.
 for(const tool of ['mail.send','ui.key','ui.set_text','browser.session.act'])assert.equal(frozenUncertainProcessCheckpoint({...record(),inFlight:{index:0,tool,sideEffect:true}},complete()),false);
});
test('unknown or automatic checkpoints remain blocking',()=>{
 for(const patch of [{version:2},{id:'bad'},{fingerprint:'bad'},{status:'running'},{status:'paused'},{status:'completed'},{reasonCode:'OTHER'},{steps:0},{completedSteps:2},{skipUnknown:true},{bootTime:1},{failure:{}},{stepKeyStrategy:'other'}])assert.equal(frozenUncertainProcessCheckpoint({...record(),...patch},complete()),false);
 for(const patch of [{tool:'shell.exec'},{tool:'terminal.exec'},{uncertainOutcome:false},{sideEffect:false},{index:1},{skipUnknown:true}])assert.equal(frozenUncertainProcessCheckpoint({...record(),inFlight:{...record().inFlight,...patch}},complete()),false);
});
test('reservations defer; closed-handler snapshots remain uncertain without claiming process exit',()=>{
 for(const value of [undefined,{},new Map([['x',{status:'reserved',tool:'process.exec'}]])])assert.equal(frozenUncertainProcessCheckpoint(record(),value),false);
 for(const executionOutcome of [{pending:true},{status:'running'}]){const row={status:'completed',tool:'process.exec',executionOutcome},before=JSON.stringify(row);assert.equal(frozenUncertainProcessCheckpoint(record(),new Map([['x',row]])),true);assert.equal(JSON.stringify(row),before);}
});

test('modern failure evidence remains frozen and strictly bound to the interrupted step',()=>{
 const sessionId='59d1dd48-562d-4c20-b6c4-de23c5f1cbb2';
 for(const result of [{timedOut:true,status:'running',sessionId},{signal:'SIGTERM',status:'exited',sessionId},{pending:true,status:'running',sessionId},{priorResultUnavailable:true}]){
  const failure=taskFailureEvidence('process.exec',0,result),r={...record(),failure},before=JSON.stringify(r);
  assert.equal(frozenUncertainProcessCheckpoint(r,complete()),true);assert.equal(JSON.stringify(r),before);
  for(const patch of [{tool:'terminal.exec'},{stepIndex:1},{observedAt:'invalid'},{skipUnknown:true},{reasonCode:'OTHER'}])assert.equal(frozenUncertainProcessCheckpoint({...r,failure:{...failure,...patch}},complete()),false);
  if(failure.recovery)assert.equal(frozenUncertainProcessCheckpoint({...r,failure:{...failure,recovery:{...failure.recovery,args:{sessionId:'fb0e611f-c9f3-42db-8fbf-236ebafbd24a'}}}},complete()),false);
 }
});
test('owned checkpoint observation remains byte-exact and rejects changed asynchronous snapshots',async t=>{
 const state=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-frozen-checkpoint-')));t.after(()=>fs.rm(state,{recursive:true,force:true}));await fs.mkdir(path.join(state,'tasks'),{mode:0o700});
 const r=record(),file=path.join(state,'tasks',r.id+'.json'),bytes=Buffer.from(JSON.stringify(r));await fs.writeFile(file,bytes,{mode:0o600});
 const proof=observeFrozenTaskCheckpoint({file,stateDir:state,bytes,receipts:complete()});assert(proof);assert.equal(proof.basis,'frozen_uncertain_checkpoint');assert.equal(Object.hasOwn(proof,'executionEnded'),false);assert.equal(Object.hasOwn(proof,'reconciled'),false);recheckFrozenTaskCheckpoints([proof]);assert.deepEqual(await fs.readFile(file),bytes);
 await fs.writeFile(file,Buffer.from(JSON.stringify({...r,reasonCode:'TASK_CANCELLED'})));assert.throws(()=>recheckFrozenTaskCheckpoints([proof]),{code:'FROZEN_TASK_CHECKPOINT_UNAVAILABLE'});assert.throws(()=>observeFrozenTaskCheckpoint({file,stateDir:state,bytes,receipts:complete()}),{code:'FROZEN_TASK_CHECKPOINT_UNAVAILABLE'});
});
test('caller flags, alias paths and filenames never supply a checkpoint permit',()=>{
 const input={file:path.resolve('tasks','a'.repeat(64)+'.json'),stateDir:path.resolve('.'),bytes:Buffer.from('{}'),receipts:complete()};
 assert.throws(()=>observeFrozenTaskCheckpoint({...input,skipUnknown:true}),{code:'FROZEN_TASK_CHECKPOINT_UNAVAILABLE'});assert.throws(()=>observeFrozenTaskCheckpoint({...input,bootTime:1}),{code:'FROZEN_TASK_CHECKPOINT_UNAVAILABLE'});assert.throws(()=>observeFrozenTaskCheckpoint({...input,file:path.resolve('different','a'.repeat(64)+'.json')}),{code:'FROZEN_TASK_CHECKPOINT_UNAVAILABLE'});assert.throws(()=>recheckFrozenTaskCheckpoints({}),{code:'FROZEN_TASK_CHECKPOINT_UNAVAILABLE'});
});
