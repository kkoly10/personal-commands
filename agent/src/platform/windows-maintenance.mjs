import fs from 'node:fs/promises';
import fsSync,{constants} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {AgentError} from '../errors.mjs';
import {normalizeAdminOperation,verifiedAdminResult,adminOperationKinds} from './windows-admin-operations.mjs';
import {shellInvocation} from './contracts.mjs';
import {windowsPowerShellChildEnv} from './windows-powershell-environment.mjs';
import {assertWindowsProcessHost,windowsProcessHostPath} from './windows-process-preflight.mjs';

const helper=fileURLToPath(new URL('./windows-maintenance.ps1',import.meta.url));
const wakeHelper=fileURLToPath(new URL('./windows-maintenance-wake.ps1',import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
const fail=(code,message=code)=>new AgentError(message,code);
export const maintenancePlans=Object.freeze(['probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset','signed_driver_install','upgrade_diagnostics','admin_operation']);
const stepCommands={portable_os_reset:['registry.portable_os_reset'],probe:[],image_check:['dism.exe'],image_scan:['dism.exe'],image_repair:['dism.exe'],system_verify:['sfc.exe'],system_repair:['dism.exe','sfc.exe'],signed_driver_install:['windows.driver_update'],upgrade_diagnostics:['windows.upgrade_diagnostics'],admin_operation:['windows.admin_operation']};
const terminalStates=new Set(['completed','failed','cancelled']);
const allowedStates=new Set([...terminalStates,'submitted','running']);
const bases=new Set(['existing_enrolled_executor','existing_elevated_token']);
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9:_.-]{7,127}$/;
const hex64=/^[a-f0-9]{64}$/;
const reservedSegment=/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
// The protected worker independently verifies the pinned archive, Windows
// catalog trust, exact PnP target and installed INF readback. The queue never
// supplies executable code, command arguments or an elevation request.
function driverFields({driverZipPath,driverZipSha256,driverInfPath,deviceHardwareId,expectedHostname},hostname){
 if(typeof expectedHostname!=='string'||expectedHostname.toLowerCase()!==String(hostname).toLowerCase())throw fail('MAINTENANCE_TARGET_REQUIRED');
 if(typeof driverZipPath!=='string'||driverZipPath.length>1024||!/^([a-zA-Z]:\\)[^\u0000-\u001f"*?<>|]*\.zip$/i.test(driverZipPath)||path.win32.normalize(driverZipPath)!==driverZipPath)throw fail('INVALID_ARGUMENT');
 if(typeof driverZipSha256!=='string'||!hex64.test(driverZipSha256))throw fail('INVALID_ARGUMENT');
 if(typeof driverInfPath!=='string'||driverInfPath.length>512||!/\.inf$/i.test(driverInfPath)||driverInfPath.includes('\\')||driverInfPath.split('/').some(p=>!p||p==='.'||p==='..'||/[. ]$|[:\u0000-\u001f"*?<>|]/.test(p)||reservedSegment.test(p)))throw fail('INVALID_ARGUMENT');
 if(typeof deviceHardwareId!=='string'||deviceHardwareId.length>200||!/^[A-Za-z0-9_-]+\\[A-Za-z0-9_&.-]{3,192}$/.test(deviceHardwareId))throw fail('INVALID_ARGUMENT');
 return {driverZipPath,driverZipSha256,driverInfPath,deviceHardwareId:deviceHardwareId.toUpperCase(),expectedHostname};
}
function requestFingerprint(request){
 if(request.plan==='admin_operation'){
  const canonical=JSON.stringify(normalizeAdminOperation(JSON.parse(request.adminOperationJson)));
  if(canonical!==request.adminOperationJson||typeof request.expectedHostname!=='string'||/[\r\n\0]/.test(request.expectedHostname))throw fail('INVALID_ARGUMENT');
  return hash('admin_operation\n'+request.expectedHostname+'\n'+canonical);
 }
 if(request.plan!=='signed_driver_install')return hash(request.plan);
 const {driverZipPath,driverZipSha256,driverInfPath,deviceHardwareId,expectedHostname}=driverFields(request,request.expectedHostname);
 return hash([request.plan,driverZipPath,driverZipSha256,driverInfPath,deviceHardwareId,expectedHostname].join('\0'));
}
const exactKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
function validUpgradeEvidence(e){
 if(!exactKeys(e,['version','captureTime','firmware','secureBoot','tpm','bitlocker','drivers','problemDevices','logs','receiptTruncated'])||e.version!==1||typeof e.captureTime!=='string'||Number.isNaN(Date.parse(e.captureTime))||!['bios','uefi','unknown'].includes(e.firmware)||typeof e.receiptTruncated!=='boolean')return false;
 if(!exactKeys(e.secureBoot,['capability','state','reasonCode'])||!['supported','unsupported','unknown'].includes(e.secureBoot.capability)||!['enabled','disabled','unknown'].includes(e.secureBoot.state)||!['OS_READBACK','LEGACY_FIRMWARE','QUERY_UNAVAILABLE'].includes(e.secureBoot.reasonCode))return false;
 if(e.secureBoot.reasonCode==='OS_READBACK'&&(e.secureBoot.capability!=='supported'||!['enabled','disabled'].includes(e.secureBoot.state)||e.firmware==='bios')||e.secureBoot.reasonCode==='LEGACY_FIRMWARE'&&(e.firmware!=='bios'||e.secureBoot.capability!=='unsupported'||e.secureBoot.state!=='unknown')||e.secureBoot.reasonCode==='QUERY_UNAVAILABLE'&&(e.secureBoot.capability!=='unknown'||e.secureBoot.state!=='unknown'))return false;
 if(!exactKeys(e.tpm,['state','present','ready','version','reasonCode'])||!['present','absent','unknown'].includes(e.tpm.state)||!['2.0','1.2','unknown'].includes(e.tpm.version)||!['OS_READBACK','QUERY_UNAVAILABLE','VERSION_QUERY_UNAVAILABLE'].includes(e.tpm.reasonCode)||![true,false,null].includes(e.tpm.present)||![true,false,null].includes(e.tpm.ready))return false;
 if(e.tpm.reasonCode==='QUERY_UNAVAILABLE'&&(e.tpm.state!=='unknown'||e.tpm.present!==null||e.tpm.ready!==null||e.tpm.version!=='unknown')||e.tpm.reasonCode==='VERSION_QUERY_UNAVAILABLE'&&(e.tpm.state!=='present'||e.tpm.present!==true||typeof e.tpm.ready!=='boolean'||e.tpm.version!=='unknown')||e.tpm.reasonCode==='OS_READBACK'&&(e.tpm.state==='unknown'||e.tpm.present!==(e.tpm.state==='present')||typeof e.tpm.ready!=='boolean'||e.tpm.state==='absent'&&e.tpm.version!=='unknown'))return false;
 if(!exactKeys(e.bitlocker,['state','volumes'])||!['read','unavailable'].includes(e.bitlocker.state)||!Array.isArray(e.bitlocker.volumes)||e.bitlocker.volumes.length>16||e.bitlocker.state==='unavailable'&&e.bitlocker.volumes.length!==0)return false;
 if(e.bitlocker.volumes.some(v=>!exactKeys(v,['drive','protection','conversion','encryptionPercentage'])||!/^([A-Z]:|unnamed)$/.test(v.drive)||!['on','off','unknown'].includes(v.protection)||!['decrypted','encrypting','encrypted','decrypting','paused_encrypting','paused_decrypting','unknown'].includes(v.conversion)||!(v.encryptionPercentage===null||Number.isInteger(v.encryptionPercentage)&&v.encryptionPercentage>=0&&v.encryptionPercentage<=100)))return false;
 if(!exactKeys(e.drivers,['state','truncated','items'])||!['read','unavailable'].includes(e.drivers.state)||typeof e.drivers.truncated!=='boolean'||!Array.isArray(e.drivers.items)||e.drivers.items.length>48||e.drivers.state==='unavailable'&&e.drivers.items.length!==0)return false;
 if(e.drivers.items.some(d=>!exactKeys(d,['hardwareModel','class','inf','provider','version','signed','signer'])||typeof d.hardwareModel!=='string'||d.hardwareModel!==''&&!/^[A-Z0-9_&.+-]+\\[A-Z0-9_&.+-]{3,200}$/.test(d.hardwareModel)||typeof d.class!=='string'||d.class.length>48||typeof d.inf!=='string'||d.inf.length>64||typeof d.provider!=='string'||d.provider.length>72||typeof d.version!=='string'||d.version.length>40||![true,false,null].includes(d.signed)||typeof d.signer!=='string'||d.signer.length>72))return false;
 if(!exactKeys(e.problemDevices,['state','items'])||!['read','unavailable'].includes(e.problemDevices.state)||!Array.isArray(e.problemDevices.items)||e.problemDevices.items.length>24||e.problemDevices.state==='unavailable'&&e.problemDevices.items.length!==0||e.problemDevices.items.some(d=>!exactKeys(d,['hardwareModel','problemCode','class'])||typeof d.hardwareModel!=='string'||d.hardwareModel!==''&&!/^[A-Z0-9_&.+-]+\\[A-Z0-9_&.+-]{3,200}$/.test(d.hardwareModel)||!Number.isInteger(d.problemCode)||d.problemCode<0||d.problemCode>255||typeof d.class!=='string'||d.class.length>48))return false;
 const names=['panther_setuperr','panther_setupact','rollback_setupact','rollback_setupapi_dev','setupapi_dev'];
 if(!Array.isArray(e.logs)||e.logs.length!==names.length||e.logs.some((l,i)=>!exactKeys(l,['name','state','tailBytes','truncated','lines'])||l.name!==names[i]||!['sampled','unavailable','reparse_denied','read_error'].includes(l.state)||!Number.isInteger(l.tailBytes)||l.tailBytes<0||l.tailBytes>4194304||typeof l.truncated!=='boolean'||!Array.isArray(l.lines)||l.lines.length>18||l.state!=='sampled'&&l.lines.length!==0||l.lines.some(line=>typeof line!=='string'||line.length>180||/\r|\n/.test(line)||line!=='[REDACTED_SENSITIVE_LINE]'&&(/password|passphrase|secret|token|authorization|credential|recovery[\s_-]*(?:key|password)|private[\s_-]*key|api[_-]?key|bearer|key[\s_-]*protector/i.test(line)||/(?<![A-Za-z0-9])[A-Za-z0-9_+\/=-]{24,}(?![A-Za-z0-9])/.test(line)))))return false;
 return true;
}

export async function readWindowsPrivileges({runtimePid=process.pid,platform=process.platform,stateDir}={}){
 if(platform!=='win32')return {platform,administratorExecution:'not_applicable',elevated:null};
 const executable=shellInvocation('', 'win32').executable;
 const result=await new Promise((resolve,reject)=>{
  const child=execFile(executable,
   ['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,'-Mode','Inspect','-RuntimePid',String(runtimePid),...(stateDir?['-StateDirectory',stateDir]:[])],
   {windowsHide:true,timeout:8000,maxBuffer:8192,encoding:'utf8',env:windowsPowerShellChildEnv(executable)},(error,stdout)=>{
    if(error)return reject(fail('WINDOWS_PRIVILEGE_PROBE_FAILED'));
    try{resolve(JSON.parse(stdout.replace(/^\uFEFF/,'')));}catch{reject(fail('WINDOWS_PRIVILEGE_PROBE_FAILED'));}
   });
  child.stdin.on('error',()=>{});child.stdin.end();
 });
 if(result?.version!==1||typeof result.elevated!=='boolean'||result.subjectPid!==runtimePid||!/^\d{10,30}$/.test(result.subjectStartTicks??''))throw fail('WINDOWS_PRIVILEGE_PROBE_FAILED');
 return {...result,platform:'win32',fixedMaintenanceReady:result.broker?.ready===true,
  administrativeOperations:{sourceSupported:[...adminOperationKinds],installed:result.broker?.ready===true&&result.broker?.supportsAdminOperations===true?[...adminOperationKinds]:[],perTaskElevationPrompt:false,oneTimeExecutorUpdateMayBeRequired:result.broker?.supportsAdminOperations!==true},
  administratorExecution:result.broker?.ready===true?'ready':result.elevated?'elevated_token_without_fixed_executor':'executor_not_enrolled_or_unverified',connectionLoginGrantsAdministrator:false};
}
const transientReadCodes=new Set(['EPERM','EACCES','EBUSY']);
export async function readMaintenanceReceipt(file,{io=fs,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 // ReplaceFile can switch the named snapshot between lstat and open, and a
 // Windows writer can briefly deny sharing. Retry the read only, never dispatch.
 for(let attempt=0;attempt<4;attempt++){
  let handle,stage='lstat',changed=false;
  try{
   const before=await io.lstat(file,{bigint:true});
   if(!before.isFile()||before.isSymbolicLink()||before.size>32768)throw Error('invalid receipt');
   stage='open';handle=await io.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
   stage='snapshot';const after=await handle.stat({bigint:true});
   if(!after.isFile()||after.size>32768)throw Error('invalid receipt');
   if(after.dev!==before.dev||after.ino!==before.ino){changed=true;throw Error('receipt changed');}
   stage='read';const bytes=await handle.readFile();if(bytes.length>32768)throw Error('oversized receipt');
   stage='parse';return JSON.parse(bytes.toString('utf8'));
  }catch(error){
   if(error.code==='ENOENT')return null;
   if(attempt===3||!changed&&!transientReadCodes.has(error.code))throw new AgentError('MAINTENANCE_RECEIPT_INVALID','MAINTENANCE_RECEIPT_INVALID',{receiptStage:stage,systemCode:transientReadCodes.has(error.code)?error.code:null,snapshotChanged:changed});
  }finally{await handle?.close();}
  await wait(25);
 }
}
async function writeNew(file,value,io=fs){const handle=await io.open(file,'wx',0o600);try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}}
export async function writeMaintenanceLease(root,id,{io=fs,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),now=Date.now,check=async()=>{}}={}){
 const temp=path.join(root,'lease-'+randomUUID()+'.tmp'),expiresAt=now()+5000;
 // Total scheduled wait is bounded to 3.15 seconds inside the original
 // five-second lease; every attempt still rechecks authority and expiry.
 const retryDelaysMs=[50,100,200,400,800,800,800];
 let leaseStage='authority_recheck',leaseAttempts=0;
 try{
  await check();leaseStage='prepare';await writeNew(temp,{version:1,id,expiresAt},io);
  // Windows can briefly refuse replacement while a reader holds a handle.
  // Retry this same snapshot only; never unlink the current authority lease,
  // refresh its expiry, replay the operation, or ignore a permanent denial.
  for(let attempt=0;attempt<8;attempt++){
   leaseStage='authority_recheck';await check();leaseStage='expiry';if(now()>=expiresAt)throw fail('MAINTENANCE_AUTHORITY_LEASE_EXPIRED');
   leaseStage='rename';leaseAttempts++;
   try{await io.rename(temp,path.join(root,'lease.json'));return;}
   catch(error){if(attempt===7||!transientReadCodes.has(error.code))throw error;await wait(retryDelaysMs[attempt]);}
  }
 }catch(error){const code=/^[A-Z][A-Z0-9_]{1,79}$/.test(error.code??'')?error.code:'MAINTENANCE_LEASE_WRITE_FAILED';throw new AgentError(code,code,{leaseStage,leaseAttempts});
 }finally{await io.rm(temp,{force:true}).catch(()=>{});}
}
function verifiedStorage(broker){
 if(broker?.storageVerified!==true||typeof broker.installRoot!=='string'||broker.installRoot.length>1024||!path.isAbsolute(broker.installRoot))throw fail('MAINTENANCE_RECEIPT_STORAGE_UNVERIFIED');
 return broker.installRoot;
}
function defaultLaunch({taskRoot,requestSha256,onExit,brokerReady}){
 if(brokerReady)return {pid:null,existingBroker:true};
 // Only the read-only token probe can use this path. Repairs require the
 // protected, already-enrolled worker; no elevation verb or sign-in is used.
 const executable=shellInvocation('', 'win32').executable;
 const child=spawn(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,'-Mode','Execute','-TaskRoot',taskRoot,'-RequestSha256',requestSha256],{windowsHide:true,stdio:'ignore',env:windowsPowerShellChildEnv(executable)});
 child.once('error',()=>onExit({exitCode:null,reasonCode:'MAINTENANCE_LAUNCH_FAILED'}));
 child.once('exit',(exitCode,signal)=>onExit({exitCode,signal}));
 child.unref();return {pid:child.pid??null,stopLauncher:()=>{try{child.kill();}catch{}}};
}
async function defaultWake({stateDir}){
 const executable=shellInvocation('', 'win32').executable;
 return new Promise((resolve,reject)=>{
  const child=execFile(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',wakeHelper,'-StateDirectory',stateDir],{windowsHide:true,timeout:14000,maxBuffer:8192,encoding:'utf8',env:windowsPowerShellChildEnv(executable)},(error,stdout)=>{
   if(error)return reject(fail('WINDOWS_ADMINISTRATOR_EXECUTOR_RESTART_FAILED'));
   try{resolve(JSON.parse(stdout.replace(/^\uFEFF/,'')));}catch{reject(fail('WINDOWS_ADMINISTRATOR_EXECUTOR_RESTART_FAILED'));}
  });child.stdin.on('error',()=>{});child.stdin.end();
 });
}
function validReceipt(result,request,id){
 if(!result||result.version!==1||result.id!==id||result.fingerprint!==request.fingerprint||result.plan!==request.plan||!allowedStates.has(result.state)||typeof result.elevatedObserved!=='boolean'||!Array.isArray(result.steps)||result.steps.length>stepCommands[request.plan].length)return false;
 if(result.steps.some((s,i)=>!s||s.index!==i||s.command!==stepCommands[request.plan][i]||!Number.isInteger(s.exitCode)))return false;
 if(request.plan==='upgrade_diagnostics'&&((result.state==='completed'&&(result.steps.length!==1||result.elevatedObserved!==true))||result.steps.some(s=>s.exitCode!==0||s.restartRequired!==false||!validUpgradeEvidence(s.evidence))))return false;
 if(request.plan==='signed_driver_install'&&result.steps.length){
  const step=result.steps[0];
  if(step.attempted!==true||!['pending','unconfirmed','verified'].includes(step.readbackState)||result.effectOutcome!==(result.state==='completed'?'verified':'unconfirmed'))return false;
 }
 if(request.plan==='signed_driver_install'&&result.reasonCode==='MAINTENANCE_DRIVER_RECONCILIATION_REQUIRED'&&(result.state!=='failed'||result.steps.length!==0||result.effectOutcome!=='not_dispatched'))return false;
 if(request.plan==='admin_operation'&&result.state==='completed'&&!verifiedAdminResult(request,result))return false;
 if(request.plan==='admin_operation'&&result.steps.some(s=>s.operationJson!==request.adminOperationJson||typeof s.attempted!=='boolean'||!['unconfirmed','verified'].includes(s.readbackState)))return false;
 if(result.state==='completed'){
  if(!result.elevatedObserved||result.steps.length!==stepCommands[request.plan].length||result.steps.some(s=>![0,3010].includes(s.exitCode)))return false;
  if(request.plan==='portable_os_reset'){
   const s=result.steps[0];
   if(s.registryValueVerified!==true||![0,1].includes(s.before)||s.after!==0||s.changed!==(s.before===1)||s.backupCreated!==s.changed||s.changed&&!/^[a-f0-9]{64}$/.test(s.backupSha256??''))return false;
  }
  if(request.plan==='signed_driver_install'){
   const s=result.steps[0];
   if(![0,3010].includes(s.exitCode)||s.restartRequired!==(s.exitCode===3010)||s.driverUpdateAccepted!==true||s.deviceVerified!==true||s.readbackState!=='verified'||s.sourceArchiveVerified!==true||s.sourceArchiveSha256!==request.driverZipSha256||s.catalogVerified!==true||s.deviceHardwareId!==request.deviceHardwareId||s.driverInfPath!==request.driverInfPath||!hex64.test(s.sourceInfSha256??'')||!Array.isArray(s.affectedDevices)||s.affectedDevices.length!==1)return false;
   const device=s.affectedDevices[0];
   if(!device||device.hardwareId!==request.deviceHardwareId||typeof device.instanceId!=='string'||device.instanceId.length<12||device.instanceId.length>512||!Number.isInteger(device.beforeProblemCode)||device.beforeProblemCode<0||device.beforeProblemCode>255||device.afterProblemCode!==0||typeof device.afterDriverInfName!=='string'||!/\.inf$/i.test(device.afterDriverInfName)||typeof device.afterDriverVersion!=='string'||!device.afterDriverVersion||typeof device.afterDriverProvider!=='string'||!device.afterDriverProvider||device.associationVerified!==true||device.sourceInfBound!==true)return false;
  }
 }
 return true;
}

// Existing connection consent and policy authorize the request. A separately
// provisioned OS executor supplies privileges; caller assertions never do.
export class WindowsMaintenance {
 constructor(config,{probe=readWindowsPrivileges,launch=defaultLaunch,wake=defaultWake,hostPath=windowsProcessHostPath,readReceipt=readMaintenanceReceipt}={}){
  this.config=config;this.probe=probe;this.launch=launch;this.wake=wake;this.hostPath=hostPath;this.readReceipt=readReceipt;
  this.active=new Map();this.closed=false;this.checking=false;
  this.monitor=setInterval(()=>this.renewLeases(),750);this.monitor.unref();
 }
 key(operationId,context){
  if(!idPattern.test(operationId??''))throw fail('INVALID_ARGUMENT');
  if(typeof context?.ownerClientId!=='string'||!context.ownerClientId)throw fail('CLIENT_AUTHENTICATION_REQUIRED');
  return hash(context.ownerClientId+'\0'+operationId);
 }
 root(id){return path.join(this.config.stateDir,'maintenance',id);}
 async privileges(){return this.probe({platform:this.config.platform??process.platform,stateDir:this.config.stateDir});}
 async writeLease(root,id,check){return writeMaintenanceLease(root,id,{check});}
 async renewLeases(){
  if(this.closed||this.checking)return;this.checking=true;
  try{for(const [id,task] of this.active){let stage='receipt_read';try{
   const result=await this.readReceipt(path.join(task.resultRoot,'result.json'));
   if(result&&terminalStates.has(result.state)){this.active.delete(id);continue;}
   stage='authority_recheck';await task.check();if(this.closed){task.cancel({stage:'runtime_closed',code:'AGENT_CLOSED'});continue;}
   stage='lease_write';await this.writeLease(task.root,id,async()=>{stage='authority_recheck';await task.check();if(this.closed)throw fail('AGENT_CLOSED');stage='lease_write';});
  }catch(error){task.cancel({stage,code:error.code,receiptStage:error.details?.receiptStage,systemCode:error.details?.systemCode,snapshotChanged:error.details?.snapshotChanged,leaseStage:error.details?.leaseStage,leaseAttempts:error.details?.leaseAttempts});this.active.delete(id);}}}finally{this.checking=false;}
 }
 async request(operationId,context){
  const id=this.key(operationId,context),root=this.root(id),request=await this.readReceipt(path.join(root,'request.json'));
  if(!request)throw fail('MAINTENANCE_NOT_FOUND');
  let fingerprint;try{fingerprint=requestFingerprint(request);}catch{throw fail('MAINTENANCE_RECEIPT_INVALID');}
  if(request.id!==id||request.version!==1||request.ownerHash!==hash(context.ownerClientId)||!maintenancePlans.includes(request.plan)||request.fingerprint!==fingerprint||!bases.has(request.executorBasis)||request.plan!=='probe'&&request.executorBasis!=='existing_enrolled_executor'||request.plan==='admin_operation'&&!hex64.test(request.adminOperationsSha256??'')||request.plan==='upgrade_diagnostics'&&!hex64.test(request.upgradeLibrarySha256??'')||request.plan==='signed_driver_install'&&(!hex64.test(request.driverLibrarySha256??'')||!hex64.test(request.driverUpdateSha256??'')))throw fail('MAINTENANCE_RECEIPT_INVALID');
  return {id,root,request};
 }
 async receiptRoot(request,id){
  if(request.executorBasis==='existing_elevated_token')return this.root(id);
  const observed=await this.privileges();
  return path.join(verifiedStorage(observed.broker),'runs',id);
 }
 async status({operationId},context){
  const {id,root,request}=await this.request(operationId,context);
  const protectedRoot=await this.receiptRoot(request,id);
  const result=await this.readReceipt(path.join(protectedRoot,'result.json'));
  const diagnostic=await this.readReceipt(path.join(root,'monitor-observation.json')).catch(()=>null);
  // User-owned diagnostics explain monitor decisions, never certify OS effects.
  const localMonitorObservation=diagnostic?.version===1&&diagnostic.id===id&&['receipt_read','authority_recheck','lease_write','runtime_closed'].includes(diagnostic.stage)?{authoritative:false,source:'local_runtime_monitor',stage:diagnostic.stage,reasonCode:/^[A-Z][A-Z0-9_]{1,79}$/.test(diagnostic.reasonCode)?diagnostic.reasonCode:'MAINTENANCE_MONITOR_FAILED',receiptStage:['lstat','open','snapshot','read','parse'].includes(diagnostic.receiptStage)?diagnostic.receiptStage:null,systemCode:transientReadCodes.has(diagnostic.systemCode)?diagnostic.systemCode:null,snapshotChanged:diagnostic.snapshotChanged===true,...(['authority_recheck','prepare','expiry','rename'].includes(diagnostic.leaseStage)?{leaseStage:diagnostic.leaseStage}:{}),...(Number.isInteger(diagnostic.leaseAttempts)&&diagnostic.leaseAttempts>=0&&diagnostic.leaseAttempts<=8?{leaseAttempts:diagnostic.leaseAttempts}:{})}:null;
  if(result){
   if(!validReceipt(result,request,id))throw fail('MAINTENANCE_RECEIPT_INVALID');
   if(terminalStates.has(result.state))this.active.delete(id);
   return {operationId,plan:request.plan,state:result.state,pending:!terminalStates.has(result.state),reasonCode:result.reasonCode??null,elevatedObserved:result.elevatedObserved,
    steps:result.steps.map(s=>({index:s.index,command:s.command,exitCode:s.exitCode,restartRequired:s.restartRequired===true,...(s.command==='registry.portable_os_reset'?{registryValueVerified:s.registryValueVerified===true,changed:s.changed===true,before:s.before,after:s.after,backupCreated:s.backupCreated===true,backupSha256:s.backupSha256??null}:{}),...(s.command==='windows.driver_update'?{attempted:s.attempted===true,readbackState:s.readbackState,deviceHardwareId:s.deviceHardwareId,driverInfPath:s.driverInfPath,affectedDevices:s.affectedDevices,sourceInfSha256:s.sourceInfSha256,sourceArchiveVerified:s.sourceArchiveVerified===true,sourceArchiveSha256:s.sourceArchiveSha256,driverUpdateAccepted:s.driverUpdateAccepted===true,catalogVerified:s.catalogVerified===true,deviceVerified:s.deviceVerified===true}:{}),...(s.command==='windows.admin_operation'?{operationKind:s.operationKind,operationJson:s.operationJson,attempted:s.attempted,readbackState:s.readbackState,before:s.before,after:s.after,connectivityPreserved:s.connectivityPreserved===true,scopeVerified:s.scopeVerified===true,backupVerified:s.backupVerified===true,backupSha256:s.backupSha256??null}:{}),...(s.command==='windows.upgrade_diagnostics'?{evidence:s.evidence}:{})})),
    completionScope:request.plan==='admin_operation'?'EXACT_ADMIN_TARGET_READBACK':request.plan==='portable_os_reset'?'REGISTRY_VALUE_READBACK':request.plan==='signed_driver_install'?'DEVICE_AND_DRIVER_ASSOCIATION_READBACK':request.plan==='upgrade_diagnostics'?'WINDOWS_UPGRADE_DIAGNOSTIC_SNAPSHOT':'OS_COMMAND_EXIT',requestedOutcomeVerified:false,...(request.plan==='admin_operation'?{scopedOperationVerified:verifiedAdminResult(request,result),effectOutcome:result.state==='completed'?'verified':result.steps.length?'unconfirmed':'not_dispatched',connectivityScope:'ORIGINAL_LINK_AND_IPV4_ADDRESS_READBACK_NOT_END_TO_END_TRANSPORT'}:{}),...(request.plan==='signed_driver_install'&&result.steps.length?{effectOutcome:result.effectOutcome}:{}),...(result.reasonCode==='MAINTENANCE_DRIVER_RECONCILIATION_REQUIRED'?{effectOutcome:'not_dispatched'}:{}),...(result.reasonCode==='MAINTENANCE_WORKER_EXIT_UNCONFIRMED'?{effectOutcome:'unconfirmed',orphanReadback:Array.isArray(result.orphanReadback)?result.orphanReadback:[]}:{}),...(localMonitorObservation?{localMonitorObservation}:{}),
    ...(['failed','cancelled'].includes(result.state)?{instruction:'Inspect the original task and target before any new repair. Earlier effects may have committed; cancellation is not rollback.'}:{})};
  }
  if(request.executorBasis==='existing_enrolled_executor'){
   const orphan=await this.readReceipt(path.join(protectedRoot,'orphan-claim.json'));
   if(orphan){
    if(orphan.version!==1||orphan.id!==id||orphan.state!=='reconciliation_required'||orphan.reasonCode!=='MAINTENANCE_BROKER_CLAIM_INCOMPLETE'||orphan.effectOutcome!=='unconfirmed')throw fail('MAINTENANCE_RECEIPT_INVALID');
    this.active.delete(id);
    return {operationId,plan:request.plan,state:'reconciliation_required',pending:false,effectOutcome:'unconfirmed',reasonCode:orphan.reasonCode,requestedOutcomeVerified:false,instruction:'The protected broker claimed this operation but did not retain a complete request. Inspect the target; this operation will not be replayed automatically.'};
   }
  }
  const launch=await this.readReceipt(path.join(root,'launcher.json'));
  if(launch&&(launch.exitCode!==0||launch.reasonCode))return {operationId,plan:request.plan,state:'failed',pending:false,reasonCode:launch.reasonCode??'MAINTENANCE_LAUNCH_FAILED',requestedOutcomeVerified:false,...(localMonitorObservation?{localMonitorObservation}:{}),...(launch.dispatchAttempted===false?{effectOutcome:'not_dispatched',dispatchObservation:'local_runtime_pre_dispatch'}:{})};
  return {operationId,plan:request.plan,state:'submitted',pending:true,effectOutcome:'unconfirmed',elevation:request.executorBasis,requestedOutcomeVerified:false,...(localMonitorObservation?{localMonitorObservation}:{}),instruction:'Inspect this same operation with system.maintenance.status. Do not submit a new operation to retry an unconfirmed result.'};
 }
 async run({operationId,plan,expectedHostname,driverZipPath,driverZipSha256,driverInfPath,deviceHardwareId,adminOperation},context){
  if((this.config.platform??process.platform)!=='win32')throw fail('WINDOWS_REQUIRED');
  if(this.closed)throw fail('AGENT_CLOSED');
  if(!maintenancePlans.includes(plan))throw fail('INVALID_ARGUMENT');
  if(['image_repair','system_repair'].includes(plan)&&(context.effectiveConfig??this.config).allowNetworkCommands!==true)throw fail('NETWORK_COMMANDS_DISABLED','Image repair can access Windows Update; the existing network policy does not allow it.');
  if(plan==='portable_os_reset'&&(typeof expectedHostname!=='string'||expectedHostname.toLowerCase()!==String(this.config.hostname).toLowerCase()))throw fail('MAINTENANCE_TARGET_REQUIRED');
  if(plan!=='admin_operation'&&adminOperation!==undefined)throw fail('INVALID_ARGUMENT');
  if(plan==='admin_operation'&&(typeof expectedHostname!=='string'||expectedHostname!==this.config.hostname))throw fail('MAINTENANCE_TARGET_REQUIRED');
  const admin=plan==='admin_operation'?{adminOperationJson:JSON.stringify(normalizeAdminOperation(adminOperation)),expectedHostname}:null;
  if(admin){
   if([driverZipPath,driverZipSha256,driverInfPath,deviceHardwareId].some(v=>v!==undefined))throw fail('INVALID_ARGUMENT');
   const policy=context.effectiveConfig??this.config;
   if(adminOperation.kind==='network_adapter'&&policy.allowNetworkCommands!==true)throw fail('NETWORK_COMMANDS_DISABLED');
   if(adminOperation.kind==='driver_package_remove'&&policy.enableAppManagement!==true)throw fail('APP_MANAGEMENT_DISABLED');
  }
  const driver=plan==='signed_driver_install'?driverFields({driverZipPath,driverZipSha256,driverInfPath,deviceHardwareId,expectedHostname},this.config.hostname):null;
  const id=this.key(operationId,context),root=this.root(id),existing=await this.readReceipt(path.join(root,'request.json'));
  if(existing){if(existing.plan!==plan||existing.fingerprint!==requestFingerprint({plan,...driver,...admin}))throw fail('MAINTENANCE_CONFLICT');return {...await this.status({operationId},context),idempotentReplay:true};}
  await context.assertActive?.();await context.recheckAuthorization?.();assertWindowsProcessHost(this.hostPath);
  let observed=await this.privileges();
  if(typeof observed.elevated!=='boolean'||observed.subjectPid!==process.pid||!/^\d{10,30}$/.test(observed.subjectStartTicks??''))throw fail('WINDOWS_PRIVILEGE_PROBE_FAILED');
  if(!observed.broker?.ready&&observed.broker?.storageVerified===true&&observed.broker.reasonCode==='WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'){
   await context.assertActive?.();await context.recheckAuthorization?.();
   await this.wake({stateDir:this.config.stateDir});
   observed=await this.privileges();
   if(typeof observed.elevated!=='boolean'||observed.subjectPid!==process.pid||!/^\d{10,30}$/.test(observed.subjectStartTicks??''))throw fail('WINDOWS_PRIVILEGE_PROBE_FAILED');
  }
  const brokerReady=observed.broker?.ready===true;
  if(!brokerReady&&(!observed.elevated||plan!=='probe'))throw fail('WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED','No existing verified administrator repair executor is available. No new sign-in or desktop approval was requested, and no repair was dispatched.');
  if(brokerReady&&(!hex64.test(observed.broker.sourceSha256??'')||!hex64.test(observed.broker.processHostSha256??'')||!hex64.test(observed.broker.portableLibrarySha256??'')))throw fail('WINDOWS_ADMINISTRATOR_EXECUTOR_VERSION_MISMATCH');
  if(brokerReady&&plan==='signed_driver_install'&&(observed.broker.supportsSignedDriver!==true||!hex64.test(observed.broker.driverLibrarySha256??'')||!hex64.test(observed.broker.driverUpdateSha256??'')))throw fail('WINDOWS_ADMINISTRATOR_EXECUTOR_UPGRADE_REQUIRED');
  if(brokerReady&&plan==='upgrade_diagnostics'&&(observed.broker.supportsUpgradeDiagnostics!==true||!hex64.test(observed.broker.upgradeLibrarySha256??'')))throw fail('WINDOWS_ADMINISTRATOR_EXECUTOR_UPGRADE_REQUIRED');
  if(plan==='admin_operation'&&(observed.broker?.supportsAdminOperations!==true||!hex64.test(observed.broker?.adminOperationsSha256??'')))throw fail('WINDOWS_ADMINISTRATOR_EXECUTOR_UPGRADE_REQUIRED');
  const resultRoot=brokerReady?path.join(verifiedStorage(observed.broker),'runs',id):root;
  await context.assertActive?.();await fs.mkdir(path.dirname(root),{recursive:true,mode:0o700});
  try{await fs.mkdir(root,{mode:0o700});}catch(error){if(error.code==='EEXIST')throw fail('MAINTENANCE_RECONCILIATION_REQUIRED');throw error;}
  const request={version:1,id,ownerHash:hash(context.ownerClientId),plan,networkAllowed:(context.effectiveConfig??this.config).allowNetworkCommands===true,...driver,...admin,adminOperationsSha256:plan==='admin_operation'?observed.broker.adminOperationsSha256:null,fingerprint:requestFingerprint({plan,...driver,...admin}),createdAt:new Date().toISOString(),deadline:Date.now()+2*60*60*1000,parentPid:process.pid,parentStartTicks:observed.subjectStartTicks,expectedHostname:expectedHostname??this.config.hostname,leaseRequired:true,executorBasis:brokerReady?'existing_enrolled_executor':'existing_elevated_token',portableLibrarySha256:brokerReady?observed.broker.portableLibrarySha256:hash(await fs.readFile(new URL('./windows-portable-os.ps1',import.meta.url))),driverLibrarySha256:plan==='signed_driver_install'?observed.broker.driverLibrarySha256:null,driverUpdateSha256:plan==='signed_driver_install'?observed.broker.driverUpdateSha256:null,upgradeLibrarySha256:plan==='upgrade_diagnostics'?observed.broker.upgradeLibrarySha256:null,helperSha256:brokerReady?observed.broker.sourceSha256:hash(await fs.readFile(helper)),processHostSha256:brokerReady?observed.broker.processHostSha256:hash(await fs.readFile(this.hostPath)),stopPaths:[this.config.killSwitchFile,path.join(this.config.stateDir,'PRIVATE_HUMAN')].filter(Boolean)};
  await writeNew(path.join(root,'request.json'),request);
  const cancel=diagnostic=>{
   if(diagnostic)try{fsSync.writeFileSync(path.join(root,'monitor-observation.json'),JSON.stringify({version:1,id,stage:diagnostic.stage,reasonCode:/^[A-Z][A-Z0-9_]{1,79}$/.test(diagnostic.code)?diagnostic.code:'MAINTENANCE_MONITOR_FAILED',receiptStage:diagnostic.receiptStage,systemCode:diagnostic.systemCode,snapshotChanged:diagnostic.snapshotChanged===true,leaseStage:diagnostic.leaseStage,leaseAttempts:diagnostic.leaseAttempts}),{flag:'wx',mode:0o600});}catch{}
   try{fsSync.writeFileSync(path.join(root,'cancel'),'cancelled',{flag:'wx',mode:0o600});}catch{}
  };
  let dispatchAttempted=false;
  try{
   await this.writeLease(root,id,async()=>{await context.assertActive?.();await context.recheckAuthorization?.();if(this.closed)throw fail('AGENT_CLOSED');});
   // Once even the durable dispatch write is attempted, an error is uncertain.
   // Never turn an ACK/write failure into permission to replay an OS effect.
   dispatchAttempted=true;
   await writeNew(path.join(root,'dispatch.json'),{version:1,id,createdAt:new Date().toISOString()});
   await context.assertActive?.();
   const launcher=this.launch({taskRoot:root,brokerReady,requestSha256:hash(JSON.stringify(request)),onExit:record=>writeNew(path.join(root,'launcher.json'),record).catch(()=>{})});
   this.active.set(id,{owner:context.ownerClientId,actorKind:context.actorKind,cancel,launcher,root,resultRoot,check:async()=>{await context.assertActive?.();await context.recheckAuthorization?.();}});
   await context.assertActive?.();
  }catch(error){
   cancel(!dispatchAttempted?{stage:'lease_write',code:error.code,leaseStage:error.details?.leaseStage,leaseAttempts:error.details?.leaseAttempts}:undefined);
   if(!dispatchAttempted){const code=/^[A-Z][A-Z0-9_]{1,79}$/.test(error.code??'')?error.code:'MAINTENANCE_PREPARATION_FAILED';await writeNew(path.join(root,'launcher.json'),{exitCode:null,reasonCode:code,dispatchAttempted:false}).catch(()=>{});}
   throw error;
  }
  return this.status({operationId},context);
 }
 async cancel({operationId},context){
  const {root,request}=await this.request(operationId,context);
  let before;try{before=await this.status({operationId},context);}catch{before={operationId,plan:request.plan,state:'unconfirmed',pending:true};}
  if(terminalStates.has(before.state))return {...before,cancellationRequested:false};
  try{await fs.writeFile(path.join(root,'cancel'),'cancelled',{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}
  return {...before,cancellationRequested:true,cancellationConfirmed:false,instruction:'Read the same operation status for actual cancellation; committed repairs are not rolled back.'};
 }
 cancelOwner(owner){for(const task of this.active.values())if(task.owner===owner){task.cancel();task.launcher?.stopLauncher?.();}}
 cancelAll({includeHuman=false}={}){for(const task of this.active.values())if(includeHuman||task.actorKind!=='human'){task.cancel();task.launcher?.stopLauncher?.();}}
 close(){this.closed=true;clearInterval(this.monitor);this.cancelAll({includeHuman:true});}
}
