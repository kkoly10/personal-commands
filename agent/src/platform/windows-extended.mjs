import {assertWindowsNativeResult} from './windows-managed-result.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {AgentError} from '../errors.mjs';
import {assertAllowedPath,assertNoProtectedDescendants} from '../path-policy.mjs';
import {publishArchive} from '../archive-publication.mjs';
import {companionInstaller,launchCompanionInstaller} from './windows-installer-handoff.mjs';
import {launchWindowsFleetAdoption} from './windows-fleet-adoption-handoff.mjs';

const fail=code=>new AgentError(code.replaceAll('_',' ')+'.',code);
const panes={general:'about',appearance:'personalization',accessibility:'easeofaccess',privacy:'privacy',network:'network',wifi:'network-wifi',bluetooth:'bluetooth',display:'display',sound:'sound',battery:'powersleep',keyboard:'keyboard',trackpad:'devices-touchpad',users:'yourinfo',updates:'windowsupdate'};
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
function output(result){return (result.lines??[]).map(l=>typeof l==='string'?l:l.text).join('\n');}
function resultError(result){if(result.timedOut||result.status==='running')throw fail('WINDOWS_OPERATION_OUTCOME_UNCERTAIN');if(result.exitCode!==0)throw fail('WINDOWS_OPERATION_FAILED');return result;}

export async function managedNative(name,input,context,{timeoutMs=120000}={}){
 const executable=fileURLToPath(new URL(`../../bin/windows/${name}.exe`,import.meta.url));
 const r=await context.processManager.exec({executable,args:[],cwd:os.homedir(),initialInput:JSON.stringify(input),timeoutMs,signal:context.signal});
 let value;try{value=JSON.parse(output(r));}catch{assertWindowsNativeResult(r,name);throw fail('WINDOWS_NATIVE_OUTPUT_INVALID');}
 if(value.error)throw fail(value.error.code);assertWindowsNativeResult(r,name);return value;
}
async function powershell(config,script,context,{timeoutMs=120000,visible=false}={}){
 const dir=path.join(config.stateDir,'native-requests');await fs.mkdir(dir,{recursive:true});const file=path.join(dir,randomUUID()+'.ps1');
 await fs.writeFile(file,'\uFEFF$ErrorActionPreference="Stop"\r\n[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)\r\n'+script+'\r\n',{flag:'wx',mode:0o600});
 const executable=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 try{return await context.processManager.exec({executable,args:['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],cwd:os.homedir(),timeoutMs,visible,signal:context.signal});}finally{await fs.rm(file,{force:true});}
}
export function windowsExtendedProviders(config,{desktop}={}){
 const native=(action,args,context,opts)=>managedNative('UtilityAgent',{...args,action},context,opts);
 const ps=async(script,context,opts)=>{const r=await powershell(config,script,context,opts);resultError(r);return r;};
 const entries=[];
 const add=(tool,description,execute,extra={})=>entries.push({tool,platform:'win32',description,execute,...extra});
 add('settings.open','Open Windows Settings to a known pane. Returns a launch request; verify the page with ui.snapshot.',async(args,c)=>{const pane=args.pane??'general';if(!panes[pane])throw fail('SETTINGS_PANE_UNKNOWN');await ps('Start-Process '+quote('ms-settings:'+panes[pane]),c);return {opened:true,pane,uri:'ms-settings:'+panes[pane],pageVerified:false};});
 for(const [tool,action] of [['system.volume','volume'],['system.set_volume','set_volume'],['system.notify','notify'],['finder.reveal','reveal'],['app.reveal','reveal'],['finder.open_downloads','downloads']])add(tool,`Windows native ${tool}: Core Audio, notification area, or Explorer. Volume changes preserve mute; notification delivery is not guaranteed by Windows focus settings.`,async(args,c)=>{if(args.path)args={...args,path:await assertAllowedPath(args.path,config,{mustExist:true})};return native(action,args,c);});
 add('system.update_check','Search Windows Update for available software updates without installing or rebooting. Uses the Windows Update Agent.',async(args,c)=>{const r=await ps('$s=New-Object -ComObject Microsoft.Update.Session\n$r=$s.CreateUpdateSearcher().Search("IsInstalled=0 and IsHidden=0 and Type=\'Software\'")\n@{resultCode=[int]$r.ResultCode;updates=@($r.Updates | ForEach-Object {@{title=$_.Title;id=$_.Identity.UpdateID;downloaded=$_.IsDownloaded;rebootRequired=$_.RebootRequired}})} | ConvertTo-Json -Depth 5 -Compress',c,{timeoutMs:180000});return JSON.parse(output(r));});
 add('system.eject_volume','Safely eject an exact removable Windows drive root. Fixed/system drives and paths inside a volume are rejected.',async(args,c)=>{const target=String(args.path);if(!/^[D-Z]:\\?$/i.test(target))throw fail('VOLUME_ROOT_REQUIRED');const letter=target[0].toUpperCase();const r=await ps('$drive=Get-CimInstance Win32_LogicalDisk -Filter '+quote("DeviceID='"+letter+":'")+"\nif(-not $drive -or $drive.DriveType -notin @(2,5)){throw 'VOLUME_NOT_REMOVABLE'}\n$s=New-Object -ComObject Shell.Application\n$item=$s.Namespace(17).ParseName("+quote(letter+':')+")\nif(-not $item){throw 'VOLUME_NOT_FOUND'}\n$item.InvokeVerb('Eject')\nStart-Sleep -Milliseconds 800\n@{requested=$true;path="+quote(letter+':\\')+";ejected=(-not (Test-Path -LiteralPath "+quote(letter+':\\')+"))} | ConvertTo-Json -Compress",c);return JSON.parse(output(r));});
 for(const [tool,action] of [['archive.compress_zip','zip_compress'],['archive.extract_zip','zip_extract']])add(tool,'Create/extract Windows ZIP archives transactionally. Existing destinations require explicit overwrite and Full mode; extraction preserves unrelated destination entries. Preserves Unicode/hidden files; rejects links, Windows name collisions, traversal and archives over 10,000 entries or 512 MiB.',async(args,c)=>{
  const source=await assertAllowedPath(args.source,config,{mustExist:true}),destination=await assertAllowedPath(args.destination,config,{mustExist:false});
  if(tool.endsWith('compress_zip')&&!destination.toLowerCase().endsWith('.zip'))throw fail('ZIP_EXTENSION_REQUIRED');
  assertNoProtectedDescendants(source,config);assertNoProtectedDescendants(destination,config);
  // Extraction only creates a new directory. The native transaction validates
  // every member before writing and atomically moves that directory into place.
  return publishArchive(config,{...args,source,destination},tool.endsWith('compress_zip')?'compress':'extract',(captured,artifact)=>native(action,{source:captured,destination:artifact},c,{timeoutMs:600000}),c);
 });
 const winget=path.join(os.homedir(),'AppData/Local/Microsoft/WindowsApps/winget.exe');
 const packageRun=async(args,c)=>{try{await fs.access(winget);}catch{throw fail('WINGET_NOT_INSTALLED');}const r=await c.processManager.exec({executable:winget,args,cwd:os.homedir(),timeoutMs:1800000,signal:c.signal});return {exitCode:r.exitCode,timedOut:r.timedOut,success:r.exitCode===0&&!r.timedOut,output:output(r).slice(-30000),sessionId:r.sessionId};};
 add('app.update_check','List available WinGet package upgrades without installing. Returns the actual bounded WinGet output and exit status.',(args,c)=>packageRun(['upgrade','--accept-source-agreements','--disable-interactivity'],c));
 add('app.update','Upgrade one exact WinGet package ID. Does not choose a fuzzy match, bypass signatures, or force close apps. Installer elevation may require Windows interaction.',async(args,c)=>{if(args.manager!=='winget')throw fail('WINDOWS_PACKAGE_MANAGER_INVALID');if(!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,199}$/.test(args.package))throw fail('PACKAGE_ID_INVALID');return packageRun(['upgrade','--id',args.package,'--exact','--source','winget','--accept-source-agreements','--accept-package-agreements','--disable-interactivity'],c);},{inputProperties:{manager:{type:'string',enum:['winget']}}});
 add('app.update_all','Upgrade available WinGet packages without forcing pinned packages, unknown versions or app shutdown. Reports the real aggregate exit status.',async(args,c)=>{if(args.manager&&!['all','winget'].includes(args.manager))throw fail('WINDOWS_PACKAGE_MANAGER_INVALID');return packageRun(['upgrade','--all','--source','winget','--accept-source-agreements','--accept-package-agreements','--disable-interactivity'],c);},{inputProperties:{manager:{type:'string',enum:['all','winget']}}});
 add('app.install_file','Open a local MSI/EXE/MSIX installer in its normal Windows UI, or transactionally extract a portable ZIP under the user Programs folder. Personal Commands self-installers use a hash-bound temporary current-user task so stopping the old agent cannot kill its update. Set silent=true only for a Personal Commands self-installer; it returns a verified connection receipt or an unresolved outcome, and never silently installs other packages. Reuse one operationId to reconcile its receipt.',async(args,c)=>{const target=await assertAllowedPath(args.path,config,{mustExist:true});const ext=path.extname(target).toLowerCase();if(ext==='.zip'){if(args.silent)throw fail('INSTALLER_SILENT_UNSUPPORTED');if(args.scope==='system')throw fail('PORTABLE_USER_SCOPE_REQUIRED');const name=args.appName??path.basename(target,'.zip');if(!/^[\p{L}\p{N} ._-]{1,100}$/u.test(name)||/[. ]$/.test(name)||['.','..'].includes(name))throw fail('APP_NAME_INVALID');const destination=await assertAllowedPath(path.join(os.homedir(),'AppData/Local/Programs',name),config,{mustExist:false});assertNoProtectedDescendants(destination,config);return native('zip_extract',{source:target,destination},c,{timeoutMs:600000});}if(!['.exe','.msi','.msix','.msixbundle','.appx','.appxbundle'].includes(ext))throw fail('WINDOWS_INSTALLER_TYPE_UNSUPPORTED');if(companionInstaller(target))return launchCompanionInstaller(config,{...args,path:target},c);if(args.silent)throw fail('INSTALLER_SILENT_UNSUPPORTED');await desktop({action:'open_path',path:target});return {installerOpened:true,path:target,installationVerified:false};});
 if(config.experimentalFleetAdoption===true)add('app.fleet_adopt','Adopt the current paired Windows identity into the signed fleet supervisor using one exact release offer. The fixed handoff schedules an independent current-user task and a recovery watchdog before retiring the old worker. It never enrolls a new identity, changes Full/Stop/privacy, or accepts an arbitrary command.',async(args,c)=>{
  const offer=await assertAllowedPath(args.offer,config,{mustExist:true});
  return launchWindowsFleetAdoption(config,{...args,offer},c);
 });
 add('app.check_for_updates_ui','Invoke an exact update menu item in the expected foreground Windows app. Specify menu/item when the app uses different labels; unavailable menus are reported explicitly.',(args,c)=>desktop({...args,action:'menu_click',expectedApp:args.app,menu:args.menu??'Help',item:args.item??'Check for Updates'}),{inputProperties:{menu:{type:'string',minLength:1,maxLength:200},item:{type:'string',minLength:1,maxLength:200},expectedPid:{type:'integer',minimum:1},expectedWindowNumber:{type:'integer',minimum:1}}});
 add('ui.menu_click','Invoke one exact Windows UI Automation menu path in the expected foreground app/window. Rejects duplicate items, disabled items and replaced windows.',args=>desktop({...args,action:'menu_click'}),{inputProperties:{expectedPid:{type:'integer',minimum:1},expectedWindowNumber:{type:'integer',minimum:1}}});
 add('app.recover','Restore a minimized exact Windows app PID, request graceful close, or force terminate that PID when force=true. Accepts app.list executable names; never chooses by process name alone.',args=>desktop({...args,app:path.win32.basename(args.app).replace(/\.exe$/i,''),action:'recover',recoveryAction:args.action}));
 add('credential.fill_keychain','Windows equivalent of the legacy Keychain tool: fill the focused password field from one exact Windows Credential Manager generic target (service). Never returns or copies the credential. Chrome/Edge require expectedOrigin and a verified native address bar; browser password stores are not imported.',args=>desktop({...args,action:'fill_credential'}),{inputProperties:{kind:{type:'string',enum:['generic']},expectedPid:{type:'integer',minimum:1},expectedWindowNumber:{type:'integer',minimum:1}},inputRequired:['service']});
 add('terminal.app_run','Run PowerShell in a visible, owned command window. Reports the actual shell exit code or a pending process session. Command text is stored in a private script file, not the process command line.',async(args,c)=>{
  const cwd=await assertAllowedPath(args.cwd??os.homedir(),config,{mustExist:true});const dir=path.join(config.stateDir,'visible-terminal');await fs.mkdir(dir,{recursive:true});const file=path.join(dir,randomUUID()+'.ps1');
  await fs.writeFile(file,'\uFEFF$ErrorActionPreference="Stop"\r\nSet-Location -LiteralPath '+quote(cwd)+'\r\n$global:LASTEXITCODE=0\r\n'+args.command+'\r\n$pcResult=if($?){$global:LASTEXITCODE}else{1}\r\nStart-Sleep -Milliseconds 1200\r\nexit $pcResult\r\n',{flag:'wx',mode:0o600});
  let session;try{session=c.processManager.start({executable:path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),args:['-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',file],cwd,visible:true,signal:c.signal});}catch(e){await fs.rm(file,{force:true});throw e;}
  void c.processManager.waitForExit(session.sessionId).finally(()=>fs.rm(file,{force:true})).catch(()=>{});
  for(let i=0;i<40;i++){const s=c.processManager.get(session.sessionId);if(s.status!=='running')return {opened:true,app:'Windows PowerShell',sessionId:s.sessionId,completed:true,executionVerified:true,success:s.exitCode===0,exitCode:s.exitCode};await delay(100);}
  return {opened:true,app:'Windows PowerShell',sessionId:session.sessionId,pending:true,completed:false,executionVerified:false};
 });
 return entries;
}
