import fs from 'node:fs';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ownerModeMatches} from '../state-file-platform.mjs';
import {validTaskFailure} from '../tasks/task-execution-evidence.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const allowed=new Set(['version','id','fingerprint','status','steps','completedSteps','createdAt','updatedAt','inFlight','reasonCode','receipts','targetSnapshots','stepKeyStrategy','requestContext','failure']);
const fail=()=>{throw Object.assign(Error('FROZEN_TASK_CHECKPOINT_UNAVAILABLE'),{code:'FROZEN_TASK_CHECKPOINT_UNAVAILABLE'});};

// This identifies a checkpoint that cannot automatically dispatch work.
// It establishes no process exit, effect outcome, reboot or reconciliation.
// Current tasks, processes, invocations, leases and reservations remain separate
// mandatory blockers in runtimeUpdateReadiness and its atomic admission fence.
export function frozenUncertainProcessCheckpoint(record,receipts){
 if(!record||Object.keys(record).some(k=>!allowed.has(k))||record.version!==1||!/^[a-f0-9]{64}$/.test(record.id??'')||!/^[a-f0-9]{64}$/.test(record.fingerprint??'')||record.status!=='uncertain')return false;
 const step=record.inFlight;
 const legacyUi=['ui.click_coordinates','ui.click_element','ui.type','mail.open'].includes(step?.tool);
 if(legacyUi){
  // Legacy native input errors can leave an uncertain side-effect checkpoint
  // without the newer uncertainOutcome field. The task runner never starts
  // these records automatically; deliberate resume still requires the exact
  // prior committed effect receipt. Do not add a flag or rewrite its outcome.
  if(!/^[A-Z][A-Z0-9_]{0,95}$/.test(record.reasonCode??'')||!(exact(step,['index','tool','sideEffect'])||exact(step,['index','tool','sideEffect','uncertainOutcome'])&&step.uncertainOutcome===true))return false;
 }else if(!['TASK_RECONCILIATION_REQUIRED','TASK_STEP_FAILED','TASK_CANCELLED'].includes(record.reasonCode)||!exact(step,['index','tool','sideEffect','uncertainOutcome'])||step.tool!=='process.exec'||step.uncertainOutcome!==true)return false;
 if(step.sideEffect!==true||!Number.isSafeInteger(record.steps)||record.steps<1||record.steps>100||!Number.isSafeInteger(record.completedSteps)||record.completedSteps<0||record.completedSteps>=record.steps||step.index!==record.completedSteps)return false;
 // Modern timeout/signal/pending evidence does not unfreeze this task either.
 // Validate its exact existing contract and step binding without converting a
 // historical process snapshot into proof that a process has ended.
 const f=record.failure;
 if(f!==undefined&&(!validTaskFailure(f)||f.tool!==step.tool||f.stepIndex!==step.index||!Number.isFinite(Date.parse(f.observedAt))||f.recovery&&f.recovery.args.sessionId!==f.process?.sessionId||legacyUi&&(f.process!==undefined||f.recovery!==undefined)))return false;
 if(record.receipts!==undefined&&(!Array.isArray(record.receipts)||record.receipts.length>100)||record.stepKeyStrategy!==undefined&&record.stepKeyStrategy!=='explicit-or-derived-v1')return false;
 if(!(receipts instanceof Map))return false;
 for(const row of receipts.values()){
  if(!row||!['completed','failed_or_uncertain'].includes(row.status)||typeof row.tool!=='string')return false;
  // A completed handler's historical pending snapshot is not a current process
  // lease. Preserve it unchanged. Only the active ProcessManager can retire its
  // own children; unmatched older processes are neither adopted nor signaled.
 }
 return true;
}
const identity=s=>[s.dev,s.ino,s.size,s.birthtimeMs,s.mtimeMs,s.ctimeMs,s.uid,s.mode].join(':');
function snapshot(file,stateDir){
 if(typeof stateDir!=='string'||!path.isAbsolute(stateDir)||path.resolve(stateDir)!==stateDir||path.dirname(file)!==path.join(stateDir,'tasks')||!/^[a-f0-9]{64}\.json$/.test(path.basename(file)))fail();
 for(let p=path.dirname(file);;p=path.dirname(p)){
  const s=fs.lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink())fail();
  if((p===stateDir||p===path.join(stateDir,'tasks'))&&!ownerModeMatches(s))fail();
  if(path.dirname(p)===p)break;
 }
 let fd;
 try{
  const before=fs.lstatSync(file);if(!before.isFile()||before.isSymbolicLink()||!ownerModeMatches(before)||before.size>65536)fail();
  fd=fs.openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  const opened=fs.fstatSync(fd);if(identity(before)!==identity(opened))fail();
  const bytes=fs.readFileSync(fd),after=fs.fstatSync(fd),current=fs.lstatSync(file);
  if(identity(opened)!==identity(after)||identity(after)!==identity(current)||bytes.length!==before.size)fail();
  return {file,stateDir,identity:identity(current),sha256:hash(bytes),bytes};
 }finally{if(fd!==undefined)fs.closeSync(fd);}
}
export function observeFrozenTaskCheckpoint(input){
 if(!exact(input,['file','stateDir','bytes','receipts'])||typeof input.file!=='string'||!path.isAbsolute(input.file)||!Buffer.isBuffer(input.bytes))fail();
 const s=snapshot(input.file,input.stateDir);
 if(!s.bytes.equals(input.bytes))fail();
 const record=JSON.parse(s.bytes.toString('utf8'));
 if(record.id+'.json'!==path.basename(s.file)||!frozenUncertainProcessCheckpoint(record,input.receipts))return null;
 return Object.freeze({file:s.file,stateDir:s.stateDir,identity:s.identity,sha256:s.sha256,basis:'frozen_uncertain_checkpoint',automaticResumeFenced:true});
}
export function recheckFrozenTaskCheckpoints(proofs){
 if(!Array.isArray(proofs)||proofs.length>10000)fail();
 for(const proof of proofs){
  const current=snapshot(proof.file,proof.stateDir);
  if(current.identity!==proof.identity||current.sha256!==proof.sha256||proof.automaticResumeFenced!==true||proof.basis!=='frozen_uncertain_checkpoint')fail();
 }
}
