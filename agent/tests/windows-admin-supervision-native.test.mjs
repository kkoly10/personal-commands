import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const agent=fileURLToPath(new URL('../',import.meta.url));
const native={skip:process.platform!=='win32'};
const q=s=>"'"+s.replaceAll("'","''")+"'";
async function run(t,body){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-admin-watchdog-fixture-'));t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
 const p=path.join(root,'run.ps1');const start="$ErrorActionPreference='Stop';Set-StrictMode -Version Latest;\n"+
 `. ${q(path.join(agent,'src/platform/windows-maintenance-readiness.ps1'))}\n. ${q(path.join(agent,'src/platform/windows-admin-operations.ps1'))}\n`+
 `$fixture=${q(root)}\n$brokerSource=${q(path.join(agent,'src/platform/windows-maintenance-broker.ps1'))}\n`;
 await fs.writeFile(p,start+body+'\nWrite-Output "ADVERSARIAL_NATIVE_PASSED"\n');
 const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-File',p],{encoding:'utf8',windowsHide:true,timeout:45000});
 assert.equal(r.status,0,r.error?.message||r.stderr||r.stdout);assert.match(r.stdout,/ADVERSARIAL_NATIVE_PASSED/);
}
const leaseFixture=String.raw`$state=Join-Path $fixture 'state';$authority=Join-Path $state 'maintenance\owned';$null=New-Item -ItemType Directory -Path $authority -Force
$self=[Diagnostics.Process]::GetCurrentProcess()
$r=[pscustomobject]@{version=1;id='owned';plan='admin_operation';leaseRequired=$true;deadline=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+60000;parentPid=$PID;parentStartTicks=$self.StartTime.ToUniversalTime().Ticks.ToString()}
$utf8=New-Object Text.UTF8Encoding($false)
function Lease([long]$Delta){[IO.File]::WriteAllText((Join-Path $authority 'lease.json'),(@{id='owned';expiresAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+$Delta}|ConvertTo-Json -Compress),$utf8)}
function Expect-Reason([string]$Want){$actual=Get-AdminSupervisionStopReason $r $authority $state;if($actual -cne $Want){throw ('SUPERVISION_MISMATCH wanted='+$Want+' observed='+$actual)}}
`;
test('independent native watchdog detects Stop, cancellation, stale lease and parent replacement',native,async t=>{
 await run(t,leaseFixture+String.raw`Lease 5000;Expect-Reason ''
[IO.File]::WriteAllText((Join-Path $state 'KILL_SWITCH'),'fixture');Expect-Reason 'OWNER_CONTROL_STOPPED';[IO.File]::Delete((Join-Path $state 'KILL_SWITCH'))
[IO.File]::WriteAllText((Join-Path $authority 'cancel'),'fixture');Expect-Reason 'TASK_CANCELLED';[IO.File]::Delete((Join-Path $authority 'cancel'))
Lease -1;Expect-Reason 'MAINTENANCE_AUTHORITY_LEASE_EXPIRED'
Lease 100000;Expect-Reason 'MAINTENANCE_AUTHORITY_LEASE_EXPIRED'
Lease 5000;$r.parentStartTicks='1';Expect-Reason 'RUNTIME_OWNER_CHANGED'
`);
});
test('actual broker watchdog block terminates only an owned blocked fixture worker after lease loss',native,async t=>{
 await run(t,leaseFixture+String.raw`$tokens=$null;$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseFile($brokerSource,[ref]$tokens,[ref]$errors)
$blocks=@($ast.FindAll({param($n) $n -is [Management.Automation.Language.IfStatementAst] -and $n.Extent.Text.StartsWith('if($null -ne $child){') -and $n.Extent.Text.Contains('Get-AdminSupervisionStopReason')},$true))
if($blocks.Count -ne 1){throw 'INDEPENDENT_WATCHDOG_NOT_INSTALLED'}
$block=[scriptblock]::Create($blocks[0].Extent.Text)
function Write-MaintenanceProtectedJson($Path,$Value,$ReaderSid){[IO.File]::WriteAllText($Path,($Value|ConvertTo-Json -Depth 6),$utf8)}
$script:missingReceiptObserved=$false
function Publish-MissingReceipt {$script:missingReceiptObserved=$true}
$activeRequest=$r;$activeJob=Join-Path $fixture 'job';$null=New-Item -ItemType Directory -Path $activeJob
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$exe=Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$child=Start-Process -FilePath $exe -ArgumentList '-NoLogo -NoProfile -NonInteractive -Command "Start-Sleep -Seconds 30"' -PassThru -WindowStyle Hidden
$ownedPid=$child.Id;$null=$child.Handle
try{
 Lease -1
 . $block
 if($null -ne $child -or -not $script:missingReceiptObserved){throw 'OWNED_WORKER_STOP_NOT_RECONCILED'}
 $receipt=Get-Content -LiteralPath (Join-Path $fixture 'job\broker-stop.json') -Raw|ConvertFrom-Json
 if($receipt.reasonCode -cne 'MAINTENANCE_AUTHORITY_LEASE_EXPIRED' -or $receipt.effectOutcome -cne 'unconfirmed'){throw 'FALSE_COMPLETION_RECEIPT'}
 if(Get-Process -Id $ownedPid -ErrorAction SilentlyContinue){throw 'FIXTURE_WORKER_STILL_RUNNING'}
}finally{if($null -ne $child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}}
`);
});
test('native service privilege guard rejects a writable configuration boundary',native,async t=>{
 await run(t,String.raw`$o=[pscustomobject]@{kind='service_control';action='start';serviceName='OwnedFixture';expectedName='Owned Test';expectedBinarySha256=('a'*64)}
$s=@{name='OwnedFixture';displayName='Owned Test';binarySha256=('a'*64);serviceType='Own Process';signed=$true;binaryProtected=$true;binaryInProgramFiles=$true;configurationProtected=$false;runningDependents=0;binaryPath='C:\Program Files\OwnedFixture\app.exe';publisher='Example Vendor'}
$refused=$false;try{Assert-AdminServiceTransition $o $s}catch{if($_.Exception.Message -like '*MAINTENANCE_ADMIN_SERVICE_PROTECTED*'){$refused=$true}else{throw}}
if(-not $refused){throw 'USER_WRITABLE_SERVICE_CONFIGURATION_ACCEPTED'}
`);
});
