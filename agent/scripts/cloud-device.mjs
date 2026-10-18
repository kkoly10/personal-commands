import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {windowsHelper,windowsProviders} from '../src/platform/windows.mjs';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {keychainToken} from '../src/mcp-auth.mjs';
import {rpc} from './mcp-client.mjs';
import {hubRequest} from '../src/devices/transport.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
const mac=process.platform==='darwin';
const dir=process.env.PC_DEVICE_STATE??path.join(os.homedir(),mac?'.komlan-agent/devices/cloud':'.personal-commands-device');
await fs.mkdir(dir,{recursive:true});
export async function readSecret(name){
 if(mac)return JSON.parse(keychainToken('personal-commands-cloud-'+name,os.userInfo().username));
 return JSON.parse(await windowsHelper('secret',await fs.readFile(path.join(dir,name==='owner'?'cloud-service.dpapi':'cloud-connection.dpapi'),'utf8'),['-Action','unprotect']));
}
async function writeConnection(value){
 if(mac){const source=fileURLToPath(new URL('../native/StoreConnectionSecret.swift',import.meta.url));const p=spawnSync('/usr/bin/swift',[source,'personal-commands-cloud-device'],{input:JSON.stringify(value),encoding:'utf8',timeout:60000});if(p.status!==0)throw Error('KEYCHAIN_STORE_FAILED');}
 else await fs.writeFile(path.join(dir,'cloud-connection.dpapi'),await windowsHelper('secret',JSON.stringify(value),['-Action','protect']),{flag:'wx'});
}
let runtime,capabilities;
if(mac){
 const listed=(await rpc('tools/list')).tools.filter(t=>!t.name.startsWith('devices.'));capabilities=listed.map(t=>t.name);
 runtime={call:async(tool,args)=>{
  const result=await rpc('tools/call',{name:tool,arguments:args});const block=result.content.find(c=>c.type==='text');let value;try{value=JSON.parse(block?.text??'null');}catch{value={text:block?.text};}
  const image=result.content.find(c=>c.type==='image');if(image)value={...value,data:image.data,mimeType:image.mimeType};
  return value;
 }};
}else{
 process.env.AGENT_STATE_DIR=path.join(dir,'runtime');process.env.ACCESS_SCOPE='home';process.env.AGENT_MODE='developer';process.env.ENABLE_SCREEN_CAPTURE='true';process.env.MAX_READ_BYTES='2097152';
 const config=await loadConfig();config.protectedRoots.push(dir,fileURLToPath(new URL('../',import.meta.url)));runtime=new AgentRuntime(config,{capabilityProviders:windowsProviders(config)});if(process.argv[2]==='run')await runtime.init();capabilities=runtime.listTools().filter(t=>t.availability.supported).map(t=>t.name);
}
const action=process.argv[2];
if(action==='enroll'){
 const owner=await readSecret('owner'),url=process.argv[3]??owner.url;if(!url)throw Error('CLOUD_URL_REQUIRED');
 const existing=mac?(()=>{try{return keychainToken('personal-commands-cloud-device',os.userInfo().username);}catch{return null;}})():await fs.readFile(path.join(dir,'cloud-connection.dpapi'),'utf8').catch(()=>null);
 if(existing)throw Error('CLOUD_ALREADY_ENROLLED');
 const invitation=await hubRequest({url,token:owner.token??owner.owner},'/admin/invite',{body:{label:mac?'Komlan’s Mac':'Komlan’s Windows PC',platform:process.platform}});
 const enrollment=await hubRequest({url,token:'pairing'},'/enroll',{body:{...invitation,platform:process.platform,hostname:os.hostname(),capabilities}});
 await writeConnection({url,...enrollment});console.log(JSON.stringify({enrolled:true,deviceId:enrollment.deviceId,capabilities:capabilities.length}));await runtime.close?.();
}else if(action==='run'){
 const connection=await readSecret('device');await hubRequest(connection,`/devices/${connection.deviceId}/announce`,{body:{hostname:os.hostname(),capabilities}});
 const worker=new DeviceWorker({config:connection,runtime,stateDir:dir});for(const signal of ['SIGTERM','SIGINT'])process.on(signal,async()=>{worker.stop();await runtime.close?.();process.exit(0);});
 try{await worker.run();}finally{await runtime.close?.();}
}else throw Error('Use cloud-device.mjs enroll [url] or run');
