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
 const result=await context.processManager.exec({executable:path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),args:['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-Action','launch','-StateDir',config.stateDir,'-KillSwitchFile',config.killSwitchFile??path.join(config.stateDir,'KILL_SWITCH'),'-Target',args.path,'-OperationKey',key],cwd:os.homedir(),timeoutMs:30000,signal:context.signal});
 if(result.timedOut||result.status==='running')throw new AgentError('Installer launch outcome is uncertain; reconcile this operation before retrying.','INSTALLER_LAUNCH_OUTCOME_UNCERTAIN');
 let value;try{value=JSON.parse((result.lines??[]).map(x=>typeof x==='string'?x:x.text).join('\n').trim().replace(/^\uFEFF/,''));}catch{throw new AgentError('Installer handoff returned no valid receipt.','INSTALLER_HANDOFF_INVALID');}
 const known=new Set(['WINDOWS_NATIVE_POLICY_BLOCK','WINDOWS_NATIVE_LAUNCH_DENIED','INSTALLER_TYPE_INVALID','INSTALLER_SOURCE_INVALID','INSTALLER_OPERATION_CHANGED','CONTROL_STATE_HOLD_ACTIVE','INSTALLER_STAGING_COLLISION','INSTALLER_SOURCE_CHANGED','INSTALLER_TASK_ALREADY_EXISTS','INSTALLER_TASK_CHANGED','INSTALLER_STAGED_BYTES_CHANGED','INSTALLER_TASK_MISSING','INSTALLER_OPERATION_BUSY','INSTALLER_HANDOFF_FAILED','INSTALLER_LAUNCH_OUTCOME_UNCERTAIN']);
 if(result.exitCode!==0||value.error){
  const code=known.has(value.error?.code)?value.error.code:'INSTALLER_HANDOFF_FAILED';
  throw new AgentError(code==='INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'?'Installer dispatch may have succeeded but its receipt is unavailable. Reconcile the same operation; do not start another installer.':'Installer handoff failed.',code,code==='INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'?{effectOutcome:'unknown',operationKey:key}:undefined);
 }
 if(value?.schemaVersion!==1||value.operationKey!==key||value.taskName!=='PersonalCommands.Installer.'+key||!['prepared','queued','running','exited','blocked','failed'].includes(value.phase)||(['running','exited'].includes(value.phase)&&(!Number.isSafeInteger(value.processId)||value.processId<1))||(value.phase==='exited'&&!Number.isSafeInteger(value.exitCode)))throw new AgentError('Installer handoff returned a contradictory receipt.','INSTALLER_HANDOFF_INVALID');
 if(value.phase==='failed')throw new AgentError('Installer handoff failed.',known.has(value.reason)?value.reason:'INSTALLER_HANDOFF_FAILED');
 if(value.phase==='blocked')throw new AgentError('Stop or privacy state prevents the installer from starting.','CONTROL_STATE_HOLD_ACTIVE');
 return {path:args.path,installerOpened:['running','exited'].includes(value.phase),launchPending:['prepared','queued'].includes(value.phase),installationVerified:false,agentRestartIndependent:true,handoff:value};
}
