import fs from 'node:fs/promises';
import fsSync,{constants} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {AgentError} from '../errors.mjs';
import {shellInvocation} from './contracts.mjs';
import {assertWindowsProcessHost,windowsProcessHostPath} from './windows-process-preflight.mjs';

const helper=fileURLToPath(new URL('./windows-maintenance.ps1',import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=(code,message=code)=>new AgentError(message,code);
export const maintenancePlans=Object.freeze(['probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset']);
const stepCommands={portable_os_reset:['registry.portable_os_reset'],probe:[],image_check:['dism.exe'],image_scan:['dism.exe'],image_repair:['dism.exe'],system_verify:['sfc.exe'],system_repair:['dism.exe','sfc.exe']};
const terminalStates=new Set(['completed','failed','cancelled']);
const allowedStates=new Set([...terminalStates,'submitted','elevation_requested','running']);
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9:_.-]{7,127}$/;

export async function readWindowsPrivileges({runtimePid=process.pid,platform=process.platform,stateDir}={}){
 if(platform!=='win32')return {platform,administratorExecution:'not_applicable',elevated:null};
 const result=await new Promise((resolve,reject)=>{const child=execFile(shellInvocation('', 'win32').executable,
  ['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,'-Mode','Inspect','-RuntimePid',String(runtimePid),...(stateDir?['-StateDirectory',stateDir]:[])],
  {windowsHide:true,timeout:8000,maxBuffer:8192,encoding:'utf8'},(error,stdout)=>{if(error)return reject(fail('WINDOWS_PRIVILEGE_PROBE_FAILED'));try{resolve(JSON.parse(stdout.replace(/^\uFEFF/,'')));}catch{reject(fail('WINDOWS_PRIVILEGE_PROBE_FAILED'));}});child.stdin.on('error',()=>{});child.stdin.end();});
 if(result?.version!==1||typeof result.elevated!=='boolean'||result.subjectPid!==runtimePid||!/^\d{10,30}$/.test(result.subjectStartTicks??''))throw fail('WINDOWS_PRIVILEGE_PROBE_FAILED');
 return {...result,platform:'win32',administratorExecution:result.elevated||result.broker?.ready===true?'ready':'executor_not_enrolled_or_unverified',connectionLoginGrantsAdministrator:false};
}
async function readObject(file){
 let handle;
 try{const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||before.size>32768)throw Error('invalid receipt');handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const after=await handle.stat();if(after.dev!==before.dev||after.ino!==before.ino)throw Error('receipt changed');return JSON.parse(await handle.readFile('utf8'));}
 catch(error){if(error.code==='ENOENT')return null;throw fail('MAINTENANCE_RECEIPT_INVALID');}
 finally{await handle?.close();}
}
async function writeNew(file,value){const handle=await fs.open(file,'wx',0o600);try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}}
function defaultLaunch({taskRoot,requestSha256,onExit,brokerReady}){
 if(brokerReady)return {pid:null,existingBroker:true};
 const child=spawn(shellInvocation('', 'win32').executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,'-Mode','Execute','-TaskRoot',taskRoot,'-RequestSha256',requestSha256],{windowsHide:true,stdio:'ignore'});
 child.once('error',()=>onExit({exitCode:null,reasonCode:'MAINTENANCE_LAUNCH_FAILED'}));
 child.once('exit',(exitCode,signal)=>onExit({exitCode,signal}));
 child.unref();return {pid:child.pid??null,stopLauncher:()=>{try{child.kill();}catch{}}};
}

// One durable owner-scoped request -> one native elevation attempt -> one fixed
// batch. The batch retains the original task consent. No permanent admin service,
// credentials, arbitrary elevated script or agent permission toggle is created.
export class WindowsMaintenance {
 constructor(config,{probe=readWindowsPrivileges,launch=defaultLaunch,hostPath=windowsProcessHostPath}={}){this.config=config;this.probe=probe;this.launch=launch;this.hostPath=hostPath;this.active=new Map();this.closed=false;this.checking=false;this.monitor=setInterval(()=>this.renewLeases(),750);this.monitor.unref();}
 key(operationId,context){if(!idPattern.test(operationId??''))throw fail('INVALID_ARGUMENT');if(typeof context?.ownerClientId!=='string'||!context.ownerClientId)throw fail('CLIENT_AUTHENTICATION_REQUIRED');return hash(context.ownerClientId+'\0'+operationId);}
 root(id){return path.join(this.config.stateDir,'maintenance',id);}
 async privileges(){return this.probe({platform:this.config.platform??process.platform,stateDir:this.config.stateDir});}
 async writeLease(root,id){const temp=path.join(root,'lease-'+randomUUID()+'.tmp');await writeNew(temp,{version:1,id,expiresAt:Date.now()+5000});await fs.rename(temp,path.join(root,'lease.json'));}
 async renewLeases(){if(this.closed||this.checking)return;this.checking=true;try{for(const [id,task] of this.active){try{const result=await readObject(path.join(task.root,'result.json'));if(result&&terminalStates.has(result.state)){this.active.delete(id);continue;}await task.check();await this.writeLease(task.root,id);}catch{task.cancel();this.active.delete(id);}}}finally{this.checking=false;}}
 async request(operationId,context){const id=this.key(operationId,context),root=this.root(id),request=await readObject(path.join(root,'request.json'));if(!request)throw fail('MAINTENANCE_NOT_FOUND');if(request.id!==id||request.version!==1||request.ownerHash!==hash(context.ownerClientId)||!maintenancePlans.includes(request.plan)||request.fingerprint!==hash(request.plan))throw fail('MAINTENANCE_RECEIPT_INVALID');return {id,root,request};}
 async status({operationId},context){
  const {id,root,request}=await this.request(operationId,context),result=await readObject(path.join(root,'result.json'));
  if(result){if(result.version!==1||result.id!==id||result.fingerprint!==request.fingerprint||result.plan!==request.plan||!allowedStates.has(result.state)||!Array.isArray(result.steps)||result.steps.length>stepCommands[request.plan].length||typeof result.elevatedObserved!=='boolean'||result.steps.some((s,i)=>!s||s.index!==i||s.command!==stepCommands[request.plan][i]||!Number.isInteger(s.exitCode))||result.state==='completed'&&(result.elevatedObserved!==true||result.steps.length!==stepCommands[request.plan].length||result.steps.some(s=>![0,3010].includes(s.exitCode))))throw fail('MAINTENANCE_RECEIPT_INVALID');
   if(terminalStates.has(result.state))this.active.delete(id);
   return {operationId,plan:request.plan,state:result.state,pending:!terminalStates.has(result.state),reasonCode:result.reasonCode??null,elevatedObserved:result.elevatedObserved===true,steps:result.steps.map(s=>({index:s.index,command:s.command,exitCode:s.exitCode,restartRequired:s.restartRequired===true,...(s.command==='registry.portable_os_reset'?{registryValueVerified:s.registryValueVerified===true,changed:s.changed===true,before:s.before,after:s.after,backupCreated:s.backupCreated===true,backupSha256:s.backupSha256??null}:{})})),completionScope:'OS_COMMAND_EXIT',requestedOutcomeVerified:false};
  }
  const launch=await readObject(path.join(root,'launcher.json'));
  if(launch&&(launch.exitCode!==0||launch.reasonCode))return {operationId,plan:request.plan,state:'failed',pending:false,reasonCode:launch.reasonCode??'MAINTENANCE_LAUNCH_FAILED',requestedOutcomeVerified:false};
  return {operationId,plan:request.plan,state:'submitted',pending:true,effectOutcome:'unconfirmed',elevation:request.executorBasis,requestedOutcomeVerified:false,instruction:'Inspect this same operation with system.maintenance.status. Do not submit a new operation to retry an unconfirmed result.'};
 }
 async run({operationId,plan,expectedHostname},context){
  if((this.config.platform??process.platform)!=='win32')throw fail('WINDOWS_REQUIRED');
  if(this.closed)throw fail('AGENT_CLOSED');
  if(!maintenancePlans.includes(plan))throw fail('INVALID_ARGUMENT');
  if(['image_repair','system_repair'].includes(plan)&&(context.effectiveConfig??this.config).allowNetworkCommands!==true)throw fail('NETWORK_COMMANDS_DISABLED','Image repair can access Windows Update; the existing network policy does not allow it.');
  if(plan==='portable_os_reset'&&(typeof expectedHostname!=='string'||expectedHostname.toLowerCase()!==String(this.config.hostname).toLowerCase()))throw fail('MAINTENANCE_TARGET_REQUIRED');
  const id=this.key(operationId,context),root=this.root(id),existing=await readObject(path.join(root,'request.json'));
  if(existing){if(existing.plan!==plan)throw fail('MAINTENANCE_CONFLICT');return {...await this.status({operationId},context),idempotentReplay:true};}
  await context.assertActive?.();
  assertWindowsProcessHost(this.hostPath);
  const observed=await this.probe({platform:'win32',stateDir:this.config.stateDir});
  if(typeof observed.elevated!=='boolean'||observed.subjectPid!==process.pid||!/^\d{10,30}$/.test(observed.subjectStartTicks??''))throw fail('WINDOWS_PRIVILEGE_PROBE_FAILED');
  const brokerReady=observed.broker?.ready===true;
  if(!observed.elevated&&!brokerReady)throw fail('WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED','No existing verified administrator executor is available. No new sign-in or desktop approval was requested, and no repair was dispatched.');
  if(brokerReady&&observed.broker.sourceSha256!==hash(await fs.readFile(helper)))throw fail('WINDOWS_ADMINISTRATOR_EXECUTOR_VERSION_MISMATCH');
  await context.assertActive?.();
  await fs.mkdir(path.dirname(root),{recursive:true,mode:0o700});
  try{await fs.mkdir(root,{mode:0o700});}catch(error){if(error.code==='EEXIST')throw fail('MAINTENANCE_RECONCILIATION_REQUIRED');throw error;}
  const request={version:1,id,ownerHash:hash(context.ownerClientId),plan,networkAllowed:(context.effectiveConfig??this.config).allowNetworkCommands===true,fingerprint:hash(plan),createdAt:new Date().toISOString(),deadline:Date.now()+2*60*60*1000,parentPid:process.pid,parentStartTicks:observed.subjectStartTicks,expectedHostname:expectedHostname??this.config.hostname,leaseRequired:true,executorBasis:brokerReady?'existing_enrolled_executor':'existing_elevated_token',portableLibrarySha256:hash(await fs.readFile(new URL('./windows-portable-os.ps1',import.meta.url))),helperSha256:hash(await fs.readFile(helper)),processHostSha256:hash(await fs.readFile(this.hostPath)),stopPaths:[this.config.killSwitchFile,path.join(this.config.stateDir,'PRIVATE_HUMAN')].filter(Boolean)};
  await writeNew(path.join(root,'request.json'),request);
  // The durable dispatch marker comes before launching. A crash here is an
  // unconfirmed outcome, never permission to show UAC or run the batch twice.
  await this.writeLease(root,id);
  await writeNew(path.join(root,'dispatch.json'),{version:1,id,createdAt:new Date().toISOString()});
  const cancel=()=>{try{fsSync.writeFileSync(path.join(root,'cancel'),'cancelled',{flag:'wx',mode:0o600});}catch{}};
  try{
   await context.assertActive?.();
   const launcher=this.launch({taskRoot:root,brokerReady,requestSha256:hash(JSON.stringify(request)),onExit:record=>writeNew(path.join(root,'launcher.json'),record).catch(()=>{})});
   this.active.set(id,{owner:context.ownerClientId,actorKind:context.actorKind,cancel,launcher,root,check:async()=>{await context.assertActive?.();await context.recheckAuthorization?.();}});
   await context.assertActive?.();
  }catch(error){cancel();throw error;}
  return this.status({operationId},context);
 }
 async cancel({operationId},context){const {id,root}=await this.request(operationId,context);const before=await this.status({operationId},context);if(terminalStates.has(before.state))return {...before,cancellationRequested:false};try{await fs.writeFile(path.join(root,'cancel'),'cancelled',{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}return {...before,cancellationRequested:true,cancellationConfirmed:false,instruction:'Read the same operation status for actual cancellation; committed repairs are not rolled back.'};}
 cancelOwner(owner){for(const task of this.active.values())if(task.owner===owner){task.cancel();task.launcher?.stopLauncher?.();}}
 cancelAll({includeHuman=false}={}){for(const task of this.active.values())if(includeHuman||task.actorKind!=='human'){task.cancel();task.launcher?.stopLauncher?.();}}
 close(){this.closed=true;clearInterval(this.monitor);this.cancelAll({includeHuman:true});}
}
