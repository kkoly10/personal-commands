import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const agent=fileURLToPath(new URL('../',import.meta.url));
const native={skip:process.platform!=='win32'};
const quote=s=>"'"+s.replaceAll("'","''")+"'";
async function run(t,body){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-admin-readonly-native-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:50}));
 const p=path.join(root,'fixture.ps1');
 const prefix="$ErrorActionPreference='Stop';Set-StrictMode -Version Latest;\n"+
  `. ${quote(path.join(agent,'src/platform/windows-maintenance-readiness.ps1'))}\n. ${quote(path.join(agent,'src/platform/windows-admin-operations.ps1'))}\n`+
  "function Must-Fail([scriptblock]$Action,[string]$Code){try{& $Action}catch{if($_.Exception.Message -like ('*'+$Code+'*')){return};throw};throw ('EXPECTED_REFUSAL_MISSING: '+$Code)}\n";
 await fs.writeFile(p,prefix+body+'\nWrite-Output "NATIVE_ASSERTIONS_PASSED"\n');
 const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-File',p],{encoding:'utf8',windowsHide:true,timeout:60000});
 assert.equal(r.status,0,r.error?.message||r.stderr||r.stdout);assert.match(r.stdout,/NATIVE_ASSERTIONS_PASSED/);return r.stdout;
}
test('native PowerShell parses every changed privileged worker and enrollment script',native,async t=>{
 await run(t,`$files=@(${['src/platform/windows-admin-operations.ps1','src/platform/windows-maintenance.ps1','src/platform/windows-maintenance-broker.ps1','src/platform/windows-maintenance-readiness.ps1','scripts/install-windows-maintenance.ps1','scripts/update-windows-maintenance.ps1'].map(f=>quote(path.join(agent,f))).join(',')})
foreach($p in $files){$tokens=$null;$errors=$null;$null=[Management.Automation.Language.Parser]::ParseFile($p,[ref]$tokens,[ref]$errors);if(@($errors).Count -gt 0){throw ($p+': '+(($errors|ForEach-Object {$_.Message}) -join '; '))}}
`);
});
test('native operation fingerprint accepts exact Unicode and refuses wrong host and altered payload',native,async t=>{
 await run(t,`$o=[ordered]@{kind='network_adapter';action='enable';instanceId='PCI\\VEN_8086&DEV_24FB\\OWNED';expectedName='Owned '+[char]0x00e9+' WiFi';expectedDriverVersion='19.51.38.2'}
$j=$o|ConvertTo-Json -Compress
$r=[pscustomobject]@{plan='admin_operation';expectedHostname=[Environment]::MachineName;adminOperationJson=$j;fingerprint=(Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(('admin_operation'+"\n"+[Environment]::MachineName+"\n"+$j))))}
$checked=Assert-AdminOperation $r;if($checked.expectedName -cne $o.expectedName){throw 'UNICODE_IDENTITY_CHANGED'}
$r.expectedHostname='NOT-THIS-HOST';Must-Fail {Assert-AdminOperation $r} 'MAINTENANCE_ADMIN_TARGET_INVALID';$r.expectedHostname=[Environment]::MachineName
$r.adminOperationJson=$j.Replace('enable','disable');Must-Fail {Assert-AdminOperation $r} 'MAINTENANCE_ADMIN_ARGUMENTS_INVALID'
` .replaceAll('"\n"','"`n"'));
});
const networkFixture=String.raw`$o=[pscustomobject]@{kind='network_adapter';action='enable';instanceId='PCI\OWNED';expectedName='Owned Intel';expectedDriverVersion='1.2.3.4'}
$s=@{instanceId='PCI\OWNED';name='Owned Intel';class='Net';driverVersion='1.2.3.4';signed=$true;problemCode=22;adapterCount=0;adapterStatus='unavailable';interfaceIndex=-1}
$n=@{adapters=@([pscustomobject]@{index=2;guid='current';name='current'});addresses=@([pscustomobject]@{index=2;address='192.0.2.2'});routes=@([pscustomobject]@{index=2;prefix='0.0.0.0/0'})}
`;
test('native network enable is additive and disable refuses active/default/sole links',native,async t=>{
 await run(t,networkFixture+String.raw`Assert-AdminNetworkTransition $o $s $n
$o.action='disable';$s.problemCode=0;$s.adapterCount=1;$s.adapterStatus='Up';$s.interfaceIndex=2
Must-Fail {Assert-AdminNetworkTransition $o $s $n} 'MAINTENANCE_ADMIN_ACTIVE_NETWORK_PROTECTED'
$s.adapterStatus='Disconnected';Must-Fail {Assert-AdminNetworkTransition $o $s $n} 'MAINTENANCE_ADMIN_ACTIVE_NETWORK_PROTECTED'
$s.interfaceIndex=9;Assert-AdminNetworkTransition $o $s $n
$n.adapters=@();Must-Fail {Assert-AdminNetworkTransition $o $s $n} 'MAINTENANCE_ADMIN_LAST_LINK_PROTECTED'
`);
});
test('native guard refuses ambiguous adapter identity and non-disabled PnP problems',native,async t=>{
 await run(t,networkFixture+String.raw`$s.driverVersion='5.6.7.8';Must-Fail {Assert-AdminNetworkTransition $o $s $n} 'MAINTENANCE_ADMIN_TARGET_CHANGED'
$s.driverVersion='1.2.3.4';$s.problemCode=10;Must-Fail {Assert-AdminNetworkTransition $o $s $n} 'MAINTENANCE_ADMIN_DEVICE_PROBLEM'
`);
});
test('native original-link comparison detects lost links and changed source address',native,async t=>{
 await run(t,networkFixture+String.raw`if(-not(Test-AdminConnectivityPreserved $n $n)){throw 'UNCHANGED_NETWORK_REFUSED'}
$a=@{adapters=@();addresses=$n.addresses;routes=$n.routes};if(Test-AdminConnectivityPreserved $n $a){throw 'LOST_LINK_NOT_DETECTED'}
$a.adapters=$n.adapters;$a.addresses=@([pscustomobject]@{index=2;address='192.0.2.3'});if(Test-AdminConnectivityPreserved $n $a){throw 'ADDRESS_REPLACEMENT_NOT_DETECTED'}
`);
});
test('native service guard protects security, remote access, writable binaries and dependencies',native,async t=>{
 await run(t,String.raw`$o=[pscustomobject]@{kind='service_control';action='stop';serviceName='OwnedFixture';expectedName='Owned Test';expectedBinarySha256=('a'*64)}
$s=@{name='OwnedFixture';displayName='Owned Test';binarySha256=('a'*64);serviceType='Own Process';signed=$true;binaryProtected=$true;binaryInProgramFiles=$true;configurationProtected=$true;runningDependents=0;binaryPath='C:\Program Files\OwnedFixture\app.exe';publisher='Example Vendor'}
Assert-AdminServiceTransition $o $s
$s.publisher='Microsoft Corporation';Must-Fail {Assert-AdminServiceTransition $o $s} 'MAINTENANCE_ADMIN_SERVICE_PROTECTED';$s.publisher='Example Vendor'
$s.binaryProtected=$false;Must-Fail {Assert-AdminServiceTransition $o $s} 'MAINTENANCE_ADMIN_SERVICE_PROTECTED';$s.binaryProtected=$true
$s.runningDependents=1;Must-Fail {Assert-AdminServiceTransition $o $s} 'MAINTENANCE_ADMIN_SERVICE_PROTECTED';$s.runningDependents=0
foreach($word in @('Sentinel','Huntress','Mesh Agent','PersonalCommands','VPN')){$s.publisher=$word;Must-Fail {Assert-AdminServiceTransition $o $s} 'MAINTENANCE_ADMIN_SERVICE_PROTECTED'}
`);
});
test('native administrative executor cannot run under a standard token',native,async t=>{
 const r=await run(t,String.raw`$admin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if($admin){throw 'STANDARD_TOKEN_FIXTURE_REQUIRED'}
Must-Fail {Invoke-AdminOperation -Request ([pscustomobject]@{}) -TaskRoot $env:TEMP -ReaderSid 'S-1-5-18' -AssertActive {} -RecordAttempt {throw 'MUTATION_NOT_ALLOWED'}} 'WINDOWS_ADMINISTRATOR_TOKEN_REQUIRED'
`);assert.match(r,/NATIVE_ASSERTIONS_PASSED/);
});
test('native live connection observation runs read-only without mutating adapters',native,async t=>{
 const r=await run(t,String.raw`$before=@(Get-NetAdapter -IncludeHidden|Select-Object InterfaceGuid,Status|Sort-Object InterfaceGuid)|ConvertTo-Json -Compress
$n=Get-AdminConnectivity
if($null -eq $n.adapters -or $null -eq $n.addresses -or $null -eq $n.routes){throw 'NETWORK_SNAPSHOT_INCOMPLETE'}
$after=@(Get-NetAdapter -IncludeHidden|Select-Object InterfaceGuid,Status|Sort-Object InterfaceGuid)|ConvertTo-Json -Compress
if($before -cne $after){throw 'NETWORK_CHANGED_DURING_READONLY_TEST'}
Write-Output ('LIVE_LINKS_OBSERVED='+@($n.adapters).Count)
`);assert.match(r,/LIVE_LINKS_OBSERVED=\d+/);
});
