import fs from 'node:fs/promises';
import path from 'node:path';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';

// This is diagnostic telemetry, not an execution grant or a clean custody
// receipt. Only the already verified Mac HTTP supervisor uses this hold,
// after its selected child exits with the precise startup refusal.
export async function holdMacHttpRecovery({stateDir,selection}){
 let finish;
 const stopped=new Promise(resolve=>{finish=resolve;});
 const timer=setInterval(()=>{},30000);
 const stop=()=>finish();
 process.once('SIGTERM',stop);process.once('SIGINT',stop);
 try{
  try{
   if(!path.isAbsolute(stateDir)||!/^[a-f0-9-]{36}$/.test(selection.deviceId??''))throw Error();
   const directory=await fs.lstat(stateDir);
   if(!directory.isDirectory()||directory.isSymbolicLink()||!ownerModeMatches(directory))throw Error();
   // A single observation, never a fake worker heartbeat. A later real
   // worker may publish its own connection status without racing a timer.
   await atomicPrivateWrite(path.join(stateDir,'connection-status.json'),JSON.stringify({
    status:'recovery_required',reasonCode:'UPDATE_CHANNEL_RECOVERY_REQUIRED',
    deviceId:selection.deviceId,processId:process.pid,updatedAt:new Date().toISOString()
   }));
   await syncDirectory(stateDir);
  }catch{
   // Failed diagnostic I/O must not create another launch storm.
   console.error('[personal-commands] MAC_RECOVERY_STATUS_WRITE_FAILED');
  }
  console.error('[personal-commands] UPDATE_CHANNEL_RECOVERY_REQUIRED (executor not started; local recovery monitor only)');
  await stopped;
 }finally{
  clearInterval(timer);process.off('SIGTERM',stop);process.off('SIGINT',stop);
 }
}
