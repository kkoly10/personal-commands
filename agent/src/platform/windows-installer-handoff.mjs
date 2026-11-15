import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {AgentError} from '../errors.mjs';

// This selects the lifetime required by our own updater; it is not a publisher
// signature check and grants no permission beyond app.install_file's gates.
export const companionInstaller=name=>/^PersonalCommands-Setup-[a-f0-9]{12}-x64\.exe$/i.test(path.win32.basename(name));
export async function launchCompanionInstaller(config,args,context){
 const key=createHash('sha256').update(String(context.clientId??context.ownerClientId??'local')+'\0'+String(args.operationId??randomUUID())).digest('hex');
 const script=fileURLToPath(new URL('../../native/windows/installer-handoff.ps1',import.meta.url));
 const commandArgs=['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-Action','launch','-StateDir',config.stateDir,'-KillSwitchFile',config.killSwitchFile??path.join(config.stateDir,'KILL_SWITCH'),'-Target',args.path,'-OperationKey',key];
 if(args.silent===true){
  if(!config.deviceConnectionStateDir)throw new AgentError('The Windows device state is unavailable for verified self-update.','DEVICE_STATE_MISSING');
  if(typeof args.operationId!=='string'||args.operationId.length<8||!/^[a-f0-9]{64}$/.test(args.expectedSha256??'')||!/^[a-f0-9]{40}$/.test(args.expectedSourceCommit??'')||!args.expectedSourceCommit.startsWith(path.win32.basename(args.path).slice(23,35).toLowerCase()))throw new AgentError('A stable operation ID and exact published installer hash and source commit are required.','INSTALLER_EXPECTATION_INVALID');
  commandArgs.push('-DeviceStateDir',config.deviceConnectionStateDir,'-SilentUpdate','-ExpectedSha256',args.expectedSha256,'-ExpectedSourceCommit',args.expectedSourceCommit);
 }
 const result=await context.processManager.exec({executable:path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),args:commandArgs,cwd:os.homedir(),timeoutMs:30000,signal:context.signal});
 if(result.timedOut||result.status==='running')throw new AgentError('Installer launch outcome is uncertain; reconcile this operation before retrying.','INSTALLER_LAUNCH_OUTCOME_UNCERTAIN');
 let value;try{value=JSON.parse((result.lines??[]).map(x=>typeof x==='string'?x:x.text).join('\n').trim().replace(/^\uFEFF/,''));}catch{throw new AgentError('Installer handoff returned no valid receipt.','INSTALLER_HANDOFF_INVALID');}
 const known=new Set(['WINDOWS_NATIVE_POLICY_BLOCK','WINDOWS_NATIVE_LAUNCH_DENIED','INSTALLER_TYPE_INVALID','INSTALLER_SOURCE_INVALID','INSTALLER_OPERATION_CHANGED','CONTROL_STATE_HOLD_ACTIVE','INSTALLER_STAGING_COLLISION','INSTALLER_SOURCE_CHANGED','INSTALLER_TASK_ALREADY_EXISTS','INSTALLER_TASK_CHANGED','INSTALLER_STAGED_BYTES_CHANGED','INSTALLER_TASK_MISSING','INSTALLER_OPERATION_BUSY','INSTALLER_HANDOFF_FAILED','INSTALLER_LAUNCH_OUTCOME_UNCERTAIN','DEVICE_STATE_MISSING','INSTALLER_PREVIOUS_TASK_INVALID','INSTALLER_PREVIOUS_TASK_CHANGED','INSTALLER_PREVIOUS_CONNECTION_UNVERIFIED','INSTALLER_WATCHDOG_UNVERIFIED','INSTALLER_EXPECTATION_INVALID']);
 if(result.exitCode!==0||value.error){
  const code=known.has(value.error?.code)?value.error.code:'INSTALLER_HANDOFF_FAILED';
  const raw=value.error?.diagnostic;
  const diagnostic=raw&&Number.isSafeInteger(raw.nativeErrorCode)&&Number.isSafeInteger(raw.hresult)&&Number.isSafeInteger(raw.scriptLine)&&raw.scriptLine>=0&&raw.scriptLine<=100000&&/^[A-Za-z0-9_]{1,100}$/.test(raw.exceptionType??'')&&['launch','run'].includes(raw.action)?{nativeErrorCode:raw.nativeErrorCode,hresult:raw.hresult,exceptionType:raw.exceptionType,scriptLine:raw.scriptLine,action:raw.action}:undefined;
  const details=code==='INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'?{effectOutcome:'unknown',operationKey:key,...(diagnostic?{diagnostic}:{})}:diagnostic?{diagnostic}:undefined;
  throw new AgentError(code==='INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'?'Installer dispatch may have succeeded but its receipt is unavailable. Reconcile the same operation; do not start another installer.':'Installer handoff failed.',code,details);
 }
 const phases=['prepared','queued','running','exited','blocked','failed','verified','rolled_back','unverified'];
 const expectedInstallRoot=args.silent===true?path.win32.join(path.win32.dirname(config.deviceConnectionStateDir),'PersonalCommands','releases',args.expectedSourceCommit,'agent'):null;
 if(value?.schemaVersion!==1||value.operationKey!==key||value.taskName!=='PersonalCommands.Installer.'+key||!phases.includes(value.phase)||(['running','exited','verified','rolled_back','unverified'].includes(value.phase)&&(!Number.isSafeInteger(value.processId)||value.processId<1))||(['exited','verified','rolled_back'].includes(value.phase)&&!Number.isSafeInteger(value.exitCode))||
    (value.phase==='verified'&&(args.silent!==true||value.installationVerified!==true||value.sourceCommit!==args.expectedSourceCommit||typeof value.installRoot!=='string'||!path.win32.isAbsolute(value.installRoot)||path.win32.normalize(value.installRoot).toLowerCase()!==expectedInstallRoot.toLowerCase()||value.connection!=='connected'))||
    (value.phase!=='verified'&&value.installationVerified===true)||
    (value.phase==='rolled_back'&&typeof value.rollbackVerified!=='boolean'))throw new AgentError('Installer handoff returned a contradictory receipt.','INSTALLER_HANDOFF_INVALID');
 if(value.phase==='failed')throw new AgentError('Installer handoff failed.',known.has(value.reason)?value.reason:'INSTALLER_HANDOFF_FAILED');
 if(value.phase==='blocked')throw new AgentError('Stop or privacy state interrupted the installer.','CONTROL_STATE_HOLD_ACTIVE',value.processId?{effectOutcome:'unknown',operationKey:key}:undefined);
 return {path:args.path,installerOpened:['running','exited','verified','rolled_back','unverified'].includes(value.phase),launchPending:['prepared','queued'].includes(value.phase),installationVerified:value.phase==='verified',agentRestartIndependent:true,effectOutcome:value.phase==='verified'?'completed':'unknown',handoff:value};
}
