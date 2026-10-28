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
import {startOptionalMeshListener} from '../src/devices/optional-mesh-listener.mjs';
import {runAnnouncedWorker} from '../src/devices/announced-worker.mjs';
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
 let agent;if(process.argv[2]==='run'){const connection=await readSecret('device');runtime=windowsCloudRuntime(config,{deviceToken:connection.token,capabilityProviders:windowsProviders(config)});agent=runtime.agent;await agent.init();}
 else{agent=new AgentRuntime(config,{capabilityProviders:windowsProviders(config)});runtime={call:(...args)=>dispatchRuntime(agent,...args),close:()=>agent.close()};}
 statusMetadata=async()=>{const effective=await effectiveAuthorizationConfig(config,agent.ownerAuthority),selection=await readLocalControl(config.stateDir);return {control:{configuredMode:config.mode,effectiveMode:effective.mode,selectionReason:selection.reasonCode,sourceCommit:config.release?.sourceCommit??null}};};
 tools=[...agent.listTools().filter(t=>t.availability.supported),...extraCatalog];capabilities=tools.map(t=>t.name);
}
const action=process.argv[2];
if(action==='enroll'){
 const owner=await readSecret('owner'),url=process.argv[3]??owner.url;if(!url)throw Error('CLOUD_URL_REQUIRED');
 const existing=await fs.readFile(path.join(dir,mac?'device.json':'cloud-connection.dpapi'),'utf8').catch(()=>null);
 if(existing)throw Error('CLOUD_ALREADY_ENROLLED');
 const invitation=await hubRequest({url,token:owner.token??owner.owner},'/admin/invite',{body:{label:mac?'Komlan’s Mac':'Komlan’s Windows PC',platform:process.platform}});
 const enrollment=await hubRequest({url,token:'pairing'},'/enroll',{body:{...invitation,platform:process.platform,hostname:os.hostname(),capabilities,tools}});
 await writeConnection({url,...enrollment});console.log(JSON.stringify({enrolled:true,deviceId:enrollment.deviceId,capabilities:capabilities.length}));await runtime.close?.();
}else if(action==='run'){
 const connection=await readSecret('device');const worker=new DeviceWorker({config:connection,runtime,stateDir:dir,statusMetadata,heartbeat:session=>hubRequest(connection,`/devices/${connection.deviceId}/heartbeat`,{body:{session}})});
 let recovery=null;
 const recoveryStatus=async code=>{if(!mac)await fs.writeFile(path.join(dir,'mesh-recovery-status.json'),JSON.stringify({at:new Date().toISOString(),code}),{mode:0o600}).catch(()=>{});};
 const activateRecovery=async credential=>{
  if(mac||!credential)return;
  if(recovery){recovery.rotateCredential(credential);return;}
  recovery=await startOptionalMeshListener({
   createListener:()=>createMeshRecoveryLoopback({runtime,deviceId:connection.deviceId,credential,stateDir:dir}),
   report:recoveryStatus
  });
 };
 if(!mac){
  try{await activateRecovery(await readMeshRecoveryKey({stateDir:dir,deviceId:connection.deviceId}));}
  catch(error){await recoveryStatus(error.code??'MESH_RECOVERY_CREDENTIAL_INVALID');}
 }
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,async()=>{worker.stop();await recovery?.close();await runtime.close?.();process.exit(0);});
 try{
  await runAnnouncedWorker({worker,
   announce:()=>hubRequest(connection,`/devices/${connection.deviceId}/announce`,{body:{hostname:os.hostname(),capabilities,tools,session:worker.session}}),
   afterAnnounce:async()=>{if(!mac)try{await activateRecovery(await provisionMeshRecoveryKey({stateDir:dir,connection,session:worker.session}));}catch(error){await recoveryStatus(error.code??'MESH_RECOVERY_PROVISION_FAILED');}}
  });
  if(!mac)process.exitCode=terminalWorkerExitCode(worker.terminalReason);
 }finally{await recovery?.close();await runtime.close?.();}
}else throw Error('Use cloud-device.mjs enroll [url] or run');
