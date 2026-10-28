import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';

const native=new URL('../native/windows/',import.meta.url);
const quote=value=>`'${value.replaceAll("'","''")}'`;
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
async function until(predicate,timeoutMs=10000){
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){const value=await predicate();if(value)return value;await pause(100);}
 return null;
}
async function stopSpawned(child){
 if(!child)return;
 if(child.exitCode===null&&child.signalCode===null)child.kill();
 await until(()=>child.exitCode!==null||child.signalCode!==null,5000);
}
async function removeFixture(root){
 for(let attempt=0;attempt<40;attempt++){
  try{await fs.rm(root,{recursive:true,force:true});return;}
  catch(error){if(!['EPERM','EBUSY','ENOTEMPTY'].includes(error?.code)||attempt===39)throw error;await pause(250);}
 }
}

test('Mesh KVM task uses a GUI-subsystem host with no console and kill-on-close job',async()=>{
 const build=await fs.readFile(new URL('../scripts/build-windows-native.ps1',import.meta.url),'utf8');
 const host=await fs.readFile(new URL('ProcessHost.cs',native),'utf8');
 const lifecycle=await fs.readFile(new URL('device-lifecycle.ps1',native),'utf8');
 assert.match(build,/\/target:winexe \/define:MESH_KVM_TASK_HOST/);
 assert.match(host,/#if MESH_KVM_TASK_HOST[\s\S]*GetConsoleWindow\(\)==IntPtr\.Zero/);
 assert.match(host,/0x08000004u/); // CREATE_NO_WINDOW | CREATE_SUSPENDED
 assert.match(host,/limits\.basic\.flags=0x2000/); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
 assert.match(lifecycle,/\$command\.InnerText=Join-Path \$InstallRoot 'bin\\windows\\MeshKvmHost\.exe'/);
});

test('Windows Mesh task host preserves visible foreground and stops its supervisor and nested worker', {skip:process.platform!=='win32'}, async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-mesh-task-host-'));
 const bin=path.join(root,'bin','windows'),nativeDir=path.join(root,'native','windows'),scripts=path.join(root,'scripts'),state=path.join(root,'state');
 await Promise.all([bin,nativeDir,scripts,state].map(dir=>fs.mkdir(dir,{recursive:true})));
 const framework=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319'),csc=path.join(framework,'csc.exe');
 const source=fileURLToPath(new URL('ProcessHost.cs',native));
 const exe=path.join(bin,'MeshKvmHost.exe'),normalExe=path.join(bin,'ProcessHost.exe'),probeExe=path.join(bin,'ForegroundProbe.exe'),fixtureExe=path.join(bin,'VisibleForegroundFixture.exe');
 const launcher=path.join(nativeDir,'launch-mesh-kvm-sidecar.ps1'),worker=path.join(scripts,'start-mesh-kvm-sidecar.mjs'),ready=path.join(state,'ready.txt');
 let host=null,foregroundFixture=null,supervisorPid=0,nestedWorkerPid=0;
 try{
  const normalBuild=spawnSync(csc,['/nologo','/target:exe','/platform:x64','/out:'+normalExe,'/reference:System.dll','/reference:System.Core.dll','/reference:System.Web.Extensions.dll',source],{encoding:'utf8',timeout:20000});
  assert.equal(normalBuild.status,0,normalBuild.stderr||normalBuild.stdout);
  const built=spawnSync(csc,['/nologo','/target:winexe','/define:MESH_KVM_TASK_HOST','/platform:x64','/out:'+exe,'/reference:System.dll','/reference:System.Core.dll','/reference:System.Web.Extensions.dll',source],{encoding:'utf8',timeout:20000});
  assert.equal(built.status,0,built.stderr||built.stdout);
  const checked=spawnSync(exe,['--self-check'],{encoding:'utf8',timeout:10000,windowsHide:false});
  assert.equal(checked.status,0,checked.stderr||checked.stdout);
  await fs.writeFile(launcher,'param([string]$NodePath,[string]$WorkerPath,[string]$StateDir)\n[IO.File]::WriteAllText((Join-Path $StateDir "ready.txt"),[string]$PID)\nwhile($true){Start-Sleep -Milliseconds 100}\n');
  await fs.writeFile(worker,'// Exact owned worker path for the launcher fixture.\n');
  const probeSource=path.join(root,'ForegroundProbe.cs');
  await fs.writeFile(probeSource,'using System;using System.IO;using System.Runtime.InteropServices;class Probe{[DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);[DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);static void Main(string[] args){var h=GetForegroundWindow();uint pid=0;if(h!=IntPtr.Zero)GetWindowThreadProcessId(h,out pid);File.WriteAllText(args[0],h.ToInt64()+"|"+pid+"|"+IsWindowVisible(h));}}');
  const probeBuild=spawnSync(csc,['/nologo','/target:winexe','/platform:x64','/out:'+probeExe,probeSource],{encoding:'utf8',timeout:20000});
  assert.equal(probeBuild.status,0,probeBuild.stderr||probeBuild.stdout);
  const fixtureSource=path.join(root,'VisibleForegroundFixture.cs');
  await fs.writeFile(fixtureSource,'using System;using System.IO;using System.Diagnostics;using System.Windows.Forms;using System.Runtime.InteropServices;class Fixture{[DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr h);[STAThread]static void Main(string[] args){var form=new Form();form.Text="Personal Commands disposable foreground fixture";form.Width=320;form.Height=120;form.TopMost=true;form.Shown+=(s,e)=>{SetForegroundWindow(form.Handle);File.WriteAllText(args[0],Process.GetCurrentProcess().Id.ToString());};Application.Run(form);}}');
  const fixtureBuild=spawnSync(csc,['/nologo','/target:winexe','/platform:x64','/out:'+fixtureExe,'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',fixtureSource],{encoding:'utf8',timeout:20000});
  assert.equal(fixtureBuild.status,0,fixtureBuild.stderr||fixtureBuild.stdout);
  const probe=async()=>{const report=path.join(root,'foreground.txt');const result=spawnSync(probeExe,[report],{encoding:'utf8',timeout:10000,windowsHide:false});assert.equal(result.status,0,result.stderr||result.stdout);const [hwnd,pid,visible]=(await fs.readFile(report,'utf8')).split('|');return {hwnd:Number(hwnd),pid:Number(pid),visible:visible==='True'};};
  const fixtureReady=path.join(root,'fixture-ready.txt');
  foregroundFixture=spawn(fixtureExe,[fixtureReady],{windowsHide:false,stdio:'ignore'});
  const fixtureStarted=await until(async()=>{try{return Number(await fs.readFile(fixtureReady,'utf8'))===foregroundFixture.pid;}catch{return false;}},5000);
  const acquired=fixtureStarted?await until(async()=>{const current=await probe();return current.pid===foregroundFixture.pid&&current.visible?current:null;},5000):null;
  const before=acquired??await probe();
  if(!acquired)t.diagnostic('Disposable fixture could not acquire foreground; using the existing visible foreground window when available.');
  host=spawn(exe,['--mesh-kvm-task',launcher,process.execPath,worker,state],{windowsHide:false,stdio:'ignore'});
  const observed=await until(async()=>{try{return Number(await fs.readFile(ready,'utf8'))||null;}catch{return null;}});
  assert(observed>0,'Windowless host failed to launch its supervisor');supervisorPid=observed;
  const during=await probe();
  host.kill();
  assert(await until(()=>!alive(host.pid),10000),'Stopping the task host left its GUI process running');
  assert(await until(()=>!alive(supervisorPid),10000),'Stopping the task host left its PowerShell supervisor running');
  // Exercise the actual shipped supervisor too. It creates a second job for
  // Node under the GUI host's job; a dummy PowerShell loop cannot detect a
  // nested-job launch failure or a child that survives Task Scheduler stop.
  await Promise.all(['launch-mesh-kvm-sidecar.ps1','device-lifecycle.ps1','process-job.ps1'].map(async name=>{
   await fs.copyFile(fileURLToPath(new URL(name,native)),path.join(nativeDir,name));
  }));
  const nestedReady=path.join(state,'nested-ready.json');
  await fs.writeFile(worker,'import fs from "node:fs";import path from "node:path";import net from "node:net";const server=net.createServer(s=>s.end("ok"));server.listen(0,"127.0.0.1",()=>fs.writeFileSync(path.join(process.env.PC_DEVICE_STATE,"nested-ready.json"),JSON.stringify({pid:process.pid,port:server.address().port})));\n');
  host=spawn(exe,['--mesh-kvm-task',launcher,process.execPath,worker,state],{windowsHide:false,stdio:'ignore'});
  const nested=await until(async()=>{try{return JSON.parse(await fs.readFile(nestedReady,'utf8'));}catch{return null;}},15000);
  assert(nested?.pid>0&&nested?.port>0,'The real sidecar supervisor did not launch its nested Node job');
  nestedWorkerPid=nested.pid;
  const nestedForeground=await probe();
  await t.test('GUI host and real supervisor retain a visible foreground window',
   {skip:before.hwnd===0||!before.visible?'No visible foreground was available to this test process.':false},()=>{
    assert.equal(during.pid,before.pid,'The GUI host replaced the visible foreground process');
    assert.equal(during.hwnd,before.hwnd,'The GUI host replaced the visible foreground handle');
    assert.equal(nestedForeground.pid,before.pid,'The real supervisor replaced the visible foreground process');
    assert.equal(nestedForeground.hwnd,before.hwnd,'The real supervisor replaced the visible foreground handle');
   });
  host.kill();
  assert(await until(()=>!alive(host.pid),10000),'Stopping the real supervisor host left the GUI process running');
  assert(await until(()=>!alive(nestedWorkerPid),10000),'Stopping the real supervisor host left its Node listener running');
 }finally{
  await stopSpawned(host);
  if(supervisorPid&&alive(supervisorPid))process.kill(supervisorPid);
  if(nestedWorkerPid&&alive(nestedWorkerPid))process.kill(nestedWorkerPid);
  await stopSpawned(foregroundFixture);
  await removeFixture(root);
 }
});

test('Windows task action parser accepts the legacy task for migration and rejects foreign actions', {skip:process.platform!=='win32'}, async()=>{
 const file=fileURLToPath(new URL('device-lifecycle.ps1',native));
 const command=`. ${quote(file)}; $root='C:\\Users\\Owner\\PersonalCommands\\releases\\fixture\\agent';$node='C:\\Node\\node.exe';$state='C:\\Users\\Owner\\.personal-commands-device';`+
  `$xml=New-PcMeshKvmTaskXml -InstallRoot $root -NodePath $node -StateDir $state;$d=[xml]$xml;$exec=$d.SelectSingleNode("//*[local-name()='Actions']/*[local-name()='Exec']");`+
  `$task=[pscustomobject]@{Actions=@([pscustomobject]@{Execute=$exec.Command;Arguments=$exec.Arguments})};$new=Get-PcMeshKvmTaskActionInfo $task;`+
  `if($new.kind -cne 'windowless_host' -or $new.root -ine $root -or $new.state -ine $state){exit 41};`+
  `$task.Actions[0].Execute="$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";`+
  `$task.Actions[0].Arguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+(Join-Path $root 'native\\windows\\launch-mesh-kvm-sidecar.ps1')+'" -NodePath "'+$node+'" -WorkerPath "'+(Join-Path $root 'scripts\\start-mesh-kvm-sidecar.mjs')+'" -StateDir "'+$state+'"';`+
  `if((Get-PcMeshKvmTaskActionInfo $task).kind -cne 'legacy_powershell'){exit 42};`+
  `$task.Actions[0].Arguments+=' -Extra arbitrary';if(Get-PcMeshKvmTaskActionInfo $task){exit 43};exit 0`;
 const result=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',timeout:12000,windowsHide:true});
 assert.equal(result.status,0,result.stderr||result.stdout);
});

test('legacy Mesh task rollback remains disabled while a prior windowless task may restart', {skip:process.platform!=='win32'}, async()=>{
 const file=fileURLToPath(new URL('device-lifecycle.ps1',native));
 const command=`. ${quote(file)}; $xml=New-PcMeshKvmTaskXml -InstallRoot 'C:\\fixture\\agent' -NodePath 'C:\\fixture\\node.exe' -StateDir 'C:\\fixture\\state';`+
  `$legacy=Get-PcMeshKvmRollbackPlan -PreviousXml $xml -PreviousKind legacy_powershell -PreviouslyEnabled $true -KeepDisconnected $false;`+
  `if($legacy.restart -or -not $legacy.legacyDisabled -or ([xml]$legacy.xml).Task.Settings.Enabled -ne 'false'){exit 51};`+
  `$modern=Get-PcMeshKvmRollbackPlan -PreviousXml $xml -PreviousKind windowless_host -PreviouslyEnabled $true -KeepDisconnected $false;`+
  `if(-not $modern.restart -or $modern.legacyDisabled -or ([xml]$modern.xml).Task.Settings.Enabled -ne 'true'){exit 52};`+
  `$paused=Get-PcMeshKvmRollbackPlan -PreviousXml $xml -PreviousKind windowless_host -PreviouslyEnabled $true -KeepDisconnected $true;`+
  `if($paused.restart -or ([xml]$paused.xml).Task.Settings.Enabled -ne 'false'){exit 53};exit 0`;
 const result=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',timeout:12000,windowsHide:true});
 assert.equal(result.status,0,result.stderr||result.stdout);
});
