import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {tempConfig} from './helpers.mjs';
import {companionInstaller,launchCompanionInstaller} from '../src/platform/windows-installer-handoff.mjs';

test('silent legacy handoff stages an independent watchdog before dispatch and verifies the new connection',async()=>{
 const script=await fs.readFile(new URL('../native/windows/installer-handoff.ps1',import.meta.url),'utf8');
 const watchdog=await fs.readFile(new URL('../native/windows/installer-watchdog.ps1',import.meta.url),'utf8');
 const installer=await fs.readFile(new URL('../scripts/install-windows-device.ps1',import.meta.url),'utf8');
 assert(script.indexOf('Register-ScheduledTask -TaskName $watchName')<script.indexOf('Start-ScheduledTask -TaskName $taskName'));
 assert.match(script,/StartWhenAvailable/);assert.match(script,/RepetitionInterval \(\[TimeSpan\]::FromMinutes\(1\)\)/);assert.match(script,/RepetitionDuration \(\[TimeSpan\]::FromDays\(1\)\)/);assert.match(script,/previousTaskXmlSha256/);
 assert.match(script,/INSTALLER_PREVIOUS_CONNECTION_UNVERIFIED/);
 assert.match(script,/view\.control\.sourceCommit/);
 assert.match(script,/release-channel\.json/);
 assert.match(watchdog,/request\.watchdogSha256/);
 assert.match(watchdog,/request\.previousTaskDefinitionSha256/);
 assert.match(watchdog,/INSTALLER_UNCERTAIN_ADMISSION/);
 assert.match(watchdog,/pending_setup/);assert.match(watchdog,/pending_installer/);
 assert.match(watchdog,/record\.newTaskDefinitionSha256/);
 assert.match(watchdog,/previousSessionId/);assert.match(watchdog,/deferLimitMinutes=23\*60/);
 assert.match(script,/Protect-Watchdog-Task \$watchName \$ownerSid \$runLevel/);
 assert.match(script,/SetSecurityDescriptor\(\$descriptor,16\)/);
 assert.match(script,/0x1201bf/);assert.match(script,/DiscretionaryAclProtected/);
 assert.match(watchdog,/INSTALLER_WATCH_DISARM_UNVERIFIED/);
 assert.match(watchdog,/phase='disarm_pending'/);
 assert.match(installer,/Write-InstallRecord 'start_attempted';Start-ScheduledTask/);
});

test('an elevated registrar grants its exact Limited watchdog permission to self-disarm',{skip:process.platform!=='win32'||process.env.PC_INSTALLER_WATCHDOG_ACL_NATIVE!=='1',timeout:60000},()=>{
 const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const fixture=fileURLToPath(new URL('./fixtures/windows-installer-watchdog-acl.ps1',import.meta.url));
 const handoff=fileURLToPath(new URL('../native/windows/installer-handoff.ps1',import.meta.url));
 const watchdog=fileURLToPath(new URL('../native/windows/installer-watchdog.ps1',import.meta.url));
 const result=JSON.parse(execFileSync(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fixture,'-Handoff',handoff,'-Watchdog',watchdog],{encoding:'utf8',windowsHide:true,timeout:55000}));
 assert.equal(result.phase,'passed');assert.equal(result.taskDisabled,true);assert.equal(result.childElevated,false);
});

test('self-installer selection and receipt verification reject contradictory acknowledgements',async()=>{
 assert(companionInstaller('C:\\Downloads\\PersonalCommands-Setup-123456789abc-x64.exe'));assert(!companionInstaller('Other.exe'));assert(!companionInstaller('PersonalCommands-Setup-123456789abc-x64.exe.bat'));
 const previous=process.env.SystemRoot;process.env.SystemRoot??=os.tmpdir();
 try{
  const config={stateDir:os.tmpdir(),killSwitchFile:path.join(os.tmpdir(),'custom-owner-stop')},args={path:'C:\\Downloads\\PersonalCommands-Setup-123456789abc-x64.exe',operationId:'owned-unit-operation'},clientId='owned-unit-client';
  const key=createHash('sha256').update(clientId+'\0'+args.operationId).digest('hex'),valid={schemaVersion:1,operationKey:key,taskName:'PersonalCommands.Installer.'+key,phase:'running',processId:123,installationVerified:false};
  const invoke=async(value,extra={},options=args)=>launchCompanionInstaller(config,options,{clientId,processManager:{exec:async request=>{assert(request.args.includes(config.killSwitchFile));assert.equal(request.args.includes('-SilentUpdate'),options.silent===true);return {exitCode:0,lines:[{text:JSON.stringify(value)}],...extra};}}});
  assert.equal((await invoke(valid)).installationVerified,false);
  for(const change of [{schemaVersion:2},{operationKey:'f'.repeat(64)},{taskName:'unrelated'},{phase:'unknown'},{processId:'123'},{processId:0},{phase:'exited',exitCode:null}])await assert.rejects(invoke({...valid,...change}),{code:'INSTALLER_HANDOFF_INVALID'});
  await assert.rejects(invoke({...valid,phase:'blocked'}),{code:'CONTROL_STATE_HOLD_ACTIVE'});await assert.rejects(invoke(valid,{timedOut:true}),{code:'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'});
  await assert.rejects(invoke({error:{code:'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'}}),e=>e.code==='INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'&&e.details.effectOutcome==='unknown'&&e.details.operationKey===key);
  await assert.rejects(invoke({error:{code:'INSTALLER_WATCHDOG_UNVERIFIED'}},{exitCode:1}),{code:'INSTALLER_WATCHDOG_UNVERIFIED'});
  const diagnostic={nativeErrorCode:5,hresult:-2147024891,exceptionType:'Win32Exception',scriptLine:156,action:'launch'};
  await assert.rejects(invoke({error:{code:'WINDOWS_NATIVE_LAUNCH_DENIED',diagnostic}},{exitCode:1}),e=>e.code==='WINDOWS_NATIVE_LAUNCH_DENIED'&&JSON.stringify(e.details?.diagnostic)===JSON.stringify(diagnostic));
  await assert.rejects(invoke({error:{code:'INSTALLER_HANDOFF_FAILED',diagnostic:{...diagnostic,exceptionType:'token secret path'}}},{exitCode:1}),e=>e.code==='INSTALLER_HANDOFF_FAILED'&&!e.details);
  await assert.rejects(invoke({error:{code:'INSTALLER_HANDOFF_FAILED',diagnostic:{...diagnostic,scriptLine:100001}}},{exitCode:1}),e=>e.code==='INSTALLER_HANDOFF_FAILED'&&!e.details);
  const silent={...args,silent:true,expectedSha256:'a'.repeat(64),expectedSourceCommit:'123456789abc'+'d'.repeat(28)};config.deviceConnectionStateDir='C:\\Users\\Owned\\.personal-commands-device';
  await assert.rejects(invoke({...valid,phase:'failed',reason:'INSTALLER_PREVIOUS_TASK_CHANGED'}, {},silent),{code:'INSTALLER_PREVIOUS_TASK_CHANGED'});
  const verified={...valid,phase:'verified',exitCode:0,sourceCommit:silent.expectedSourceCommit,installRoot:path.win32.join('C:\\Users\\Owned','PersonalCommands','releases',silent.expectedSourceCommit,'agent'),connection:'connected',installationVerified:true};
  assert.equal((await invoke(verified,{},silent)).installationVerified,true);
  for(const change of [{sourceCommit:'ffffffffffff'+'d'.repeat(28)},{installRoot:path.win32.join('C:\\Users\\Owned','PersonalCommands','releases','123456789abc','agent')},{installRoot:'C:\\Users\\Owned\\unrelated\\agent'},{installRoot:'releases\\'+silent.expectedSourceCommit+'\\agent'},{connection:'offline'},{installationVerified:false},{exitCode:null},{phase:'exited'}])await assert.rejects(invoke({...verified,...change},{},silent),{code:'INSTALLER_HANDOFF_INVALID'});
  const pending=await invoke({...valid,phase:'queued'}, {},silent);assert.equal(pending.effectOutcome,'unknown');assert.equal(pending.installationVerified,false);
  const unresolved=await invoke({...valid,phase:'unverified',reason:'INSTALLER_RESULT_UNVERIFIED',exitCode:0}, {},silent);assert.equal(unresolved.effectOutcome,'unknown');assert.equal(unresolved.installationVerified,false);
  const rollback=await invoke({...valid,phase:'rolled_back',reason:'INSTALLER_ROLLBACK_OBSERVED',exitCode:1,rollbackVerified:true}, {},silent);assert.equal(rollback.installationVerified,false);assert.equal(rollback.handoff.rollbackVerified,true);
  await assert.rejects(invoke({...valid,phase:'blocked',reason:'CONTROL_STATE_HOLD_ACTIVE',processId:null}, {},silent),e=>e.code==='CONTROL_STATE_HOLD_ACTIVE'&&!e.details);
  await assert.rejects(invoke({...valid,phase:'blocked',reason:'CONTROL_STATE_HOLD_ACTIVE',processId:123}, {},silent),e=>e.code==='CONTROL_STATE_HOLD_ACTIVE'&&e.details.effectOutcome==='unknown');
  await assert.rejects(invoke(verified),{code:'INSTALLER_HANDOFF_INVALID'});
  for(const changed of [{expectedSha256:null},{expectedSourceCommit:'f'.repeat(40)},{operationId:null}])await assert.rejects(invoke(valid,{}, {...silent,...changed}),{code:'INSTALLER_EXPECTATION_INVALID'});
 }finally{if(previous===undefined)delete process.env.SystemRoot;else process.env.SystemRoot=previous;}
});

// Real provider, shipped worker job, real UI process. Nothing targets the
// installed agent, production state, owner controls or an actual installer.
for(const control of ['custom-stop','remote-privacy','normal-exit'])test('a companion installer survives agent retirement and reconciles its descendants for '+control,{skip:process.platform!=='win32',timeout:90000},async t=>{
 const config=await tempConfig(),nonce=randomUUID(),root=config.__root;
 config.killSwitchFile=path.join(root,'custom-owner-stop');
 const key=createHash('sha256').update('owned-installer-fixture'+'\0'+nonce).digest('hex'),taskName='PersonalCommands.Installer.'+key;
 const fixture=path.join(root,'PersonalCommands-Setup-'+nonce.replaceAll('-','').slice(0,12)+'-x64.exe');
 const receipt=path.join(root,'fixture-pid.json'),tick=path.join(root,'fixture-tick.txt'),ack=path.join(root,'launch-ack.json'),worker=path.join(root,'worker.mjs'),close=path.join(root,'close-owned-ui');
 const cs=path.join(root,'Fixture.cs'),ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const source=`using System;using System.IO;using System.Windows.Forms;using System.Diagnostics;class Fixture{[STAThread]static void Main(){var f=new Form();f.Text="Owned installer handoff ${nonce}";var timer=new Timer();timer.Interval=100;timer.Tick+=(s,e)=>{File.WriteAllText(@"${tick.replaceAll('"','""')}",DateTime.UtcNow.Ticks.ToString());if(File.Exists(@"${close.replaceAll('"','""')}"))f.Close();};f.Shown+=(s,e)=>{var info=new ProcessStartInfo(@"${process.execPath.replaceAll('"','""')}","-e \\\"setInterval(()=>{},1000)\\\"");info.UseShellExecute=false;info.CreateNoWindow=true;var child=Process.Start(info);File.WriteAllText(@"${receipt.replaceAll('"','""')}","{\\"pid\\":"+Process.GetCurrentProcess().Id+",\\"childPid\\":"+child.Id+",\\"nonce\\":\\"${nonce}\\"}");timer.Start();};Application.Run(f);}}`;
 await fs.writeFile(cs,source);execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:winexe','/r:System.Windows.Forms.dll','/out:'+fixture,cs],{windowsHide:true,encoding:'utf8'});
 const moduleUrl=name=>pathToFileURL(fileURLToPath(new URL('../src/'+name,import.meta.url))).href;
 await fs.writeFile(worker,`import fs from 'node:fs';import {windowsExtendedProviders} from ${JSON.stringify(moduleUrl('platform/windows-extended.mjs'))};import {windowsDesktop} from ${JSON.stringify(moduleUrl('platform/windows.mjs'))};import {ProcessManager} from ${JSON.stringify(moduleUrl('process-manager.mjs'))};const config=${JSON.stringify({...config,allowedExecutables:[]})};config.allowedExecutables=new Set(['node']);const processManager=new ProcessManager(config);const p=windowsExtendedProviders(config,{desktop:windowsDesktop}).find(p=>p.tool==='app.install_file');try{const result=await p.execute({path:${JSON.stringify(fixture)},operationId:${JSON.stringify(nonce)}},{processManager,clientId:'owned-installer-fixture'});fs.writeFileSync(${JSON.stringify(ack)},JSON.stringify(result));}catch(e){fs.writeFileSync(${JSON.stringify(ack)},JSON.stringify({error:{code:e.code,message:e.message,details:e.details}}));}setInterval(()=>{},1000);`);
 const state=path.join(root,'supervisor-state'),launcher=spawn(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url)),'-NodePath',process.execPath,'-WorkerPath',worker,'-StateDir',state],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 let stderr='',pid,childPid;launcher.stderr.on('data',b=>stderr+=b);const done=new Promise(resolve=>launcher.once('close',resolve));
 const alive=id=>{try{process.kill(id,0);return true;}catch{return false;}};
 try{
  for(let i=0;i<450;i++){try{if(JSON.parse(await fs.readFile(ack,'utf8')).error)break;}catch{}try{const r=JSON.parse(await fs.readFile(receipt,'utf8'));assert.equal(r.nonce,nonce);pid=r.pid;childPid=r.childPid;if(await fs.stat(ack).catch(()=>null))break;}catch{}await delay(100);}
  assert(pid&&alive(pid),'owned UI failed to open: '+stderr+' '+await fs.readFile(ack,'utf8').catch(()=>''));const launched=JSON.parse(await fs.readFile(ack,'utf8'));
  launcher.kill('SIGTERM');await done;await delay(500);
  const before=await fs.readFile(tick,'utf8');await delay(300);const after=await fs.readFile(tick,'utf8');
  const result={nonce,control,fixturePid:pid,childPid,launcherPid:launcher.pid,aliveAfterRetirement:alive(pid),childAliveAfterRetirement:alive(childPid),heartbeatAdvanced:after!==before,launched};
  t.diagnostic(JSON.stringify(result));if(process.env.PC_INSTALLER_HANDOFF_EVIDENCE){await fs.mkdir(process.env.PC_INSTALLER_HANDOFF_EVIDENCE,{recursive:true});await fs.writeFile(path.join(process.env.PC_INSTALLER_HANDOFF_EVIDENCE,nonce+'.json'),JSON.stringify(result,null,2));}
  assert.equal(result.aliveAfterRetirement,true,'installer inherited and died with the retiring agent job');assert.equal(result.childAliveAfterRetirement,true);assert.equal(result.heartbeatAdvanced,true);
  const {ProcessManager}=await import('../src/process-manager.mjs'),manager=new ProcessManager(config);const context={clientId:'owned-installer-fixture',processManager:manager};
  const repeated=await launchCompanionInstaller(config,{path:fixture,operationId:nonce},context);assert.equal(repeated.handoff.processId,pid,'retry started another installer');
  const record=path.join(config.stateDir,'installer-handoffs',key,'status.json'),old=await fs.readFile(record,'utf8');await fs.appendFile(fixture,'owned changed bytes');
  await assert.rejects(launchCompanionInstaller(config,{path:fixture,operationId:nonce},context),{code:'INSTALLER_OPERATION_CHANGED'});assert.equal(await fs.readFile(record,'utf8'),old,'rejected retry rewrote historical receipt');
  const marker=control==='normal-exit'?close:control==='custom-stop'?config.killSwitchFile:path.join(config.stateDir,'PRIVATE_REMOTE.json'),value=control==='custom-stop'?'owned synthetic stop':JSON.stringify({version:1,active:true,epoch:1});
  await fs.writeFile(marker,value);for(let i=0;i<60&&(alive(pid)||alive(childPid));i++)await delay(100);assert.equal(alive(pid),false,'control did not terminate owned installation task');assert.equal(alive(childPid),false,'control left installer descendant alive');assert.equal(await fs.readFile(marker,'utf8'),value);
  for(let i=0;i<40;i++){const s=JSON.parse(await fs.readFile(record,'utf8'));if(s.phase===(control==='normal-exit'?'exited':'blocked'))break;await delay(100);}
  assert.equal(JSON.parse(await fs.readFile(record,'utf8')).phase,control==='normal-exit'?'exited':'blocked');
  // Verify production cleanup before the fixture's defensive final cleanup.
  for(let i=0;i<40;i++){const absent=execFileSync(ps,['-NoProfile','-NonInteractive','-Command',`if(Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue){'PRESENT'}else{'ABSENT'}`],{windowsHide:true,encoding:'utf8'}).trim();if(absent==='ABSENT')break;await delay(100);}
  assert.equal(execFileSync(ps,['-NoProfile','-NonInteractive','-Command',`if(Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue){throw 'TASK_REMAINS'};'ABSENT'`],{windowsHide:true,encoding:'utf8'}).trim(),'ABSENT');
  for(let i=0;i<60&&await fs.stat(path.join(path.dirname(record),'installer.exe')).catch(()=>null);i++)await delay(100);
  await assert.rejects(fs.access(path.join(path.dirname(record),'installer.exe')),{code:'ENOENT'});
  const final={...result,installerStopped:true,descendantStopped:true,controlBytesPreserved:true,changedRetryPreservedReceipt:true,duplicateLaunchPrevented:true};if(process.env.PC_INSTALLER_HANDOFF_EVIDENCE)await fs.writeFile(path.join(process.env.PC_INSTALLER_HANDOFF_EVIDENCE,nonce+'-final.json'),JSON.stringify(final,null,2));t.diagnostic(JSON.stringify(final));
 }finally{
  if(process.env.PC_INSTALLER_HANDOFF_EVIDENCE){const dest=path.join(process.env.PC_INSTALLER_HANDOFF_EVIDENCE,nonce);await fs.mkdir(dest,{recursive:true});for(const name of ['launch-ack.json','supervisor-state/supervisor-events.jsonl','.state/installer-handoffs/'+key+'/status.json'])try{await fs.copyFile(path.join(root,name),path.join(dest,path.basename(name)));}catch{}}
  launcher.kill();if(launcher.exitCode===null&&launcher.signalCode===null)await done;
  if(pid&&alive(pid))try{process.kill(pid);}catch{}
  if(childPid&&alive(childPid))try{process.kill(childPid);}catch{}
  // An emergency task stop can terminate its wrapper before finally. Only
  // remove the exact no-trigger disposable task after verifying its runner.
  execFileSync(ps,['-NoProfile','-NonInteractive','-Command',`$t=Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue;if($t){if(-not $t.Actions[0].Arguments.Contains('${root.replaceAll("'","''")}')){throw 'TASK_IDENTITY_CHANGED'};Stop-ScheduledTask -TaskName '${taskName}';Unregister-ScheduledTask -TaskName '${taskName}' -Confirm:$false};if(Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue){throw 'TASK_REMAINS'}`],{windowsHide:true,encoding:'utf8'});
  await delay(300);await fs.rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:100});
 }
});

test('native launch preserves active, malformed and incorrectly typed privacy records',{skip:process.platform!=='win32',timeout:45000},async()=>{
 const config=await tempConfig(),manager=new (await import('../src/process-manager.mjs')).ProcessManager(config),fixture=path.join(config.__root,'PersonalCommands-Setup-123456789abc-x64.exe');await fs.writeFile(fixture,'does not need to be executable: controls refuse before scheduling');
 try{for(const text of [JSON.stringify({version:1,active:true,epoch:1}),'malformed',JSON.stringify({version:1,active:'false',epoch:1})]){
  const file=path.join(config.stateDir,'PRIVATE_REMOTE.json');await fs.writeFile(file,text);await assert.rejects(launchCompanionInstaller(config,{path:fixture,operationId:randomUUID()},{clientId:'owned-privacy-fixture',processManager:manager}),{code:'CONTROL_STATE_HOLD_ACTIVE'});assert.equal(await fs.readFile(file,'utf8'),text);
 }}finally{await fs.rm(config.__root,{recursive:true,force:true});}
});
