import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {ProcessManager} from '../src/process-manager.mjs';
import {tempConfig} from './helpers.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),windows=process.platform==='win32';
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
function run(code){const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',"[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false);"+code],{encoding:'utf8',windowsHide:true,timeout:20000});assert.equal(r.status,0,r.stderr||r.stdout);return r.stdout.trim();}

test('control panel resolves the selected task on every refresh instead of retaining its launch release',async()=>{
 const source=await fs.readFile(path.join(root,'scripts/device-control.ps1'),'utf8');
 const refresh=source.slice(source.indexOf('$refresh = {'),source.indexOf('$selectControl='));
 assert.match(refresh,/Get-PcControlWorkerPath -StateDir \$deviceState -TaskName \$TaskName/);
 assert(refresh.indexOf('Get-PcControlWorkerPath')<refresh.indexOf('Get-PcConnectionView'));
});

test('installer launches only its first-party controls through the desktop shell, with no breakaway or elevation',async()=>{
 const source=await fs.readFile(path.join(root,'native/windows/open-device-control.ps1'),'utf8');
 assert.match(source,/FindWindowSW\(0,\$null,8,\[ref\]\$pcDesktopWindow,1\)/);
 assert.match(source,/\.Document\.Application/);assert.match(source,/device-control\.ps1/);
 assert.doesNotMatch(source,/runas|BREAKAWAY|CreateProcess|Set-PcLocalControlSelection|Remove-Item/);
 const installer=await fs.readFile(path.join(root,'../cloud/connection/installer/windows/PersonalCommands.nsi'),'utf8');
 assert.match(installer,/open-device-control\.ps1/);assert.doesNotMatch(installer,/ExecShell[^\n]*device-control\.ps1/);
 const bundle=await fs.readFile(path.join(root,'src/companion/package.mjs'),'utf8');assert.match(bundle,/open-device-control\.ps1/);
});

test('runtime overlay includes the maintenance helper required by the Control window',async()=>{
 const control=await fs.readFile(path.join(root,'scripts/device-control.ps1'),'utf8');
 const overlay=await fs.readFile(path.join(root,'scripts/install-windows-runtime-overlay.ps1'),'utf8');
 const copyLine=overlay.split(/\r?\n/).find(line=>line.startsWith("foreach($pcPart in @('launch-device.ps1'"));
 assert.match(control,/native\\windows\\maintenance-setup\.ps1/);
 assert(copyLine?.includes("'maintenance-setup.ps1'"),'overlay must copy the new helper into an older native release');
});

test('native selected-task binding accepts a new release and rejects missing, foreign, ambiguous or malformed targets',{skip:!windows},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-selected-control-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const library=path.join(root,'native/windows/device-lifecycle.ps1'),install=path.join(dir,'new café release'),state=path.join(dir,'owned state'),worker=path.join(install,'scripts/start-device.mjs');
 const launch=path.join(install,'native/windows/launch-device.ps1'),exe=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const argumentsText='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+launch+'" -NodePath "'+process.execPath+'" -WorkerPath "'+worker+'" -StateDir "'+state+'"';
 const cases=[{name:'selected new release',actions:[{Execute:exe,Arguments:argumentsText}],expected:worker},{name:'wrong state',actions:[{Execute:exe,Arguments:argumentsText.replace(state,path.join(dir,'foreign'))}],expected:null},{name:'wrong launcher',actions:[{Execute:exe,Arguments:argumentsText.replace(launch,path.join(dir,'foreign.ps1'))}],expected:null},{name:'foreign executable',actions:[{Execute:'foreign.exe',Arguments:argumentsText}],expected:null},{name:'multiple actions',actions:[{Execute:exe,Arguments:argumentsText},{Execute:exe,Arguments:argumentsText}],expected:null},{name:'ambiguous duplicate worker',actions:[{Execute:exe,Arguments:argumentsText+' -WorkerPath "'+worker+'"'}],expected:null},{name:'task absent',actions:null,expected:null}];
 for(const row of cases){const file=path.join(dir,'case.json');await fs.writeFile(file,JSON.stringify(row.actions));const result=JSON.parse(run(`$ErrorActionPreference='Stop';. ${quote(library)};$script:ownedActions=Get-Content -LiteralPath ${quote(file)} -Raw -Encoding UTF8|ConvertFrom-Json;function Get-ScheduledTask {if($null -eq $script:ownedActions){throw 'owned missing task'};return @{Actions=@($script:ownedActions)}};$v=Get-PcControlWorkerPath -StateDir ${quote(state)} -TaskName 'PC Owned Selected Task';if($null -eq $v){'null'}else{ConvertTo-Json -InputObject $v -Compress}`));assert.equal(result,row.expected,row.name);}
});

test('actual selected-task readback and desktop-owned control window survive launch retirement, replace only the exact prior panel and preserve controls',{skip:!windows,timeout:90000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-control-update-owned-')),state=path.join(dir,'state'),old=path.join(dir,'old release'),current=path.join(dir,'new café release'),foreign=path.join(dir,'foreign state'),task='PC Control Update '+randomUUID();
 const children=[],manager=new ProcessManager(await tempConfig()),alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};let panelPid;
 try {
  for(const base of [old,current])await fs.mkdir(path.join(base,'scripts'),{recursive:true});
  await fs.mkdir(path.join(current,'native/windows'),{recursive:true});await fs.mkdir(path.join(state,'runtime'),{recursive:true});await fs.mkdir(foreign);
  for(const name of ['device-lifecycle.ps1','local-control.ps1','maintenance-setup.ps1','launch-device.ps1','process-job.ps1','open-device-control.ps1'])await fs.copyFile(path.join(root,'native/windows',name),path.join(current,'native/windows',name));
  await fs.copyFile(path.join(root,'scripts/device-control.ps1'),path.join(current,'scripts/device-control.ps1'));
  const oldPanel=path.join(old,'scripts/device-control.ps1');await fs.writeFile(oldPanel,"param([string]$StateDir,[string]$TaskName)\nAdd-Type -AssemblyName System.Windows.Forms\n$f=New-Object Windows.Forms.Form;$f.Text='Personal Commands - Control - This Windows PC';[void]$f.ShowDialog();$f.Dispose()\n");
  const controls={'runtime/full-control.json':JSON.stringify({version:1,mode:'full',noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}),'runtime/KILL_SWITCH':'owned preserved stop','runtime/PRIVATE_HUMAN':'owned preserved privacy'};
  for(const [name,text]of Object.entries(controls))await fs.writeFile(path.join(state,name),text);
  const worker=path.join(current,'scripts/start-device.mjs');await fs.writeFile(worker,`import fs from 'node:fs';const file=${JSON.stringify(path.join(state,'connection-status.json'))};const write=()=>fs.writeFileSync(file,JSON.stringify({status:'connected',processId:process.pid,deviceId:'owned-control-fixture',updatedAt:new Date().toISOString(),control:{effectiveMode:'full',configuredMode:'full',selectionReason:'LOCAL_USER_FULL_CONTROL'}}));write();setInterval(write,500);setTimeout(()=>process.exit(0),120000);`);
  const library=path.join(current,'native/windows/device-lifecycle.ps1');
  run(`$ErrorActionPreference='Stop';. ${quote(library)};$doc=[xml](New-PcDeviceTaskXml -InstallRoot ${quote(current)} -NodePath ${quote(process.execPath)} -StateDir ${quote(state)} -TaskName ${quote(task)});[void]$doc.Task.RemoveChild($doc.Task.Triggers);Register-ScheduledTask -TaskName ${quote(task)} -Xml $doc.OuterXml|Out-Null;Start-ScheduledTask -TaskName ${quote(task)}`);
  for(let i=0;i<100&&!await fs.stat(path.join(state,'connection-status.json')).catch(()=>null);i++)await delay(100);
  const view=JSON.parse(run(`$ErrorActionPreference='Stop';. ${quote(library)};$selected=Get-PcControlWorkerPath -StateDir ${quote(state)} -TaskName ${quote(task)};@{selected=$selected;oldView=(Get-PcConnectionView -StateDir ${quote(state)} -WorkerPath ${quote(path.join(old,'scripts/start-device.mjs'))});currentView=(Get-PcConnectionView -StateDir ${quote(state)} -WorkerPath $selected)}|ConvertTo-Json -Depth 5 -Compress`));
  assert.equal(view.selected,worker);assert.equal(view.oldView.status,'offline');assert.equal(view.currentView.status,'connected');
  await fs.writeFile(path.join(state,'installation.json'),JSON.stringify({phase:'verified',taskName:task,installRoot:current,previousInstallRoot:old}));
  // Retain the actual first-party shortcut's quoted argument representation.
  for(const [stateDir,taskName]of [[state,task],[foreign,'PC Unrelated Control']])children.push(spawn(ps,['-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File','"'+oldPanel+'"','-StateDir','"'+stateDir+'"','-TaskName','"'+taskName+'"'],{windowsHide:false,windowsVerbatimArguments:true,stdio:'ignore'}));
  for(let i=0;i<50;i++){const visible=JSON.parse(run(`@(${children.map(p=>p.pid).join(',')})|ForEach-Object {$p=Get-Process -Id $_;@{pid=$p.Id;window=$p.MainWindowTitle;handle=$p.MainWindowHandle.ToInt64()}}|ConvertTo-Json -Compress`));if(visible.every(p=>p.handle&&p.window==='Personal Commands - Control - This Windows PC'))break;await delay(100);}
  const prior=JSON.parse(run(`@(${children.map(p=>p.pid).join(',')})|ForEach-Object {$p=Get-Process -Id $_;@{pid=$p.Id;window=$p.MainWindowTitle;handle=$p.MainWindowHandle.ToInt64()}}|ConvertTo-Json -Compress`));t.diagnostic('Prior native fixture windows: '+JSON.stringify(prior));assert(prior.every(p=>p.handle&&p.window==='Personal Commands - Control - This Windows PC'));
  const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(current,'native/windows/open-device-control.ps1'),'-StateDir',state,'-TaskName',task];
  const launched=await manager.exec({executable:ps,args,cwd:current,timeoutMs:25000});assert.equal(launched.exitCode,0,launched.rendered);const actual=JSON.parse(launched.lines.filter(x=>x.kind==='stdout').map(x=>x.text).join('\n'));panelPid=actual.processId;
  t.diagnostic('Observed native owner UI launch: '+JSON.stringify(actual));assert.equal(actual.opened,true);assert.equal(actual.connectionVerified,false);assert(alive(panelPid));await delay(800);assert(alive(panelPid),'owner UI died with the completed managed launcher');
  for(let i=0;i<50&&alive(children[0].pid);i++)await delay(100);assert.equal(alive(children[0].pid),false,'exact old panel was not retired');assert.equal(alive(children[1].pid),true,'foreign state/task panel was closed');
  const repeated=await manager.exec({executable:ps,args,cwd:current,timeoutMs:25000});assert.equal(repeated.exitCode,0,repeated.rendered);assert.equal(JSON.parse(repeated.lines.filter(x=>x.kind==='stdout').map(x=>x.text).join('\n')).processId,panelPid,'opening current controls created a duplicate panel');
  // Replace the actual disposable task while the same owner window remains
  // open. Independently inspect that window through the native provider.
  const next=path.join(dir,'next release'),nextWorker=path.join(next,'scripts/start-device.mjs');await fs.mkdir(path.join(next,'native/windows'),{recursive:true});await fs.mkdir(path.join(next,'scripts'));
  for(const name of ['launch-device.ps1','device-lifecycle.ps1','process-job.ps1'])await fs.copyFile(path.join(current,'native/windows',name),path.join(next,'native/windows',name));
  await fs.writeFile(nextWorker,(await fs.readFile(worker,'utf8')).replaceAll('owned-control-fixture','owned-control-updated'));
  run(`$ErrorActionPreference='Stop';. ${quote(library)};Stop-PcDeviceTaskAndWait -TaskName ${quote(task)};$doc=[xml](New-PcDeviceTaskXml -InstallRoot ${quote(next)} -NodePath ${quote(process.execPath)} -StateDir ${quote(state)} -TaskName ${quote(task)});[void]$doc.Task.RemoveChild($doc.Task.Triggers);Register-ScheduledTask -TaskName ${quote(task)} -Xml $doc.OuterXml -Force|Out-Null;Start-ScheduledTask -TaskName ${quote(task)}`);
  const {windowsDesktop}=await import('../src/platform/windows.mjs');let snapshot;
  for(let i=0;i<40;i++){snapshot=await windowsDesktop({action:'snapshot',expectedApp:'powershell.exe',expectedPid:panelPid,expectedWindowNumber:actual.windowNumber,maxElements:50,includeValues:true});if(snapshot.elements?.some(e=>e.role==='Text'&&e.name.startsWith('Connection: connected')&&e.name.includes('owned-control-updated')))break;await delay(150);}
  const statusText=snapshot.elements?.find(e=>e.role==='Text'&&e.name.startsWith('Connection:'))?.name;
  assert.match(statusText??'',/^Connection: connected/);assert(statusText.includes('owned-control-updated'),'existing window did not follow the newly selected release');assert(alive(panelPid));
  for(const [name,text]of Object.entries(controls))assert.equal(await fs.readFile(path.join(state,name),'utf8'),text);
  t.diagnostic(JSON.stringify({view,statusText,ownerPanelPid:panelPid,launcherRootExited:launched.rootExited,ownerPanelSurvived:true,priorClosed:true,foreignPreserved:true,duplicatePrevented:true,controlsPreserved:true,actualTaskReplacementObserved:true}));
 }finally{
  if(panelPid)try{run(`$p=Get-Process -Id ${panelPid} -ErrorAction SilentlyContinue;if($p){[void]$p.CloseMainWindow();[void]$p.WaitForExit(5000)}`);}catch{}
  for(const child of children){child.kill();if(child.exitCode===null&&child.signalCode===null)await new Promise(resolve=>child.once('close',resolve));}
  run(`$t=Get-ScheduledTask -TaskName ${quote(task)} -ErrorAction SilentlyContinue;if($t){Stop-ScheduledTask -TaskName ${quote(task)};Unregister-ScheduledTask -TaskName ${quote(task)} -Confirm:$false};if(Get-ScheduledTask -TaskName ${quote(task)} -ErrorAction SilentlyContinue){throw 'OWNED_TASK_REMAINS'}`);
  manager.stopAll('SIGKILL');await Promise.all([...manager.sessions.values()].map(s=>s.done));await fs.rm(manager.config.__root,{recursive:true,force:true});
  await fs.rm(dir,{recursive:true,force:true,maxRetries:20,retryDelay:150});assert.equal(await fs.stat(dir).then(()=>true,()=>false),false);
 }
});
