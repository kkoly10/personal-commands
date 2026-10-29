import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {windowsHelper,windowsProviders} from '../src/platform/windows.mjs';
import {windowsOwnerEnvironment} from '../src/platform/windows-profile.mjs';
import {loadConfig} from '../src/config.mjs';
import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';
import {createMeshKvmSidecar} from '../src/devices/mesh-kvm-sidecar.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));

async function connection(stateDir){
 const file=path.join(stateDir,'cloud-connection.dpapi'),stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<16||stat.size>16384)fail('MESH_KVM_CONNECTION_INVALID');
 let value;
 try{value=JSON.parse(await windowsHelper('secret',await fs.readFile(file,'utf8'),['-Action','unprotect']));}
 catch{fail('MESH_KVM_CONNECTION_INVALID');}
 if(!uuid.test(value?.deviceId??'')||typeof value.token!=='string'||value.token.length<24)fail('MESH_KVM_CONNECTION_INVALID');
 return value;
}

async function writeStatus(stateDir,value){
 const file=path.join(stateDir,'mesh-kvm-sidecar-status.json'),temp=file+'.'+randomUUID()+'.tmp';
 try{await fs.writeFile(temp,JSON.stringify(value),{mode:0o600,flag:'wx'});await fs.rename(temp,file);}
 finally{await fs.rm(temp,{force:true}).catch(()=>{});}
}

export async function runMeshKvmSidecar(stateArg=process.argv[2]??process.env.PC_DEVICE_STATE){
 if(process.platform!=='win32')fail('WINDOWS_REQUIRED');
 const stateDir=await fs.realpath(stateArg??path.join(os.homedir(),'.personal-commands-device'));
 if(!(await fs.lstat(stateDir)).isDirectory())fail('MESH_KVM_STATE_INVALID');
 const saved=await connection(stateDir);
 Object.assign(process.env,windowsOwnerEnvironment(path.join(stateDir,'runtime')));
 const config=await loadConfig();
 if(!config.release)config.controlBasis='owner_selected_windows_install';
 // The user may select Full after this separate task starts. Keep the runtime
 // in the dynamic owner-verified profile; the authority re-reads the local
 // selection for every call, and the sidecar adds its own pre/post gate.
 config.mode='full';
 config.policyProfile='personal_trusted_owner';
 config.authorizationPolicyEnforced=true;
 config.deviceConnectionStateDir=stateDir;
 config.protectedRoots.push(stateDir,root);
 // Reduce unrelated configured capabilities where possible. The dynamic owner
 // policy can enable some flags after Full is selected, so the signed-loopback
 // allowlist remains the definitive screen/UI boundary.
 for(const flag of ['enableProcessExecution','enableHostShell','enableTerminalApp',
  'enableClipboard','enableBrowserControl','enableFaceTime','enableDownloads',
  'enableAppManagement','enableCredentialBroker','enableMailAutomation',
  'enableAppleScript','allowGitPush','allowNetworkCommands','allowAppUpdates',
  'allowAppInstalls','allowMailSend','allowCatastrophic'])config[flag]=false;
 // This process runs beside the ordinary worker. Separate runtime authority,
 // receipt and audit files prevent it from taking over the worker's journal.
 config.deviceAuthorityKey+=':mesh-kvm:'+stateDir.toLowerCase();
 config.idempotencyFile=path.join(stateDir,'mesh-kvm-idempotency.jsonl');
 config.auditLogFile=path.join(stateDir,'mesh-kvm-audit.jsonl');
 const runtime=windowsCloudRuntime(config,{deviceToken:saved.token,capabilityProviders:windowsProviders(config)});
 await runtime.agent.init();
 const sidecar=createMeshKvmSidecar({runtime,config,connectionDir:stateDir,deviceId:saved.deviceId,
  report:value=>writeStatus(stateDir,{...value,processId:process.pid,installRoot:root})});
 try{
  await sidecar.start();
  await new Promise(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve);});
 }finally{await sidecar.close();await runtime.close();}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 runMeshKvmSidecar().catch(error=>{console.error(typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(error.code)?error.code:'MESH_KVM_START_FAILED');process.exitCode=1;});
}
