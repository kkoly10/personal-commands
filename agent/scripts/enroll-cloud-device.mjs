import os from 'node:os';
import path from 'node:path';
import {windowsProviders} from '../src/platform/windows.mjs';
import {windowsOwnerEnvironment} from '../src/platform/windows-profile.mjs';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {connectCompanion,companionTools,readConnection} from '../src/companion/connection.mjs';

// Reuse the durable pairing journal. A consumed invitation with an unknown
// result is never silently retried by a second installer invocation.
try{
 if(process.platform!=='win32')throw Object.assign(Error(),{code:'WINDOWS_REQUIRED'});
 if(process.argv.length!==3)throw Object.assign(Error(),{code:'CONNECTION_FILE_REQUIRED'});
 const stateDir=process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device');
 if(process.argv[2]==='--check'){
  const saved=await readConnection(stateDir);console.log(JSON.stringify({configured:true,deviceId:saved.deviceId,reachability:'not_probed'}));
 }else{
  Object.assign(process.env,windowsOwnerEnvironment(path.join(stateDir,'runtime')));
  const config=await loadConfig(),runtime=new AgentRuntime(config,{capabilityProviders:windowsProviders(config)});
  console.log(JSON.stringify(await connectCompanion({file:process.argv[2],stateDir,tools:companionTools(runtime)})));
 }
}catch(e){console.error(JSON.stringify({error:{code:e.code??'PAIRING_FAILED'}}));process.exitCode=1;}
