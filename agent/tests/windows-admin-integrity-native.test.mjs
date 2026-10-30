import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
const agent=path.resolve(import.meta.dirname,'..'),native={skip:process.platform!=='win32'};
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
async function run(t,body){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-owner-admin-integrity-'));t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
 const file=path.join(root,'test.ps1');
 await fs.writeFile(file,`$ErrorActionPreference='Stop'\n. ${q(path.join(agent,'src/platform/windows-maintenance-readiness.ps1'))}\n. ${q(path.join(agent,'src/platform/windows-admin-ticket.ps1'))}\n$fixture=${q(root)}\n$agent=${q(agent)}\n`+body+'\nWrite-Output "NATIVE_INTEGRITY_PASSED"\n');
 const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-File',file],{encoding:'utf8',timeout:45000,windowsHide:true});
 assert.equal(r.status,0,r.error?.message||r.stderr||r.stdout);assert.match(r.stdout,/NATIVE_INTEGRITY_PASSED/);
}
test('agent and cloud validate the identical general command contract',async()=>{
 assert.equal(await fs.readFile(path.join(agent,'src/platform/admin-command-contract.mjs'),'utf8'),await fs.readFile(path.join(agent,'../cloud/connection/src/admin-command-contract.mjs'),'utf8'));
});
test('native locks retain exact executable/input bytes and release after failure',native,async t=>run(t,String.raw`
$exe=Join-Path $fixture 'owned.exe';$input=Join-Path $fixture 'owned.ps1';[IO.File]::WriteAllText($exe,'not executable; lock fixture only');[IO.File]::WriteAllText($input,'owned script bytes')
$a=[pscustomobject]@{executable=$exe;expectedExecutableSha256=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant();inputFiles=@([pscustomobject]@{path=$input;sha256=(Get-FileHash -LiteralPath $input -Algorithm SHA256).Hash.ToLowerInvariant()})}
$held=Open-AdminPayloadLocks $a
try{
 if($held.fileCount -ne 2 -or -not $held.verified){throw 'LOCKS_NOT_VERIFIED'}
 foreach($p in @($exe,$input)){$blocked=$false;try{$s=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::ReadWrite);$s.Dispose()}catch{$blocked=$true};if(-not $blocked){throw 'PAYLOAD_REWRITE_WAS_ALLOWED'}}
 $blocked=$false;try{[IO.Directory]::Move($fixture,$fixture+'-moved')}catch{$blocked=$true};if(-not $blocked){throw 'PARENT_RENAME_WAS_ALLOWED'}
}finally{Close-AdminPayloadLocks $held}
[IO.File]::WriteAllText($input,'changed');$refused=$false;try{$h=Open-AdminPayloadLocks $a;Close-AdminPayloadLocks $h}catch{if($_.Exception.Message -like '*ADMIN_PAYLOAD_CHANGED*'){$refused=$true}else{throw}}
if(-not $refused){throw 'CHANGED_BYTES_ACCEPTED'}
$s=[IO.File]::Open($exe,[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::ReadWrite);$s.Dispose()
`));
test('native System32 command remains launchable while its approved bytes are locked',native,async t=>run(t,String.raw`
$exe=Join-Path $env:WINDIR 'System32\whoami.exe';$a=[pscustomobject]@{executable=$exe;expectedExecutableSha256=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()}
$h=Open-AdminPayloadLocks $a
try{$text=& $exe;if($LASTEXITCODE -ne 0 -or -not $text){throw 'APPROVED_COMMAND_FAILED'}}finally{Close-AdminPayloadLocks $h}
`));
test('native full and private state validation rejects string booleans and malformed records',native,async t=>run(t,String.raw`
$state=Join-Path $fixture 'state';$null=New-Item -ItemType Directory -Path $state
$v=@{version=1;mode='full';noticeVersion=1;confirmedOnDevice=$true;updatedAt=[DateTime]::UtcNow.ToString('o')};$file=Join-Path $state 'full-control.json';$remote=Join-Path $state 'PRIVATE_REMOTE.json'
$v|ConvertTo-Json -Compress|Set-Content -LiteralPath $file -Encoding UTF8;Assert-AdminControlActive $state
foreach($value in @('false','true',0,1)){$v.confirmedOnDevice=$value;$v|ConvertTo-Json -Compress|Set-Content -LiteralPath $file -Encoding UTF8;$refused=$false;try{Assert-AdminControlActive $state}catch{$refused=$true};if(-not $refused){throw 'STRING_OR_NUMBER_CONSENT_ACCEPTED'}}
$v.confirmedOnDevice=$true;$v|ConvertTo-Json -Compress|Set-Content -LiteralPath $file -Encoding UTF8
foreach($text in @('malformed','{"version":1,"active":"false","epoch":1}','{"version":1,"active":true,"epoch":1}')){[IO.File]::WriteAllText($remote,$text);$refused=$false;try{Assert-AdminControlActive $state}catch{$refused=$true};if(-not $refused){throw 'MALFORMED_OR_ACTIVE_PRIVATE_ACCEPTED'}}
`));
test('new native process host honors exact working directory and process lifetime contract',native,async t=>run(t,String.raw`
$hostExe=Join-Path $agent 'bin\windows\ProcessHost.exe';$caps=(& $hostExe --capabilities)|ConvertFrom-Json
if($caps.version -ne 2 -or -not $caps.ownerLifetimeBinding -or -not $caps.atomicJobAssignment -or -not $caps.workingDirectory){throw 'PROCESS_HOST_CONTRACT_INCOMPLETE'}
$work=Join-Path $fixture 'working';$null=New-Item -ItemType Directory -Path $work
$self=[Diagnostics.Process]::GetCurrentProcess();$request=@{executable=(Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe');args=@('-NoProfile','-NonInteractive','-Command','[IO.File]::WriteAllText((Join-Path (Get-Location) ''observed.txt''),[IO.Directory]::GetCurrentDirectory())');workingDirectory=$work;memoryLimitMb=0;visible=$false;ownerPid=$PID;ownerStartTimeUtcTicks=$self.StartTime.ToUniversalTime().Ticks.ToString()}
$file=Join-Path $fixture 'process.json';[IO.File]::WriteAllText($file,($request|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
& $hostExe --request-file $file;if($LASTEXITCODE -ne 0){throw 'PROCESS_HOST_FAILED'}
if([IO.File]::ReadAllText((Join-Path $work 'observed.txt')) -ine $work){throw 'WORKING_DIRECTORY_IGNORED'}
`));
