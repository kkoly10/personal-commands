import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {randomUUID} from 'node:crypto';
const agent=fileURLToPath(new URL('../',import.meta.url)),repo=path.dirname(agent.replace(/[\\/]$/,'')),windows=process.platform==='win32',ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const quote=s=>"'"+s.replaceAll("'","''")+"'",read=async name=>(await fs.readFile(path.join(agent,name),'utf8')).replaceAll('\r\n','\n');
function run(code){const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',windowsHide:true,timeout:120000});if(r.error||r.status!==0)throw Error(r.stderr||r.stdout||r.error?.message||`PowerShell exited ${r.status} (${r.signal??"no signal"})`);return r.stdout.trim();}
test('packaged installer verifies before switching; StageOnly cannot pair or change a task',async()=>{
 const s=await read('scripts/install-windows-device.ps1');assert(s.indexOf('verify-windows-service.mjs')<s.indexOf('Register-ScheduledTask'));assert(s.indexOf('if($StageOnly)')<s.indexOf('Get-ScheduledTask -TaskName $TaskName'));
 assert.doesNotMatch(s,/\$LASTEXITCODE\s*-ne|\&\s*npm\.cmd/);
 const bundled=s.slice(s.indexOf('if($bundled){\n foreach'),s.indexOf('}else{\n # Retained'));assert.match(bundled,/runtime\\node.exe/);assert.doesNotMatch(bundled,/npm|build-windows-native|Invoke-WebRequest/);assert.match(s,/task-before-install.xml/);assert.match(s,/Get-PcConnectionView.*start-device.mjs/);assert.doesNotMatch(s,/Remove-Item[^\n]*(KILL_SWITCH|PRIVATE_HUMAN|CONNECTION_PAUSED)/);
 assert.match(s,/\$newStartAttempted=\$true;Write-InstallRecord 'start_attempted';Start-ScheduledTask/);
 assert.match(s,/if\(\$newStartAttempted\)\{\s*Write-InstallRecord 'recovery_required'/);
 assert.match(s,/\$view\.processId -ne \$previousView\.processId/);
 assert.match(s,/\(ConvertTo-PcUtcTimestamp \$view\.updatedAt\) -gt \$restartedAt/);
 assert.match(s,/Assert-PcTaskSnapshot \$previousSnapshot\.definition \$previousSnapshot\.enabled \$previousWorker/);
 assert.match(s,/\$principal\.InnerText -cne \$ownerSid/);
 assert.match(s,/Pc-OwnerControlsDigest/);
});
test('single executable is per-user, Unicode and has nonactivating owned staging',async()=>{const s=await fs.readFile(path.join(repo,'cloud/connection/installer/windows/PersonalCommands.nsi'),'utf8');for(const r of [/RequestExecutionLevel user/,/Unicode true/,/connection.pcdevice/,/STAGEONLY/,/ExpectedSourceCommit/,/IfErrors 0 \+3/])assert.match(s,r);assert.doesNotMatch(s,/WriteReg\w+ HKLM|RequestExecutionLevel admin/);});
test('installed enrollment reuses durable one-use pairing instead of a second enrollment implementation',async()=>{const s=await read('scripts/enroll-cloud-device.mjs');assert.match(s,/connectCompanion/);assert.match(s,/PC_DEVICE_STATE/);assert.doesNotMatch(s,/hubRequest|\/enroll|writeFile/);});
test('uninstall is version-bound and preserves other task and shared state',async()=>{const s=await read('scripts/uninstall-windows-device.ps1');assert(s.indexOf('meta.sourceCommit')<s.indexOf('Get-ScheduledTask'));assert.match(s,/different installed version/);assert.match(s,/\.Arguments.Contains\(\$expected\)/);assert.match(s,/expectedControl/);assert.match(s,/Remove-Item -LiteralPath \$item.FullName/);assert.doesNotMatch(s,/Remove-Item[^\n]*(StateDir|InstallRoot)|PRIVATE_HUMAN|KILL_SWITCH|cloud-connection.dpapi/);});
test('controls use selected task and state; supervisor has bundled Node on PATH',async()=>{const c=await read('scripts/device-control.ps1'),l=await read('native/windows/launch-device.ps1');assert.equal((c.match(/-TaskName \$TaskName/g)??[]).length,4);assert.match(c,/Get-PcControlWorkerPath -StateDir \$deviceState -TaskName \$TaskName/);assert.match(c,/param\(\[string\]\$StateDir/);assert.match(l,/\$env:PATH=\(Split-Path \$NodePath/);});
test('Windows parses installer and lifecycle scripts without executing them',{skip:!windows},()=>{for(const name of ['scripts/install-windows-device.ps1','scripts/uninstall-windows-device.ps1','scripts/device-control.ps1','native/windows/launch-device.ps1','native/windows/local-control.ps1'])assert.equal(run(`$tokens=$null;$errors=$null;[void][Management.Automation.Language.Parser]::ParseFile(${quote(path.join(agent,name))},[ref]$tokens,[ref]$errors);if($errors.Count){throw ($errors|Out-String)};'PARSE_OK'`),'PARSE_OK');});
test('actual uninstall preserves a different task and refuses wrong source before task access',{skip:!windows},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-uninstall-owned-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const commit='a'.repeat(40);await fs.writeFile(path.join(root,'COMPANION.json'),JSON.stringify({sourceCommit:commit,windowsService:true}));const script=path.join(agent,'scripts/uninstall-windows-device.ps1');
 assert.match(run(`function Get-ScheduledTask {return @{Actions=@(@{Arguments='-File "C:\\another release\\launch.ps1"'})}};function Disable-ScheduledTask {throw 'MUST_NOT_DISABLE'};function Stop-ScheduledTask {throw 'MUST_NOT_STOP'};function Unregister-ScheduledTask {throw 'MUST_NOT_DELETE'};& ${quote(script)} -InstallRoot ${quote(root)} -ExpectedSourceCommit '${commit}'`),/different installed version/);
 assert.equal(run(`function Get-ScheduledTask {throw 'MUST_NOT_READ_TASK'};try{& ${quote(script)} -InstallRoot ${quote(root)} -ExpectedSourceCommit '${'b'.repeat(40)}';throw 'MUST_REFUSE'}catch{if($_.Exception.Message -notlike '*not this installer version*'){throw};'VERSION_REFUSED'}`),'VERSION_REFUSED');
});
test('actual service bundle stages without developer PATH, preserves fixture controls and refuses target collision',{skip:!windows||!process.env.PC_INSTALLER_TEST_PAYLOAD,timeout:120000},async t=>{
 const owned=await fs.mkdtemp(path.join(os.tmpdir(),'pc-setup-owned-')),payload=process.env.PC_INSTALLER_TEST_PAYLOAD,dest=path.join(owned,'café setup 🧪'),state=path.join(owned,'state'),script=path.join(payload,'scripts/install-windows-device.ps1');t.diagnostic('Owned installer fixture: '+owned);t.after(async()=>{if(process.env.PC_PARITY_EVIDENCE)await fs.cp(owned,path.join(process.env.PC_PARITY_EVIDENCE,'installer-'+randomUUID()),{recursive:true});await fs.rm(owned,{recursive:true,force:true,maxRetries:10,retryDelay:100});});await fs.mkdir(state);
 for(const name of ['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'])await fs.writeFile(path.join(state,name),'owned fixture — preserve');
 const command=`$env:PATH="$env:SystemRoot\\System32;$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0";& ${quote(script)} -InstallRoot ${quote(dest)} -StateDir ${quote(state)} -StageOnly -NoShortcut`;
 assert.match(run(command),/staged and verified/);assert.equal(await fs.readFile(path.join(dest,'src/runtime.mjs'),'utf8'),await fs.readFile(path.join(payload,'src/runtime.mjs'),'utf8'));
 for(const name of ['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'])assert.equal(await fs.readFile(path.join(state,name),'utf8'),'owned fixture — preserve');await assert.rejects(fs.access(path.join(state,'installation.json')));
 assert.match(run(`try{${command};throw 'MUST_REFUSE'}catch{if($_.Exception.Message -notlike '*already exists*'){throw};'COLLISION_REFUSED'}`),/COLLISION_REFUSED/);
});

test('actual isolated task install preserves controls and uninstall respects a foreign Mesh task',{skip:!windows||!process.env.PC_INSTALLER_TEST_PAYLOAD,timeout:120000},async t=>{
 const owned=await fs.mkdtemp(path.join(os.tmpdir(),'pc-task-install-owned-')),payload=process.env.PC_INSTALLER_TEST_PAYLOAD,dest=path.join(owned,'installed release'),state=path.join(owned,'state'),taskName='PC Owned Installer '+randomUUID(),script=path.join(payload,'scripts/install-windows-device.ps1');
 t.diagnostic('Owned task installer fixture: '+owned);await fs.mkdir(state);
 t.after(async()=>{try{run(`$t=Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue;if($t){Disable-ScheduledTask -TaskName '${taskName}'|Out-Null;Stop-ScheduledTask -TaskName '${taskName}';Unregister-ScheduledTask -TaskName '${taskName}' -Confirm:$false};'CLEANED'`);}finally{if(process.env.PC_PARITY_EVIDENCE)await fs.cp(owned,path.join(process.env.PC_PARITY_EVIDENCE,'task-installer-'+randomUUID()),{recursive:true});await fs.rm(owned,{recursive:true,force:true,maxRetries:10,retryDelay:100});}});
 const {windowsHelper}=await import('../src/platform/windows.mjs'),commit=JSON.parse(await fs.readFile(path.join(payload,'COMPANION.json'),'utf8')).sourceCommit;
 const cipher=await windowsHelper('secret',JSON.stringify({url:'https://fixture.invalid',deviceId:randomUUID(),token:'synthetic-owned-token-'.repeat(3)}),['-Action','protect']);await fs.writeFile(path.join(state,'cloud-connection.dpapi'),cipher);
 for(const name of ['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'])await fs.writeFile(path.join(state,name),'owned fixture — preserve');
 assert.match(run(`& ${quote(script)} -InstallRoot ${quote(dest)} -StateDir ${quote(state)} -TaskName '${taskName}' -NoShortcut`),/Connection: disconnected/);
 const selected=JSON.parse(run(`$t=Get-ScheduledTask -TaskName '${taskName}';@{enabled=$t.Settings.Enabled;arguments=$t.Actions[0].Arguments}|ConvertTo-Json -Compress`));assert.equal(selected.enabled,false);assert(selected.arguments.includes(path.join(dest,'runtime/node.exe')));assert(selected.arguments.includes(state));
 assert.equal(JSON.parse(await fs.readFile(path.join(state,'installation.json'),'utf8')).phase,'verified');
 const uninstall=`& ${quote(path.join(dest,'scripts/uninstall-windows-device.ps1'))} -InstallRoot ${quote(dest)} -TaskName '${taskName}' -ExpectedSourceCommit '${commit}'`;
 const foreignMesh=run("if(Get-ScheduledTask -TaskName 'Personal Commands Mesh KVM' -ErrorAction SilentlyContinue){'PRESENT'}else{'ABSENT'}")==='PRESENT';
 if(foreignMesh){
  assert.equal(run(`try{${uninstall};throw 'MUST_REFUSE'}catch{if($_.Exception.Message -notlike 'MESH_KVM_FOREIGN_TASK*'){throw};'FOREIGN_MESH_PRESERVED'}`),'FOREIGN_MESH_PRESERVED');
  assert.equal(run(`if(Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue){'PRESERVED'}else{throw 'TASK_MISSING'}`),'PRESERVED');
 }else{
  assert.match(run(uninstall),/Version task removed/);
  assert.equal(run(`if(Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue){throw 'TASK_REMAINS'};'ABSENT'`),'ABSENT');
 }
 assert.equal(await fs.readFile(path.join(state,'cloud-connection.dpapi'),'utf8'),cipher);for(const name of ['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'])assert.equal(await fs.readFile(path.join(state,name),'utf8'),'owned fixture — preserve');
});

test('uncertain candidate start preserves previous task XML without claiming rollback',{skip:!windows||!process.env.PC_INSTALLER_TEST_PAYLOAD,timeout:120000},async t=>{
 const owned=await fs.mkdtemp(path.join(os.tmpdir(),'pc-task-rollback-owned-')),payload=process.env.PC_INSTALLER_TEST_PAYLOAD,dest=path.join(owned,'failed candidate'),state=path.join(owned,'state'),taskName='PC Owned Rollback '+randomUUID(),script=path.join(payload,'scripts/install-windows-device.ps1');
 t.diagnostic('Owned rollback fixture: '+owned);await fs.mkdir(state);
 t.after(async()=>{try{run(`$t=Get-ScheduledTask -TaskName '${taskName}' -ErrorAction SilentlyContinue;if($t){Disable-ScheduledTask -TaskName '${taskName}'|Out-Null;Stop-ScheduledTask -TaskName '${taskName}';Unregister-ScheduledTask -TaskName '${taskName}' -Confirm:$false};'CLEANED'`);}finally{if(process.env.PC_PARITY_EVIDENCE)await fs.cp(owned,path.join(process.env.PC_PARITY_EVIDENCE,'rollback-'+randomUUID()),{recursive:true});await fs.rm(owned,{recursive:true,force:true,maxRetries:20,retryDelay:100});}});
 const {windowsHelper}=await import('../src/platform/windows.mjs'),cipher=await windowsHelper('secret',JSON.stringify({url:'https://fixture.invalid',deviceId:randomUUID(),token:'synthetic-owned-rollback-token-'.repeat(2)}),['-Action','protect']);await fs.writeFile(path.join(state,'cloud-connection.dpapi'),cipher);
 run(`. ${quote(path.join(payload,'native/windows/device-lifecycle.ps1'))};$xml=New-PcDeviceTaskXml -InstallRoot ${quote(payload)} -NodePath ${quote(path.join(payload,'runtime/node.exe'))} -StateDir ${quote(state)} -TaskName '${taskName}' -StartBoundary ([DateTime]::Now.AddHours(1).ToString('s'));Register-ScheduledTask -TaskName '${taskName}' -Xml $xml -Force|Out-Null`);
 const before=JSON.parse(run(`$t=Get-ScheduledTask -TaskName '${taskName}';@{enabled=$t.Settings.Enabled;arguments=$t.Actions[0].Arguments}|ConvertTo-Json -Compress`));assert.equal(before.enabled,true);
 const result=run(`try{& ${quote(script)} -InstallRoot ${quote(dest)} -StateDir ${quote(state)} -TaskName '${taskName}' -NoShortcut;throw 'MUST_FAIL'}catch{if($_.Exception.Message -notlike '*New worker startup is unconfirmed*'){throw};'EXPECTED_UNCONFIRMED_START'}`);assert.match(result,/EXPECTED_UNCONFIRMED_START/);
 const after=JSON.parse(run(`$t=Get-ScheduledTask -TaskName '${taskName}';@{enabled=$t.Settings.Enabled;arguments=$t.Actions[0].Arguments}|ConvertTo-Json -Compress`));assert.notDeepEqual(after,before);assert.equal(JSON.parse(await fs.readFile(path.join(state,'installation.json'),'utf8')).phase,'recovery_required');assert.match(await fs.readFile(path.join(state,'task-before-install.xml'),'utf8'),/start-device\.mjs/);assert.equal(await fs.readFile(path.join(state,'cloud-connection.dpapi'),'utf8'),cipher);
 for(const name of ['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'])await assert.rejects(fs.access(path.join(state,name)));
});

test('actual uninstall removes only its own local shortcut and preserves a newer target',{skip:!windows},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-shortcut-owned-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const commit='c'.repeat(40),shortcut=path.join(root,'Personal Commands.lnk'),script=path.join(agent,'scripts/uninstall-windows-device.ps1');await fs.writeFile(path.join(root,'COMPANION.json'),JSON.stringify({sourceCommit:commit,windowsService:true}));
 const make=target=>run(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${quote(shortcut)});$s.TargetPath="$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";$s.Arguments='-NoProfile -File "'+${quote(path.join(target,'scripts/device-control.ps1'))}+'"';$s.Save();'CREATED'`);
 const uninstall=()=>run(`& ${quote(script)} -InstallRoot ${quote(root)} -ExpectedSourceCommit '${commit}' -TaskName 'PC Owned Absent ${randomUUID()}' -ShortcutPath ${quote(shortcut)}`);
 make(path.join(root,'newer version'));const before=await fs.readFile(shortcut);uninstall();assert.deepEqual(await fs.readFile(shortcut),before);
 make(root);uninstall();await assert.rejects(fs.access(shortcut));
});

test('actual uninstall preserves a foreign Mesh task and suspension marker while cleaning its own shortcut',{skip:!windows},async t=>{
 const meshName='Personal Commands Mesh KVM';
 const snapshot=()=>run(`$t=Get-ScheduledTask -TaskName '${meshName}' -ErrorAction SilentlyContinue;if(-not $t){'ABSENT'}else{$xml=Export-ScheduledTask -TaskName '${meshName}';$bytes=[Text.Encoding]::Unicode.GetBytes($xml);$hash=[Security.Cryptography.SHA256]::Create();try{$digest=([BitConverter]::ToString($hash.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()};@{state=[string]$t.State;enabled=[bool]$t.Settings.Enabled;xmlSha256=$digest}|ConvertTo-Json -Compress}`);
 const before=snapshot();if(before==='ABSENT'){t.skip('No separately enrolled Mesh task on this Windows host');return}
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-foreign-mesh-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const state=path.join(root,'state'),shortcut=path.join(root,'Personal Commands.lnk'),commit='d'.repeat(40),taskName='PC Owned Absent '+randomUUID(),script=path.join(agent,'scripts/uninstall-windows-device.ps1');
 await fs.mkdir(state);await fs.writeFile(path.join(root,'COMPANION.json'),JSON.stringify({sourceCommit:commit,windowsService:true}));
 await fs.writeFile(path.join(state,'MESH_KVM_SUSPENDED'),'primary-task-disabled');
 run(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${quote(shortcut)});$s.TargetPath="$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";$s.Arguments='-NoProfile -File "'+${quote(path.join(root,'scripts/device-control.ps1'))}+'"';$s.Save();'CREATED'`);
 const output=run(`$env:PC_DEVICE_STATE=${quote(state)};& ${quote(script)} -InstallRoot ${quote(root)} -ExpectedSourceCommit '${commit}' -TaskName ${quote(taskName)} -ShortcutPath ${quote(shortcut)}`);
 assert.match(output,/Version task absent; Mesh screen task foreign preserved/);
 await assert.rejects(fs.access(shortcut));
 assert.equal(await fs.readFile(path.join(state,'MESH_KVM_SUSPENDED'),'utf8'),'primary-task-disabled');
 assert.deepEqual(JSON.parse(snapshot()),JSON.parse(before));
});
