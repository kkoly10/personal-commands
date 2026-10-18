import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
const state=process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device');
try{if(await fs.access(path.join(state,'cloud-connection.dpapi')).then(()=>true,()=>false)){process.argv[2]='run';await import('./cloud-device.mjs');}else await import('./device-worker.mjs');}
catch(error){
  await fs.mkdir(state,{recursive:true});
  await fs.writeFile(path.join(state,'startup-error.json'),JSON.stringify({at:new Date().toISOString(),code:error.code??'DEVICE_STARTUP_FAILED',message:String(error.message).replace(/Bearer\s+\S+|sk-[A-Za-z0-9_-]+/g,'[REDACTED]')}));
  process.exitCode=1;
}
