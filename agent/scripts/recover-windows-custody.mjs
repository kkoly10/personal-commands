import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {offlineRepairMain,offlineRepairUsage} from './repair-offline-fleet.mjs';

// Run only as the existing owner, using the new verified package's own Node.
// This CLI does not stop services, edit controls, fabricate clean custody or
// replay work. The operator captures/ends exact processes before invoking it.
export const recoverWindowsCustodyMain=args=>offlineRepairMain(args,{windowsRecovery:true});

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await recoverWindowsCustodyMain(process.argv.slice(2))));}
 catch(error){
  console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'WINDOWS_CUSTODY_RECOVERY_FAILED'},usage:offlineRepairUsage,instruction:'Reconcile the same repair ID, channel checksum and service state after an uncertain result. Preserve all old custody and operation history.'}));
  process.exitCode=1;
 }
}
