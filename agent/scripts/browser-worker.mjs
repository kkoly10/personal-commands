import fs from 'node:fs/promises';
import path from 'node:path';
import {loadConfig} from '../src/config.mjs';
import {createBrowserCloudWorker} from '../src/browser/cloud-worker.mjs';

// Enrollment uses the existing one-use device invitation outside this process.
// Keep the provider/owner token on the control plane. The file contains only
// this enrolled worker's {url, deviceId, token} and is never printed.
let runtime;
try{
  if(process.platform!=='linux')throw Object.assign(Error(),{code:'BROWSER_WORKER_LINUX_REQUIRED'});
  const file=process.env.PC_BROWSER_CONNECTION_FILE;
  if(!file||!path.isAbsolute(file))throw Object.assign(Error(),{code:'BROWSER_WORKER_CONNECTION_REQUIRED'});
  const stat=await fs.stat(file);if(!stat.isFile()||stat.size>16384)throw Object.assign(Error(),{code:'BROWSER_WORKER_CONNECTION_INVALID'});
  const connection=JSON.parse(await fs.readFile(file,'utf8')),url=new URL(connection.url);
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!/^[a-f0-9-]{36}$/.test(connection.deviceId??'')||typeof connection.token!=='string'||connection.token.length<24)throw Object.assign(Error(),{code:'BROWSER_WORKER_CONNECTION_INVALID'});
  const config=await loadConfig();config.managedBrowserHeadless=true;
  runtime=await createBrowserCloudWorker({config,connection,stateDir:path.dirname(file)});
  await runtime.announce();console.log(JSON.stringify({event:'browser-worker-ready',deviceId:connection.deviceId,readiness:runtime.readiness,sourcePackage:'BROWSER-WORKER.json'}));
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{runtime.close().catch(()=>{process.exitCode=1;});});
  await runtime.worker.run();
}catch(error){console.error(JSON.stringify({event:'browser-worker-failed',code:error.code??'BROWSER_WORKER_FAILED'}));process.exitCode=1;}
finally{await runtime?.close();}
