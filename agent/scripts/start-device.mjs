import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {terminalWorkerExitCode} from '../src/devices/worker.mjs';
const state=process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device');
try{if(await fs.access(path.join(state,'cloud-connection.dpapi')).then(()=>true,()=>false)){process.argv[2]='run';await import('./cloud-device.mjs');}else await import('./device-worker.mjs');}
catch(error){
  await fs.mkdir(state,{recursive:true});
  // Tie this failure to the worker, not an arbitrary earlier installation.
  // Keep messages/command lines/credentials out of first-party diagnostics.
  await fs.writeFile(path.join(state,'startup-error.json'),JSON.stringify({at:new Date().toISOString(),processId:process.pid,phase:'startup_or_worker',code:typeof error.code==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)?error.code:'DEVICE_STARTUP_FAILED'}));
  process.exitCode=terminalWorkerExitCode(error.code)||1;
}
