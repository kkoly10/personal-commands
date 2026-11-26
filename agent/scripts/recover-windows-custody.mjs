import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {offlineRepairMain,offlineRepairUsage} from './repair-offline-fleet.mjs';

// Run only as the existing owner, using the new verified package's own Node.
// This CLI does not stop services, edit controls, fabricate clean custody or
// replay work. The operator captures/ends exact processes before invoking it.
export const recoverWindowsCustodyMain=args=>offlineRepairMain(args,{windowsRecovery:true});


// Only the cold observer's existing public diagnostic vocabulary is projected.
// Raw messages, stack traces, paths, targets and arbitrary details stay local.
export function sanitizeWindowsRecoveryError(error){
 const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code)?error.code:'WINDOWS_CUSTODY_RECOVERY_FAILED';
 const result={code},details=error?.details;
 if(code!=='WINDOWS_COLD_OBSERVATION_UNAVAILABLE'||!details||typeof details!=='object'||Array.isArray(details))return result;
 const keys=Object.keys(details).sort().join(',');
 if(keys==='stage'&&['helper_launch','helper_timeout'].includes(details.stage)){result.details={stage:details.stage};return result;}
 const stages=['input_validation','coordinator_proof','kernel_query','owner_query','role_projection','socket_query'];
 const types=['System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException','System.Management.Automation.ParameterBindingException','System.UnauthorizedAccessException','System.ArgumentException','Microsoft.Management.Infrastructure.CimException','UNCLASSIFIED'];
 const ids=['INPUT','PARENT','CALLER','PROCESS_LIMIT','OWNER_UNAVAILABLE','CREATION_UNAVAILABLE','CODE_UNAVAILABLE','ROOT','NATIVE_ACTOR_UNCONFIRMED','COORDINATOR_PROOF','COORDINATOR_TASK','UNCLASSIFIED'];
 if(keys==='errorId,exceptionType,line,stage'&&stages.includes(details.stage)&&types.includes(details.exceptionType)&&ids.includes(details.errorId)&&Number.isInteger(details.line)&&details.line>=0&&details.line<20000){
  result.details={stage:details.stage,exceptionType:details.exceptionType,errorId:details.errorId,line:details.line};
 }
 return result;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await recoverWindowsCustodyMain(process.argv.slice(2))));}
 catch(error){
  console.error(JSON.stringify({error:sanitizeWindowsRecoveryError(error),usage:offlineRepairUsage,instruction:'Reconcile the same repair ID, channel checksum and service state after an uncertain result. Preserve all old custody and operation history.'}));
  process.exitCode=1;
 }
}
