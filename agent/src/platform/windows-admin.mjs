import {validateAdminCommand} from './admin-command-contract.mjs';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {AgentError} from '../errors.mjs';
import {jsonStable} from '../utils.mjs';
import {assertWindowsProcessHost} from './windows-process-preflight.mjs';
import {WindowsMaintenance} from './windows-maintenance.mjs';

const helper=fileURLToPath(new URL('./windows-admin-exec.ps1',import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=code=>new AgentError(code,code);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const terminal=new Set(['completed','failed','cancelled','unknown']);

async function protectedOutput(file,expected){
 if(!/^[a-f0-9]{64}$/.test(expected??''))return null;
 const stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8388608)throw fail('ADMIN_OUTPUT_CHANGED');
 const bytes=await fs.readFile(file);
 if(hash(bytes)!==expected)throw fail('ADMIN_OUTPUT_CHANGED');
 return {text:bytes.subarray(0,16384).toString('utf8'),truncated:bytes.length>16384,bytes:bytes.length,sha256:expected};
}

async function writeNew(file,value){const handle=await fs.open(file,'wx',0o600);try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}}
function binding(args,context){
 const job=context?.adminJob;
 if(!job||!uuid.test(job.requestId??'')||!uuid.test(job.deviceId??'')||!/^[a-f0-9]{64}$/.test(job.principal??'')||
  context.ownerClientId!=='hub-'+job.principal||typeof job.adminTicket!=='string'||job.adminTicket.length>8192||
  !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(job.adminTicket)||typeof job.adminArgsCanonical!=='string'||
  Buffer.byteLength(job.adminArgsCanonical)>65536||job.adminArgsCanonical!==jsonStable(args)||
  !/^[a-f0-9]{64}$/.test(job.fingerprint??'')||!Number.isSafeInteger(job.dispatchDeadline)||
  !Number.isSafeInteger(job.deadline)||job.dispatchDeadline<=Date.now()||job.deadline<job.dispatchDeadline)throw fail('ADMIN_JOB_TRANSPORT_INVALID');
 return job;
}

// An administrator-installed, hash-pinned broker remains the only authority.
// This owner-writable queue is a transport, never a privilege grant.
export class WindowsAdmin extends WindowsMaintenance {
 async renewLeases(){
  if(this.closed||this.checking)return;this.checking=true;
  try{for(const [id,task] of this.active){try{
   const result=await this.readReceipt(path.join(task.resultRoot,'result.json'));
   if(result&&terminal.has(result.state)){this.active.delete(id);continue;}
   await task.check();if(this.closed){task.cancel();this.active.delete(id);continue;}
   await this.writeLease(task.root,id);
  }catch{task.cancel();this.active.delete(id);}}}finally{this.checking=false;}
 }
 async request(operationId,context){
  const id=this.key(operationId,context),root=this.root(id),request=await this.readReceipt(path.join(root,'request.json'));
  if(!request||request.version!==2||request.id!==id||request.tool!=='system.admin.exec'||
   request.ownerHash!==hash(context.ownerClientId)||request.executorBasis!=='existing_enrolled_executor'||
   !uuid.test(request.cloudRequestId??'')||!/^[a-f0-9]{64}$/.test(request.cloudFingerprint??''))throw fail('ADMIN_RECEIPT_INVALID');
  return {id,root,request};
 }
 async status({operationId},context){
  const {id,root,request}=await this.request(operationId,context);
  const observed=await this.privileges();
  if(observed.broker?.storageVerified!==true||typeof observed.broker.installRoot!=='string'||!path.isAbsolute(observed.broker.installRoot))throw fail('ADMIN_EXECUTOR_UNVERIFIED');
  const file=path.join(observed.broker.installRoot,'runs',id,'result.json');
  const result=await this.readReceipt(file);
  if(result){
   if(result.version!==2||result.id!==id||result.cloudRequestId!==request.cloudRequestId||result.fingerprint!==request.cloudFingerprint||
    !['running',...terminal].includes(result.state)||result.elevatedObserved!==true)throw fail('ADMIN_RECEIPT_INVALID');
   if(result.state==='completed'&&(result.payloadBytesVerified!==true||!Number.isInteger(result.exitCode)||![0,3010].includes(result.exitCode)||!result.stdoutSha256||!result.stderrSha256))throw fail('ADMIN_RECEIPT_INVALID');
   if(terminal.has(result.state))this.active.delete(id);
   const stdout=terminal.has(result.state)?await protectedOutput(path.join(observed.broker.installRoot,'runs',id,'stdout.txt'),result.stdoutSha256):null;
   const stderr=terminal.has(result.state)?await protectedOutput(path.join(observed.broker.installRoot,'runs',id,'stderr.txt'),result.stderrSha256):null;
   return {operationId,requestId:request.cloudRequestId,state:result.state,pending:!terminal.has(result.state),
    reasonCode:result.reasonCode??null,exitCode:Number.isInteger(result.exitCode)?result.exitCode:null,
    stdoutSha256:/^[a-f0-9]{64}$/.test(result.stdoutSha256??'')?result.stdoutSha256:null,
    stderrSha256:/^[a-f0-9]{64}$/.test(result.stderrSha256??'')?result.stderrSha256:null,
    ...(stdout?{stdout}:{}),...(stderr?{stderr}:{}),
    completionScope:'ADMIN_PROCESS_EXIT',requestedOutcomeVerified:false,restartRequired:result.exitCode===3010,effectOutcome:result.state==='completed'?'process_completed':result.state==='running'?'running':'unconfirmed',
    ...(result.state!=='completed'?{instruction:'Inspect the exact target and protected receipt before any later action. A cancelled or unknown result is not rollback.'}:{})};
  }
  return {operationId,requestId:request.cloudRequestId,state:'submitted',pending:true,effectOutcome:'unconfirmed',
   requestedOutcomeVerified:false,instruction:'Inspect this same operation with system.admin.status. Do not submit a new command to retry an unconfirmed effect.'};
 }
 async run(args,context){
  if((this.config.platform??process.platform)!=='win32')throw fail('WINDOWS_REQUIRED');
  if(this.closed)throw fail('AGENT_CLOSED');
  validateAdminCommand(args);
  const job=binding(args,context),id=this.key(args.operationId,context),root=this.root(id);
  const old=await this.readReceipt(path.join(root,'request.json'));
  if(old){if(old.version!==2||old.cloudRequestId!==job.requestId||old.adminArgsCanonical!==job.adminArgsCanonical)throw fail('ADMIN_RECONCILIATION_REQUIRED');return {...await this.status({operationId:args.operationId},context),idempotentReplay:true};}
  await context.assertActive?.();await context.recheckAuthorization?.();
  assertWindowsProcessHost(this.hostPath);
  let observed=await this.privileges();
  if(observed.broker?.ready!==true&&observed.broker?.storageVerified===true&&observed.broker.reasonCode==='WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'){
   await this.wake({stateDir:this.config.stateDir});observed=await this.privileges();
  }
  if(observed.broker?.ready!==true||observed.broker?.adminTicketEnabled!==true)throw fail('ADMIN_EXECUTOR_NOT_ENROLLED');
  if(observed.broker.adminDeviceId!==job.deviceId)throw fail('ADMIN_DEVICE_BINDING_CHANGED');
  if(observed.broker.adminHelperSha256!==hash(await fs.readFile(helper)))throw fail('ADMIN_EXECUTOR_VERSION_MISMATCH');
  if(typeof observed.subjectStartTicks!=='string'||observed.subjectPid!==process.pid)throw fail('WINDOWS_PRIVILEGE_PROBE_FAILED');
  const resultRoot=path.join(observed.broker.installRoot,'runs',id);
  await context.assertActive?.();await fs.mkdir(path.dirname(root),{recursive:true,mode:0o700});
  try{await fs.mkdir(root,{mode:0o700});}catch(error){if(error.code==='EEXIST')throw fail('ADMIN_RECONCILIATION_REQUIRED');throw error;}
  const request={version:2,id,tool:'system.admin.exec',ownerHash:hash(context.ownerClientId),cloudRequestId:job.requestId,
   cloudFingerprint:job.fingerprint,deviceId:job.deviceId,principal:job.principal,adminTicket:job.adminTicket,
   adminArgsCanonical:job.adminArgsCanonical,dispatchDeadline:job.dispatchDeadline,deadline:job.deadline,
   createdAt:new Date().toISOString(),parentPid:process.pid,parentStartTicks:observed.subjectStartTicks,
   executorBasis:'existing_enrolled_executor',leaseRequired:true,helperSha256:observed.broker.adminHelperSha256,
   stopPaths:[this.config.killSwitchFile,path.join(this.config.stateDir,'PRIVATE_HUMAN')].filter(Boolean)};
  const cancel=()=>{try{fsSync.writeFileSync(path.join(root,'cancel'),'cancelled',{flag:'wx',mode:0o600});}catch{}};
  try{
   await writeNew(path.join(root,'request.json'),request);await this.writeLease(root,id);
   await context.assertActive?.();await context.recheckAuthorization?.();
   await writeNew(path.join(root,'dispatch.json'),{version:2,id,createdAt:new Date().toISOString()});
   this.active.set(id,{owner:context.ownerClientId,actorKind:context.actorKind,cancel,root,resultRoot,
    check:async()=>{await context.assertActive?.();await context.recheckAuthorization?.();}});
   await context.assertActive?.();
  }catch(error){cancel();this.active.delete(id);throw error;}
  return this.status({operationId:args.operationId},context);
 }
 async cancel({operationId},context){
  const {root}=await this.request(operationId,context),before=await this.status({operationId},context);
  if(terminal.has(before.state))return {...before,cancellationRequested:false};
  try{await fs.writeFile(path.join(root,'cancel'),'cancelled',{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}
  return {...before,cancellationRequested:true,cancellationConfirmed:false};
 }
}
