import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {AgentError} from '../errors.mjs';

const hex=/^[a-f0-9]{64}$/;
const phases=new Set(['queued','verified_supervised','rolled_back','restored_legacy','recovery_required','not_started']);
const fail=code=>new AgentError('Windows fleet adoption handoff failed.',code);

// The connected worker only launches a fixed registrar. Task Scheduler then
// owns the adoption lifetime, so stopping that worker cannot kill the runner.
export async function launchWindowsFleetAdoption(config,args,context){
 if(!config.deviceConnectionStateDir||!hex.test(args.accountId??'')||!hex.test(args.expectedOfferSha256??'')||typeof args.operationId!=='string'||args.operationId.length<8)throw fail('FLEET_COLD_EXPECTATION_INVALID');
 const key=createHash('sha256').update(String(context.clientId??context.ownerClientId??'local')+'\0'+args.operationId).digest('hex');
 const script=fileURLToPath(new URL('../../scripts/launch-windows-existing-fleet.ps1',import.meta.url));
 const executable=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 let result;
 try{result=await context.processManager.exec({
  executable,args:['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,
   '-Offer',args.offer,'-ExpectedOfferSha256',args.expectedOfferSha256,'-AccountId',args.accountId,
   '-OperationKey',key,'-StateDir',config.deviceConnectionStateDir],
  cwd:os.homedir(),timeoutMs:30000,signal:context.signal
 });}catch{throw new AgentError('The adoption task may have been queued. Reconcile the same operation before retrying.','FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN',{effectOutcome:'unknown',operationKey:key});}
 const uncertain=()=>new AgentError('The adoption task may have been queued. Reconcile the same operation before retrying.','FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN',{effectOutcome:'unknown',operationKey:key});
 if(result.timedOut||result.status==='running')throw uncertain();
 let value;
 try{value=JSON.parse((result.lines??[]).map(line=>typeof line==='string'?line:line.text).join('\n').trim().replace(/^\uFEFF/,''));}
 catch{throw uncertain();}
 if(value?.error||result.exitCode!==0){
  const known=new Set(['FLEET_COLD_PATH_INVALID','FLEET_COLD_PATH_ALIAS','FLEET_COLD_OFFER_PROTECTED','FLEET_COLD_OFFER_MISSING','FLEET_COLD_OFFER_INVALID','FLEET_COLD_OFFER_CHANGED','FLEET_COLD_TASK_CHANGED','FLEET_COLD_TASK_DISABLED','FLEET_COLD_TASK_OWNER_UNVERIFIED','FLEET_COLD_TASK_OWNER_MISMATCH','FLEET_COLD_LEGACY_CONNECTION_UNVERIFIED','FLEET_COLD_OWNER_CONTROL_ACTIVE','FLEET_COLD_ACTIVE_INVALID','FLEET_COLD_ALREADY_ACTIVE','FLEET_COLD_OPERATION_CHANGED','FLEET_COLD_TASK_ALREADY_EXISTS','FLEET_COLD_LAUNCH_BUSY','FLEET_COLD_LAUNCH_FAILED']);
  if(value?.error?.code==='FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN'||!value?.error)throw uncertain();
  throw fail(known.has(value.error.code)?value.error.code:'FLEET_COLD_HANDOFF_FAILED');
 }
 const resultValue=value.result,watchdog=value.watchdog;
 if(value.schemaVersion!==1||value.operationKey!==key||value.taskName!=='PersonalCommands.FleetAdopt.'+key||!phases.has(value.phase)||
    (resultValue!==null&&resultValue!==undefined&&(resultValue.schemaVersion!==1||resultValue.operationKey!==key||resultValue.taskName!=='Personal Commands Device'||!['verified_supervised','rolled_back','recovery_required','not_started'].includes(resultValue.phase)))||
    (watchdog!==null&&watchdog!==undefined&&(watchdog.schemaVersion!==1||watchdog.operationKey!==key||watchdog.taskName!=='Personal Commands Device'||!['restored_legacy','already_connected','transaction_finished','supervised_verified','recovery_required'].includes(watchdog.phase)))||
    (value.phase==='restored_legacy'&&watchdog?.phase!=='restored_legacy')||
    (value.phase==='verified_supervised'&&resultValue?.phase!=='verified_supervised'&&watchdog?.phase!=='supervised_verified')||
    (value.phase==='rolled_back'&&resultValue?.phase!=='rolled_back')||
    (value.phase==='not_started'&&resultValue?.phase!=='not_started')||
    (value.phase==='queued'&&(resultValue||watchdog))){
  throw uncertain();
 }
 return {operationKey:key,phase:value.phase,agentRestartIndependent:true,effectOutcome:value.phase==='verified_supervised'?'completed':['rolled_back','restored_legacy','not_started'].includes(value.phase)?'not_started':'unknown',result:resultValue??null,watchdog:watchdog??null};
}
