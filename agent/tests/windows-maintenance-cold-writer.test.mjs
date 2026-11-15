import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';
const source=name=>fileURLToPath(new URL('../src/platform/'+name,import.meta.url));
const ps=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
test('cold writer and in-process kernel have no calendar eligibility or caller proof switches',async()=>{
 const writer=await fs.readFile(source('windows-maintenance-cold-writer.ps1'),'utf8'),kernel=await fs.readFile(source('windows-maintenance-cold-kernel.ps1'),'utf8');
 for(const text of [writer,kernel])assert(!/Get-MaintenanceKernelBoot|LastBootUpTime|PriorBoot|Start-Process|Stop-Process|\.Kill\(|Set-ExecutionPolicy/.test(text));
 assert.match(writer,/'-ExecutionPolicy','Bypass'/);
 assert.match(writer,/\[Diagnostics\.Process\]\$RetiredBrokerProcess/);assert.match(kernel,/\$RetiredBrokerProcess\.HasExited/);assert.match(kernel,/Assert-MaintenanceColdKernelRows \$rows/);
 assert.match(writer,/\$broker\.WaitOne\(0\)/);assert.match(writer,/\$effect\.WaitOne\(0\)/);assert.match(writer,/committed\.json/);
 assert(!/\[switch\].*(cold|skip|force|idle)|\[bool\].*(cold|skip|force|idle)/i.test(writer+kernel));
});
test('native cold writer accepts completed-only history and rejects omitted unresolved members',{skip:process.platform!=='win32'},()=>{
 const fixture=fileURLToPath(new URL('./fixtures/windows-cold-member-coverage-fixture.ps1',import.meta.url));
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fixture,'-WriterSource',source('windows-maintenance-cold-writer.ps1')],{encoding:'utf8',windowsHide:true,timeout:15000,env:windowsPowerShellChildEnv(ps)});
 const row=JSON.parse(out.replace(/^\uFEFF/,''));assert.equal(row.zeroMemberCompletedOnlyAccepted,true);assert.equal(row.allUnresolvedCovered,true);assert.equal(row.omissionAndExtraRefusals,4);assert.equal(row.targetContacted,false);
});
test('actual PS5.1 cold actor classifier rejects opaque, surviving, reused-PID and descendant actors',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-kernel-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const fixture=path.join(dir,'kernel.ps1');await fs.writeFile(fixture,String.raw`
param([string]$Kernel,[string]$Readiness,[string]$Lifetime)
$ErrorActionPreference='Stop';Set-StrictMode -Version 2
. $Readiness;. $Lifetime;. $Kernel
$sid='S-1-5-21-1-2-3-1002';$storage='C:\Program Files\PersonalCommandsMaintenance\'+$sid;$state='C:\Users\Owner\runtime'
$self=[ordered]@{pid=100;creationTicks='639289495648607598';executable='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe';executableSha256=('a'*64);scriptSha256=('b'*64);sessionId=1;argumentPattern='^fixed continuation$'}
$retired=@{pid=200;creationTicks='639289495648607590'}
function Row([int]$Id,[int]$Parent,[string]$Name,[string]$Exe,[string]$Line,[string]$Owner=$sid){[ordered]@{pid=$Id;parentPid=$Parent;name=$Name;executable=$Exe;arguments=$Line;ownerSid=$Owner;creationTicks='639289495648607598'}}
$own=Row 100 4 'powershell.exe' $self.executable 'fixed continuation'
$normal=Row 400 4 'chrome.exe' 'C:\Chrome\chrome.exe' 'personal browser'
$ok=Assert-MaintenanceColdKernelRows @($own,$normal) $sid $storage $state $self $retired
if($ok.maintenanceActorCount -ne 0 -or ($ok|ConvertTo-Json -Depth 10 -Compress).Contains('personal browser')){throw 'PRIVATE_ARGS_EXPORTED'}
$script:cases=0
function Refuse($Rows,[string]$Code=''){try{$null=Assert-MaintenanceColdKernelRows $Rows $sid $storage $state $self $retired;throw 'UNEXPECTED_KERNEL_ACCEPT'}catch{if($_.Exception.Message -cnotmatch '^MAINTENANCE_COLD_'){throw};if($Code -and $_.Exception.Message -cne $Code){throw};$script:cases++}}
Refuse @($own,(Row 300 4 'ProcessHost.exe' 'C:\Other\ProcessHost.exe' '--request-file job')) 'MAINTENANCE_COLD_ACTOR_PRESENT'
Refuse @($own,(Row 300 4 'powershell.exe' 'C:\Windows\powershell.exe' ('-File "'+$storage+'\src\platform\windows-admin-exec.ps1"'))) 'MAINTENANCE_COLD_ACTOR_PRESENT'
Refuse @($own,(Row 300 4 'powershell.exe' '' '' $sid)) 'MAINTENANCE_COLD_ACTOR_OPAQUE'
Refuse @($own,(Row 300 4 'ProcessHost.exe' '' '' '')) 'MAINTENANCE_COLD_ACTOR_OPAQUE'
Refuse @($own,(Row 301 200 'conhost.exe' 'C:\Windows\conhost.exe' 'console')) 'MAINTENANCE_COLD_ACTOR_PRESENT'
Refuse @($own,(Row 200 4 'unrelated.exe' 'C:\Other\unrelated.exe' 'reused PID')) 'MAINTENANCE_COLD_ACTOR_PRESENT'
Refuse @($own,(Row 300 4 'renamed.exe' 'C:\Other\renamed.exe' ($state+'\maintenance\job'))) 'MAINTENANCE_COLD_ACTOR_PRESENT'
Refuse @($own,$own) 'MAINTENANCE_COLD_KERNEL_UNAVAILABLE'
Refuse @($normal) 'MAINTENANCE_COLD_CONTINUATION_CHANGED'
$changed=Row 100 4 'powershell.exe' $self.executable 'different argv';Refuse @($changed) 'MAINTENANCE_COLD_CONTINUATION_CHANGED'
# All opaque relevant rows fail; ordinary other-owner unrelated executors do
# not create fictional owner work. No boot/date ordering participates.
$other=Row 300 4 'powershell.exe' '' '' 'S-1-5-21-OTHER';$null=Assert-MaintenanceColdKernelRows @($own,$other) $sid $storage $state $self $retired
$broker=Row 200 4 'powershell.exe' $self.executable 'fixed enrolled broker';$retired.argumentPattern='^fixed enrolled broker$'
$console=Row 201 200 'conhost.exe' 'C:\Windows\System32\conhost.exe' 'fixed OS console'
$pre=Assert-MaintenanceColdKernelRows @($own,$broker,$console) $sid $storage $state $self $retired 'prestop'
if($pre.kind -cne 'maintenance-cold-prestop-v1' -or $pre.retiredBroker.retainedHandleExited){throw 'PRESTOP_AS_FINAL_PROOF'}
$payloadArgs=@('-NoLogo','-File','C:\old\payload.ps1','private token never exported')
$bindings=@{roots=@('C:\protected-staging\payload');payloads=@(@{executable='C:\Windows\System32\dism.exe';argumentsSha256=$null;sharedInterpreter=$false},@{executable=$self.executable;argumentsSha256=(Get-MaintenanceColdValueHash $payloadArgs);sharedInterpreter=$true},@{executable='C:\vendor\SetupInstall.exe';argumentsSha256=$null;sharedInterpreter=$false})}
foreach($leaf in @((Row 500 4 'dism.exe' 'C:\Windows\System32\dism.exe' 'orphaned dism'),(Row 501 4 'powershell.exe' $self.executable ('"'+$self.executable+'" -NoLogo -File C:\old\payload.ps1 "private token never exported"')),(Row 502 4 'SetupInstall.exe' '' ''),(Row 503 4 'node.exe' 'C:\Node\node.exe' 'C:\protected-staging\payload\child.mjs'))){
 try{$null=Assert-MaintenanceColdKernelRows @($own,$leaf) $sid $storage $state $self $retired 'stopped' $bindings;throw 'ORPHAN_PAYLOAD_ACCEPTED'}catch{if($_.Exception.Message -cnotin @('MAINTENANCE_COLD_ACTOR_PRESENT','MAINTENANCE_COLD_ACTOR_OPAQUE')){throw};$script:cases++}
}
$primary=Row 600 4 'powershell.exe' $self.executable ('"'+$self.executable+'" -File C:\old-agent\launch-device.ps1')
$null=Assert-MaintenanceColdKernelRows @($own,$primary) $sid $storage $state $self $retired 'stopped' $bindings
@{negativeCases=$script:cases;prestopIsNotFinalProof=$true;allowedUnrelatedWorkPreserved=$true;noRawArgumentsReturned=$true;nativeHighBoundaryQualified=$false}|ConvertTo-Json -Compress
`);
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-Kernel',source('windows-maintenance-cold-kernel.ps1'),'-Readiness',source('windows-maintenance-readiness.ps1'),'-Lifetime',source('windows-maintenance-lifetime.ps1')],{encoding:'utf8',windowsHide:true,timeout:15000,env:windowsPowerShellChildEnv(ps)});const r=JSON.parse(out.replace(/^\uFEFF/,''));assert.equal(r.negativeCases,14);assert.equal(r.nativeHighBoundaryQualified,false);assert.equal(r.noRawArgumentsReturned,true);
});
test('production CIM row conversion preserves exact slash-bearing argv before matching escaped interpreter payloads',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-raw-argv-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const fixture=path.join(dir,'argv.ps1');await fs.writeFile(fixture,String.raw`
param([string]$Kernel,[string]$Readiness,[string]$Lifetime)
$ErrorActionPreference='Stop';Set-StrictMode -Version 2
. $Readiness;. $Lifetime;. $Kernel
$sid='S-1-5-21-1-2-3-1002';$storage='C:\Program Files\PersonalCommandsMaintenance\'+$sid;$state='C:\Users\Owner\runtime'
$exe='C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
$self=[ordered]@{pid=100;creationTicks='639289495648607598';executable=$exe;executableSha256=('a'*64);scriptSha256=('b'*64);sessionId=1;argumentPattern='^fixed continuation$'}
$retired=@{pid=200;creationTicks='639289495648607590'}
function Invoke-CimMethod($InputObject,[string]$MethodName,$ErrorAction){if($MethodName -cne 'GetOwnerSid'){throw 'UNEXPECTED_METHOD'};[pscustomobject]@{ReturnValue=0;Sid=$sid}}
function NativeRow([int]$Id,[string]$Name,[string]$Image,[string]$Line){[pscustomobject]@{ProcessId=$Id;ParentProcessId=4;Name=$Name;ExecutablePath=$Image;CommandLine=$Line;CreationDate=[DateTime]::UtcNow}}
$own=NativeRow 100 'powershell.exe' $exe 'fixed continuation'
$cases=0
foreach($value in @('Start-Sleep 999; Write-Output "https://example.invalid/"','Start-Sleep 999; Write-Output "/quiet"','Start-Sleep 999; Write-Output "x/y"')){
 $argsValue=@('-NoLogo','-Command',$value)
 $raw='"'+$exe+'" "-NoLogo" "-Command" "'+$value.Replace('"','\"')+'"'
 if((Get-MaintenanceColdValueHash (Get-MaintenanceColdCommandArguments $raw)) -cne (Get-MaintenanceColdValueHash $argsValue)){throw 'FIXTURE_ARGV_INVALID'}
 $bindings=@{roots=@();payloads=@(@{executable=$exe;argumentsSha256=(Get-MaintenanceColdValueHash $argsValue);sharedInterpreter=$true})}
 $rows=ConvertTo-MaintenanceColdKernelRows @($own,(NativeRow 500 'powershell.exe' $exe $raw)) $bindings 100 $self.creationTicks 200
 if($rows[1].arguments -cne $raw){throw 'RAW_ARGUMENTS_CHANGED'}
 try{$null=Assert-MaintenanceColdKernelRows $rows $sid $storage $state $self $retired 'stopped' $bindings;throw 'ESCAPED_PAYLOAD_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_ACTOR_PRESENT'){throw};$cases++}
}
# Path-reference matching may normalize a separate view, never the argv bytes.
$raw='C:/protected-staging/payload/child.mjs --url=https://example.invalid/'
$bindings=@{roots=@('C:\protected-staging\payload');payloads=@()}
$rows=ConvertTo-MaintenanceColdKernelRows @($own,(NativeRow 501 'node.exe' 'C:\Node\node.exe' $raw)) $bindings 100 $self.creationTicks 200
if($rows[1].arguments -cne $raw){throw 'RAW_REFERENCE_ARGUMENTS_CHANGED'}
try{$null=Assert-MaintenanceColdKernelRows $rows $sid $storage $state $self $retired 'stopped' $bindings;throw 'FORWARD_PATH_ACTOR_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_ACTOR_PRESENT'){throw};$cases++}
@{rejectedActors=$cases;productionRowConversionUsed=$true;rawArgumentsPreserved=$true;targetContacted=$false}|ConvertTo-Json -Compress
`);
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-Kernel',source('windows-maintenance-cold-kernel.ps1'),'-Readiness',source('windows-maintenance-readiness.ps1'),'-Lifetime',source('windows-maintenance-lifetime.ps1')],{encoding:'utf8',windowsHide:true,timeout:15000,env:windowsPowerShellChildEnv(ps)});
 const result=JSON.parse(out.replace(/^\uFEFF/,''));assert.equal(result.rejectedActors,4);assert.equal(result.productionRowConversionUsed,true);assert.equal(result.rawArgumentsPreserved,true);assert.equal(result.targetContacted,false);
});
test('historical actor bindings require reviewed host/helper sources and cover typed driver leaves after launch-file deletion',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-bindings-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const fixture=path.join(dir,'bindings.ps1');await fs.writeFile(fixture,String.raw`
param([string]$Kernel,[string]$Readiness,[string]$Lifetime)
$ErrorActionPreference='Stop';Set-StrictMode -Version 2
. $Readiness;. $Lifetime;. $Kernel
$sid='S-1-5-21-1-2-3-1002';$storage='C:\protected';$state='C:\Owner\runtime';$continuation='C:\protected\transaction\continue.ps1';$planHash='1'*64;$id='a'*64
$system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System);$exe=Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe'
$member=[pscustomobject]@{id=$id;mode='claimed_terminal';protectedFiles=@([pscustomobject]@{path='request.json';sha256=('2'*64)})}
$plan=[pscustomobject]@{coldLifetime=[pscustomobject]@{members=@($member)}}
$request=[pscustomobject]@{version=1;plan='admin_operation';processHostSha256='ae5112ea767094ab89ce95374db90d11179f58a160c8f859747cb8c4f5a4185d';helperSha256='0fbcb4d6490d08ef284b92cc53e43ab20c73b9b05897d2bf57137e950ee7740d';adminOperationsSha256='5fb96636a5f8c683a5741d265b10fdfdbdb802653a311b3f4803803eb483a14a';adminOperationJson='{"kind":"driver_package_remove"}';portableLibrarySha256='c20eb8ecf09a7955a200c151e9095a41352382a42d49bf14d87453b936196f97';upgradeLibrarySha256='b991c86849ef7140617c26009a29960e7bff38d6b16f4bd268ebde0004e7025c';driverLibrarySha256='1bddea12f0b32e2c0b313e48361993285a17dccfed62c2302cf098b93e83efc6';driverUpdateSha256='68217ca6556924dc65b82aa8dbe72093ecf9a63446e459f64c1f6089e4b9620d'}
$launches=@{}
function Read-MaintenanceColdProtected([string]$Path,[int]$Maximum){
 if($Path -ceq 'C:\protected\transaction\plan.json'){return @{sha256=$planHash;value=$plan}}
 if($Path -ceq ('C:\protected\runs\'+$id+'\request.json')){return @{sha256=('2'*64);value=$request}}
 if($launches.ContainsKey($Path)){return $launches[$Path]}
 throw 'UNEXPECTED_STORAGE_ACCESS'
}
function Bindings {Get-MaintenanceColdActorBindings $state $storage $continuation $planHash}
$self=[ordered]@{pid=100;creationTicks='639289495648607598';executable=$exe;executableSha256=('a'*64);scriptSha256=('b'*64);sessionId=1;argumentPattern='^fixed continuation$'};$retired=@{pid=200;creationTicks='639289495648607590'}
$own=[ordered]@{pid=100;parentPid=4;name='powershell.exe';executable=$exe;arguments='fixed continuation';ownerSid=$sid;creationTicks=$self.creationTicks}
$leaf=[ordered]@{pid=500;parentPid=4;name='pnputil.exe';executable=(Join-Path $system 'pnputil.exe');arguments='pnputil.exe /export-driver';ownerSid=$sid;creationTicks=$self.creationTicks}
$rejectedLeaves=0
foreach($kind in @('network_adapter','service_control','driver_package_remove')){
 $request.adminOperationJson='{"kind":"'+$kind+'"}';$bindings=Bindings
 if(@($bindings.payloads|Where-Object {$_.executable -ieq $leaf.executable -and $_.sharedInterpreter -eq $false}).Count -ne 1){throw 'TYPED_NATIVE_LEAF_NOT_BOUND'}
 try{$null=Assert-MaintenanceColdKernelRows @($own,$leaf) $sid $storage $state $self $retired 'stopped' $bindings;throw 'DELETED_LAUNCH_LEAF_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_ACTOR_PRESENT'){throw};$rejectedLeaves++}
}
foreach($name in @('export-driver','remove-driver')){
 $path=$name+'.request.json';$member.protectedFiles+=,[pscustomobject]@{path=$path;sha256=('3'*64)}
 $launches.Add(('C:\protected\runs\'+$id+'\'+$path),@{sha256=('3'*64);value=[pscustomobject]@{executable=$leaf.executable;args=@(('/'+$name),'oem1.inf','--expression=a|b','C:\safe\driver.mjs')}})
}
$bindings=Bindings
if(@($bindings.payloads|Where-Object {$_.executable -ieq $leaf.executable}).Count -ne 3){throw 'EXPORT_REMOVE_LAUNCH_ROWS_IGNORED'}
if(@($bindings.roots|Where-Object {$_ -ceq 'C:\safe\driver.mjs'}).Count -ne 1){throw 'LAUNCH_SCRIPT_ROOT_NOT_BOUND'}
$refusals=0
function Refuse([scriptblock]$Change,[string]$Code){
 $saved=ConvertTo-Json -InputObject $request -Depth 10 -Compress
 try{& $Change;try{$null=Bindings;throw 'UNREVIEWED_SOURCE_ACCEPTED'}catch{if($_.Exception.Message -cne $Code){throw};$script:refusals++}}finally{$script:request=ConvertFrom-Json -InputObject $saved}
}
Refuse {$request.processHostSha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HOST_UNSUPPORTED'
Refuse {$request.helperSha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
Refuse {$request.adminOperationsSha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
Refuse {$request.adminOperationJson='{"kind":"arbitrary_native"}'} 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'
Refuse {$request.plan='portable_os_reset';$request.portableLibrarySha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
Refuse {$request.plan='upgrade_diagnostics';$request.upgradeLibrarySha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
Refuse {$request.plan='signed_driver_install';$request.driverLibrarySha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
Refuse {$request.plan='signed_driver_install';$request.driverUpdateSha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
Refuse {$request.plan='arbitrary_native'} 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'
$request=[pscustomobject]@{version=2;processHostSha256='ffcb8f2a138300c17acf976e8b24cdebabd8d6b839e098487d835799b9683bef';helperSha256='41b25b0981f1762bacdadf5d535b2ab920bea3693226bd081e410a051df0376c';adminArgsCanonical=('{"executable":"'+$exe.Replace('\','\\')+'","arguments":["-NoLogo","-Command","Start-Sleep 999"]}')}
$null=Bindings
$request.adminArgsCanonical=([ordered]@{executable=$exe;arguments=@('--expression=a|b','C:\safe\worker.ps1')}|ConvertTo-Json -Compress)
$bindings=Bindings
if(@($bindings.roots|Where-Object {$_ -ceq 'C:\safe\worker.ps1'}).Count -ne 1){throw 'SCRIPT_ROOT_NOT_BOUND'}
$request.adminArgsCanonical=([ordered]@{executable=$exe;arguments=@('C:\safe\bad|name.ps1')}|ConvertTo-Json -Compress)
try{$null=Bindings;throw 'INVALID_SCRIPT_PATH_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'){throw}}
$request.adminArgsCanonical=([ordered]@{executable=$exe;arguments=@('-NoLogo','-Command','Start-Sleep 999')}|ConvertTo-Json -Compress)
Refuse {$request.helperSha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
Refuse {$request.processHostSha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HOST_UNSUPPORTED'
# The pre-assignment legacy host is recognized only for its exact old helper,
# portable library and three fixed plans. There is no generic v1/v2 grant.
$member.protectedFiles=@([pscustomobject]@{path='request.json';sha256=('2'*64)});$launches.Clear()
$request=[pscustomobject]@{version=1;processHostSha256='e7b9a642fefe654f606574c375cbee02537b42610230f5274e8e0a291ac29d00';helperSha256='85fe5b4467e3abe5e5a391ceb8fb87542cb0aa9cbf581609bab92741c61b4a59';portableLibrarySha256='c20eb8ecf09a7955a200c151e9095a41352382a42d49bf14d87453b936196f97';plan='system_verify'}
$legacyRejected=0
foreach($fixedPlan in @('system_verify','image_scan','image_check')){
 $request.plan=$fixedPlan;$bindings=Bindings;$image=if($fixedPlan -ceq 'system_verify'){'sfc.exe'}else{'dism.exe'}
 $fixedLeaf=[ordered]@{pid=501;parentPid=4;name=$image;executable=(Join-Path $system $image);arguments=($image+' /fixed-command');ownerSid=$sid;creationTicks=$self.creationTicks}
 try{$null=Assert-MaintenanceColdKernelRows @($own,$fixedLeaf) $sid $storage $state $self $retired 'stopped' $bindings;throw 'LEGACY_SUSPENDED_ROOT_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_ACTOR_PRESENT'){throw};$legacyRejected++}
 $fixedLeaf.executable='';$fixedLeaf.arguments=''
 try{$null=Assert-MaintenanceColdKernelRows @($own,$fixedLeaf) $sid $storage $state $self $retired 'stopped' $bindings;throw 'LEGACY_OPAQUE_ROOT_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_ACTOR_OPAQUE'){throw};$legacyRejected++}
}
Refuse {$request.helperSha256='0fbcb4d6490d08ef284b92cc53e43ab20c73b9b05897d2bf57137e950ee7740d'} 'MAINTENANCE_COLD_HISTORICAL_HOST_UNSUPPORTED'
Refuse {$request.portableLibrarySha256='7'*64} 'MAINTENANCE_COLD_HISTORICAL_HOST_UNSUPPORTED'
foreach($otherPlan in @('image_repair','system_repair','probe','admin_operation','signed_driver_install')){Refuse {$request.plan=$otherPlan} 'MAINTENANCE_COLD_HISTORICAL_HOST_UNSUPPORTED'}
Refuse {$request.version=2} 'MAINTENANCE_COLD_HISTORICAL_HOST_UNSUPPORTED'
Refuse {$request.processHostSha256='ae5112ea767094ab89ce95374db90d11179f58a160c8f859747cb8c4f5a4185d'} 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'
@{rejectedTypedLeaves=$rejectedLeaves;sourceRefusals=$refusals;legacyFixedOrOpaqueLeavesRejected=$legacyRejected;exportAndRemoveLaunchFilesBound=$true;historicalHostSourcesExplicit=$true;targetContacted=$false;authorityBackendInjected=$true}|ConvertTo-Json -Compress
`);
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-Kernel',source('windows-maintenance-cold-kernel.ps1'),'-Readiness',source('windows-maintenance-readiness.ps1'),'-Lifetime',source('windows-maintenance-lifetime.ps1')],{encoding:'utf8',windowsHide:true,timeout:15000,env:windowsPowerShellChildEnv(ps)});
 const result=JSON.parse(out.replace(/^\uFEFF/,''));assert.equal(result.rejectedTypedLeaves,3);assert.equal(result.sourceRefusals,20);assert.equal(result.legacyFixedOrOpaqueLeavesRejected,6);assert.equal(result.exportAndRemoveLaunchFilesBound,true);assert.equal(result.targetContacted,false);assert.equal(result.authorityBackendInjected,true);
});
test('actual PS5.1 signed initiator grammar rejects changed command, arguments, input set or cwd',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-grammar-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const fixture=path.join(dir,'grammar.ps1');await fs.writeFile(fixture,String.raw`
param([string]$Writer,[string]$Readiness,[string]$Lifetime)
$ErrorActionPreference='Stop';Set-StrictMode -Version 2
. $Readiness;. $Lifetime;. $Writer
$plan=[pscustomobject]@{initiator=[pscustomobject]@{operationId='fixed_native_arm'};systemPowerShell=[pscustomobject]@{path='C:\Windows\powershell.exe';sha256=('a'*64)};userStagingRoot='C:\Users\Owner\stage';package=[pscustomobject]@{sha256=('b'*64)};operatorScripts=[pscustomobject]@{arm=[pscustomobject]@{sha256=('c'*64)}};preservationSnapshotSha256=('d'*64)}
$p='e'*64;$g='f'*64
$arguments=[pscustomobject]@{operationId='fixed_native_arm';executable=$plan.systemPowerShell.path;expectedExecutableSha256=('a'*64);cwd=$plan.userStagingRoot;arguments=@('-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',($plan.userStagingRoot+'\arm-native-upgrade.ps1'),'-PlanSha256',$p,'-GoSha256',$g);inputFiles=@([pscustomobject]@{path=($plan.userStagingRoot+'\native-source-package.zip');sha256=('b'*64)},[pscustomobject]@{path=($plan.userStagingRoot+'\arm-native-upgrade.ps1');sha256=('c'*64)},[pscustomobject]@{path=($plan.userStagingRoot+'\plan.json');sha256=$p},[pscustomobject]@{path=($plan.userStagingRoot+'\native-go.json');sha256=$g},[pscustomobject]@{path=($plan.userStagingRoot+'\preservation.json');sha256=('d'*64)})}
Assert-MaintenanceColdInitiatorGrammar $arguments $plan $p $g
$script:count=0
function Refuse($Changed){try{Assert-MaintenanceColdInitiatorGrammar $Changed $plan $p $g;throw 'UNEXPECTED_GRAMMAR_ACCEPT'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_INITIATOR_INVALID'){throw};$script:count++}}
function Clone{ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $arguments -Depth 20 -Compress)}
$x=Clone;$x.executable='C:\Other\powershell.exe';Refuse $x
$x=Clone;$x.expectedExecutableSha256='0'*64;Refuse $x
$x=Clone;$x.cwd='C:\Other';Refuse $x
$x=Clone;$x.arguments+=@('-ExecutionPolicy','Bypass');Refuse $x
$x=Clone;$x.arguments=@($x.arguments|Where-Object {$_ -cnotin @('-ExecutionPolicy','Bypass')});Refuse $x
$x=Clone;$x.inputFiles=@($x.inputFiles|Select-Object -Skip 1);Refuse $x
$x=Clone;$x.inputFiles[1]=$x.inputFiles[0];Refuse $x
$x=Clone;$x.operationId='different_operation';Refuse $x
$x=Clone;$x.inputFiles[0].sha256='0'*64;Refuse $x
@{negativeCases=$script:count;originalValid=$true;targetContacted=$false}|ConvertTo-Json -Compress
`);const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-Writer',source('windows-maintenance-cold-writer.ps1'),'-Readiness',source('windows-maintenance-readiness.ps1'),'-Lifetime',source('windows-maintenance-lifetime.ps1')],{encoding:'utf8',windowsHide:true,timeout:15000,env:windowsPowerShellChildEnv(ps)});assert.equal(JSON.parse(out.replace(/^\uFEFF/,'')).negativeCases,9);
});
for(const scenario of ['success','orphan-preserved','kernel-refusal','raw-kernel-error','post-kernel-refusal','lost-ref-ack','mutate-original-after-ref','owner-control'])test('cold writer real-file publication '+scenario+' (explicit injected OS/authority backend)',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-writer-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./fixtures/windows-maintenance-cold-writer-fixture.ps1',import.meta.url)),'-WriterSource',source('windows-maintenance-cold-writer.ps1'),'-LifetimeSource',source('windows-maintenance-lifetime.ps1'),'-ReadinessSource',source('windows-maintenance-readiness.ps1'),'-FixtureRoot',dir,'-Scenario',scenario],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:65536,env:windowsPowerShellChildEnv(ps)});
 const r=JSON.parse(out.replace(/^\uFEFF/,''));assert.equal(r.committed,['success','orphan-preserved'].includes(scenario));assert.equal(r.originalResultRetained,true);assert.equal(r.originalRequestRetained,true);assert.equal(r.nativeHighBoundaryQualified,false);assert.equal(r.realFilesystemAndExclusiveWrites,true);assert.equal(r.targetContacted,false);
});

for(const scenario of ['recover-first-ref','recover-body-ack','recover-seal-ack','recover-partial-body','canonical-conflict','claim-after-fence'])test('G2 real-file recovery '+scenario+' (injected OS/authority only)',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-recovery-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./fixtures/windows-maintenance-cold-writer-fixture.ps1',import.meta.url)),'-WriterSource',source('windows-maintenance-cold-writer.ps1'),'-LifetimeSource',source('windows-maintenance-lifetime.ps1'),'-ReadinessSource',source('windows-maintenance-readiness.ps1'),'-FixtureRoot',dir,'-Scenario',scenario],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:65536,env:windowsPowerShellChildEnv(ps)});
 const r=JSON.parse(out.replace(/^\uFEFF/,''));assert.equal(r.committed,scenario!=='claim-after-fence');assert.equal(r.originalResultRetained,true);assert.equal(r.originalRequestRetained,true);assert.equal(r.nativeHighBoundaryQualified,false);assert.equal(r.targetContacted,false);
});
test('G2 native generation observation refuses its exact live process and never labels absent-generation evidence retained exit',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-generation-owned-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const fixture=path.join(dir,'generation.ps1');
 await fs.writeFile(fixture,String.raw`
param([string]$Kernel,[string]$Readiness,[string]$Lifetime)
$ErrorActionPreference='Stop';Set-StrictMode -Version 2
. $Readiness;. $Lifetime;. $Kernel
$self=[Diagnostics.Process]::GetCurrentProcess();$ticks=$self.StartTime.ToUniversalTime().Ticks.ToString()
try{Assert-MaintenanceColdGenerationAbsent $PID $ticks;throw 'LIVE_GENERATION_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_BROKER_NOT_RETIRED'){throw}}
Assert-MaintenanceColdGenerationAbsent $PID (([long]$ticks+1).ToString())
Assert-MaintenanceColdGenerationAbsent 1073741824 $ticks
$sid='S-1-5-21-1-2-3-1002';$exe=$self.MainModule.FileName
$identity=[ordered]@{pid=100;creationTicks=$ticks;executable=$exe;executableSha256=('a'*64);scriptSha256=('b'*64);sessionId=1;argumentPattern='^fixed$'}
$row=[ordered]@{pid=100;parentPid=4;name='powershell.exe';executable=$exe;arguments='fixed';ownerSid=$sid;creationTicks=$ticks}
$proof=Assert-MaintenanceColdKernelRows @($row) $sid 'C:\protected' 'C:\state' $identity ([ordered]@{pid=200;creationTicks=$ticks;observationBasis='exact_generation_absent'})
if($proof.retiredBroker.retainedHandleExited -or $proof.retiredBroker.observationBasis -cne 'exact_generation_absent'){throw 'FALSE_HANDLE_CLAIM'}
@{liveRefused=$true;differentAndMissingNativeGenerationObserved=$true;retainedHandleClaimed=$false;targetContacted=$false}|ConvertTo-Json -Compress
`);
 const r=JSON.parse(execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-Kernel',source('windows-maintenance-cold-kernel.ps1'),'-Readiness',source('windows-maintenance-readiness.ps1'),'-Lifetime',source('windows-maintenance-lifetime.ps1')],{encoding:'utf8',windowsHide:true,timeout:15000,env:windowsPowerShellChildEnv(ps)}).replace(/^\uFEFF/,''));assert.equal(r.liveRefused,true);assert.equal(r.retainedHandleClaimed,false);assert.equal(r.targetContacted,false);
});
