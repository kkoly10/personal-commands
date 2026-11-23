import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {windowsHelper,windowsProviders} from '../src/platform/windows.mjs';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {rpc} from './mcp-client.mjs';
import {hubRequest} from '../src/devices/transport.mjs';
import {DeviceWorker,terminalWorkerExitCode} from '../src/devices/worker.mjs';
import {windowsOwnerEnvironment} from '../src/platform/windows-profile.mjs';
import {dispatchRuntime,extraTools} from '../src/devices/runtime-worker.mjs';
import extraCatalog from '../protocol/device-extra-tools.json' with {type:'json'};
import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';
import {effectiveAuthorizationConfig} from '../src/authorization/effective-config.mjs';
import {readLocalControl} from '../src/authorization/local-consent.mjs';
import {readMeshRecoveryKey,provisionMeshRecoveryKey} from '../src/devices/mesh-recovery-key.mjs';
import {createMeshRecoveryLoopback} from '../src/devices/mesh-recovery-loopback.mjs';
import {runAnnouncedWorker} from '../src/devices/announced-worker.mjs';
import {createMeshRecoveryLifecycle} from '../src/devices/mesh-recovery-lifecycle.mjs';
import {loadInstalledHostConfig} from '../src/companion/bootstrap-config.mjs';
import {runInstalledCloudHost} from '../src/companion/installed-entry.mjs';
import {runLegacyWindowsDevice} from '../src/companion/windows-device-drain.mjs';
const mac=process.platform==='darwin';
const dir=process.env.PC_DEVICE_STATE??path.join(os.homedir(),mac?'.komlan-agent/devices/cloud':'.personal-commands-device');
await fs.mkdir(dir,{recursive:true});
export async function readSecret(name){
 if(mac)return JSON.parse(await fs.readFile(path.join(dir,name+'.json'),'utf8'));
 return JSON.parse(await windowsHelper('secret',await fs.readFile(path.join(dir,name==='owner'?'cloud-service.dpapi':'cloud-connection.dpapi'),'utf8'),['-Action','unprotect']));
}
async function writeConnection(value){
 if(mac)await fs.writeFile(path.join(dir,'device.json'),JSON.stringify(value),{mode:0o600,flag:'wx'});
 else await fs.writeFile(path.join(dir,'cloud-connection.dpapi'),await windowsHelper('secret',JSON.stringify(value),['-Action','protect']),{flag:'wx'});
}
let runtime,capabilities,tools,statusMetadata;
if(mac){
 const listed=(await rpc('tools/list')).tools.filter(t=>!t.name.startsWith('devices.'));tools=listed;capabilities=listed.map(t=>t.name);
 runtime={call:async(tool,args)=>{
  const result=await rpc('tools/call',{name:tool,arguments:args});const block=result.content.find(c=>c.type==='text');let value;try{value=JSON.parse(block?.text??'null');}catch{value={text:block?.text};}
  const image=result.content.find(c=>c.type==='image');if(image)value={...value,data:image.data,mimeType:image.mimeType};
  return value;
 }};
}else{
 Object.assign(process.env,windowsOwnerEnvironment(path.join(dir,'runtime')));
 const config=await loadConfig();if(!config.release)config.controlBasis='owner_selected_windows_install';config.deviceConnectionStateDir=dir;config.protectedRoots.push(dir,fileURLToPath(new URL('../',import.meta.url)));
 const bootstrap=process.argv[2]==='run'?await loadInstalledHostConfig(config,{readConnection:()=>readSecret('device')}):null;
 if(bootstrap){const result=await runInstalledCloudHost(config,bootstrap);process.exitCode=result.exitCode;}
 let agent;if(bootstrap)runtime=null;
 else if(process.argv[2]==='run'){const connection=await readSecret('device');runtime=windowsCloudRuntime(config,{deviceToken:connection.token,capabilityProviders:windowsProviders(config)});agent=runtime.agent;await agent.init();}
 else{agent=new AgentRuntime(config,{capabilityProviders:windowsProviders(config)});runtime={call:(...args)=>dispatchRuntime(agent,...args),close:()=>agent.close()};}
 if(agent){statusMetadata=async()=>{const effective=await effectiveAuthorizationConfig(config,agent.ownerAuthority),selection=await readLocalControl(config.stateDir);return {control:{configuredMode:config.mode,effectiveMode:effective.mode,selectionReason:selection.reasonCode,sourceCommit:config.release?.sourceCommit??null}};};
 tools=[...agent.listTools().filter(t=>t.availability.supported),...extraCatalog];capabilities=tools.map(t=>t.name);}
}
const action=process.argv[2];
if(action==='enroll'){
 const owner=await readSecret('owner'),url=process.argv[3]??owner.url;if(!url)throw Error('CLOUD_URL_REQUIRED');
 const existing=await fs.readFile(path.join(dir,mac?'device.json':'cloud-connection.dpapi'),'utf8').catch(()=>null);
 if(existing)throw Error('CLOUD_ALREADY_ENROLLED');
 const invitation=await hubRequest({url,token:owner.token??owner.owner},'/admin/invite',{body:{label:mac?'Komlan’s Mac':'Komlan’s Windows PC',platform:process.platform}});
 const enrollment=await hubRequest({url,token:'pairing'},'/enroll',{body:{...invitation,platform:process.platform,hostname:os.hostname(),capabilities,tools}});
 await writeConnection({url,...enrollment});console.log(JSON.stringify({enrolled:true,deviceId:enrollment.deviceId,capabilities:capabilities.length}));await runtime.close?.();
}else if(action==='run'&&runtime){
 const connection=await readSecret('device');const worker=new DeviceWorker({config:connection,runtime,stateDir:dir,statusMetadata,heartbeat:session=>hubRequest(connection,`/devices/${connection.deviceId}/heartbeat`,{body:{session}})});
 const recovery=mac?null:createMeshRecoveryLifecycle({
  readCached:()=>readMeshRecoveryKey({stateDir:dir,deviceId:connection.deviceId}),
  provision:()=>provisionMeshRecoveryKey({stateDir:dir,connection,session:worker.session}),
  createListener:credential=>createMeshRecoveryLoopback({runtime:{...runtime,call:(...args)=>{
   if(worker.stopped)throw Object.assign(Error(),{code:'DEVICE_WORKER_STOPPED'});
   return runtime.call(...args);
  }},deviceId:connection.deviceId,credential,stateDir:dir}),
  report:state=>fs.writeFile(path.join(dir,'mesh-recovery-status.json'),JSON.stringify(state),{mode:0o600}),
  isStopped:()=>worker.stopped,onTerminal:code=>worker.stop(code)
 });
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,async()=>{worker.stop();await recovery?.close();await runtime.close?.();process.exit(0);});
 const run=async()=>{
  await recovery?.start();
  await runAnnouncedWorker({worker,
   announce:()=>hubRequest(connection,`/devices/${connection.deviceId}/announce`,{body:{hostname:os.hostname(),capabilities,tools,session:worker.session}}),
   afterAnnounce:()=>recovery?.announced()
  });
 };
 if(mac)try{await run();}finally{await runtime.close?.();}
 else{
  await runLegacyWindowsDevice({stateDir:dir,worker,agent:runtime.agent,recovery,run});
  process.exitCode=terminalWorkerExitCode(worker.terminalReason);
 }
}else if(action!=='run')throw Error('Use cloud-device.mjs enroll [url] or run');
