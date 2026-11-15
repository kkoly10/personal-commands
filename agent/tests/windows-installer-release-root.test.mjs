import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';

const agent=fileURLToPath(new URL('../',import.meta.url));
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const quote=value=>"'"+value.replaceAll("'","''")+"'";

test('native silent result verification uses the exact NSIS release root and rejects contradictory install evidence',{
 skip:process.platform!=='win32',timeout:30000,
},async()=>{
 const temporaryRoot=path.resolve(os.tmpdir()),root=await fs.mkdtemp(path.join(temporaryRoot,'pc-silent-release-owned-'));
 try{
  const commit='123456789abc'+'d'.repeat(28),profile=path.join(root,'profile café');
  const nsi=await fs.readFile(path.join(agent,'../cloud/connection/installer/windows/PersonalCommands.nsi'),'utf8');
  const builder=await fs.readFile(path.join(agent,'../cloud/connection/scripts/build-windows-installer.mjs'),'utf8');
  assert.match(builder,/prefix\+'DRELEASE='\+verified\.sourceCommit/);
  const template=nsi.match(/^InstallDir "([^"]+)"/m)?.[1];assert(template,'NSIS install root is required');
  const installedRoot=template.replace('$PROFILE',profile).replace('${RELEASE}',commit)+'\\agent';
  assert(!installedRoot.includes('$'),'unexpected unresolved NSIS install root variable');
  const script=`
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile(${quote(path.join(agent,'native/windows/installer-handoff.ps1'))},[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'SHIPPED_HANDOFF_PARSE_ERROR'}
foreach($name in @('WorkerPath','Verify-SilentResult')){
 $definitions=@($ast.FindAll({param($node)$node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name},$true))
 if($definitions.Count -ne 1){throw 'SHIPPED_FUNCTION_AMBIGUOUS'}
 Invoke-Expression $definitions[0].Extent.Text
}
$env:USERPROFILE=${quote(profile)}
$DeviceStateDir=${quote(path.join(root,'device-state'))}
[void][IO.Directory]::CreateDirectory($DeviceStateDir)
$fullRoot=${quote(installedRoot)};$source=${quote(commit)};$prefix=$source.Substring(0,12)
$oldWorker=Join-Path $env:USERPROFILE 'PersonalCommands\\releases\\previous-private\\agent\\scripts\\start-device.mjs'
$script:rows=@();$script:saved=$null
function Held {return $script:held}
function SilentModeAllowed {return $script:modeAllowed}
function Save([string]$Phase,[string]$Reason='', $ProcessId=$null, $ExitCode=$null, $Verified=$false, $SourceCommit=$null, $InstallRoot=$null, $Connection=$null, $RollbackVerified=$false){
 $script:saved=@{phase=$Phase;reason=$Reason;processId=$ProcessId;exitCode=$ExitCode;installationVerified=[bool]$Verified;sourceCommit=$SourceCommit;installRoot=$InstallRoot;connection=$Connection;rollbackVerified=[bool]$RollbackVerified}
}
function Get-ScheduledTask {param($TaskName,$ErrorAction)
 if($TaskName -cne 'Personal Commands Device'){throw 'UNEXPECTED_TASK_LOOKUP'}
 return @{Actions=@(@{Arguments=('-WorkerPath "'+$script:worker+'"')})}
}
function Get-PcConnectionView {param($StateDir,$WorkerPath)
 if($StateDir -cne $DeviceStateDir -or $WorkerPath -cne $script:worker){throw 'UNEXPECTED_CONNECTION_LOOKUP'}
 return @{status=$script:connection;processId=$script:connectedPid;supervisor=@{sourceCommit=$script:supervisorSource};control=@{sourceCommit=$script:runtimeSource}}
}
function Check([string]$Name,[string]$ExpectedPhase,[string]$ExpectedReason=''){
 $started=[DateTime]::UtcNow.AddSeconds(-1)
 $request=@{silentUpdate=$true;at=$started.ToString('o');releasePrefix=$prefix;expectedSourceCommit=$source;previousWorkerPath=$oldWorker}
 $record=@{schemaVersion=1;phase='verified';taskName='Personal Commands Device';sourceCommit=$source;installRoot=$fullRoot;at=[DateTime]::UtcNow.ToString('o')}
 $script:held=$false;$script:modeAllowed=$true;$script:connection='connected';$script:connectedPid=777;$script:worker=Join-Path $fullRoot 'scripts\\start-device.mjs';$script:supervisorSource=$source;$script:runtimeSource=$source;$exit=0
 switch($Name){
  'short-root' {$record.installRoot=Join-Path $env:USERPROFILE ('PersonalCommands\\releases\\'+$prefix+'\\agent')}
  'arbitrary-root' {$record.installRoot=Join-Path $env:USERPROFILE 'unrelated\\agent'}
  'different-full-root' {$record.installRoot=Join-Path $env:USERPROFILE ('PersonalCommands\\releases\\'+$prefix+('e'*28)+'\\agent')}
  'different-source' {$record.sourceCommit=$prefix+('e'*28)}
  'wrong-task-name' {$record.taskName='foreign task'}
  'wrong-selected-worker' {$script:worker=$oldWorker}
  'failed-exit' {$exit=1}
  'unverified-journal' {$record.phase='activating'}
  'stale-journal' {$record.at=$started.AddSeconds(-1).ToString('o')}
  'offline' {$script:connection='offline'}
  'missing-live-pid' {$script:connectedPid=$null}
  'old-supervisor' {$script:supervisorSource='a'*40}
  'old-runtime' {$script:runtimeSource='a'*40}
  'missing-supervisor' {$script:supervisorSource=$null}
  'missing-runtime' {$script:runtimeSource=$null}
  'future-runtime' {$script:runtimeSource='f'*40}
  'held' {$script:held=$true}
  'restricted' {$script:modeAllowed=$false}
  'rollback' {$record.phase='rolled_back';$script:worker=$oldWorker;$exit=1}
  'wrong-rollback-worker' {$record.phase='rolled_back';$exit=1}
 }
 [IO.File]::WriteAllText((Join-Path $DeviceStateDir 'installation.json'),($record|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 $script:saved=$null
 Verify-SilentResult $request $exit 123
 if(-not $script:saved -or $script:saved.phase -cne $ExpectedPhase -or $script:saved.reason -cne $ExpectedReason){throw ($Name+': unexpected '+($script:saved|ConvertTo-Json -Compress))}
 if($ExpectedPhase -ceq 'verified'){
  if(-not $script:saved.installationVerified -or $script:saved.sourceCommit -cne $source -or $script:saved.installRoot -cne $fullRoot -or $script:saved.connection -cne 'connected'){throw 'VERIFIED_RECEIPT_CONTRADICTORY'}
 }elseif($script:saved.installationVerified){throw 'UNVERIFIED_INSTALLATION_CLAIMED'}
 if($Name -ceq 'rollback' -and -not $script:saved.rollbackVerified){throw 'ROLLBACK_NOT_VERIFIED'}
 $script:rows+=@{case=$Name;phase=$script:saved.phase;reason=$script:saved.reason}
}
Check 'full-root' 'verified'
foreach($case in @('short-root','arbitrary-root','different-full-root')){Check $case 'unverified' 'INSTALLER_TARGET_MISMATCH'}
foreach($case in @('different-source','wrong-task-name')){Check $case 'unverified' 'INSTALLER_JOURNAL_CONTRADICTORY'}
foreach($case in @('wrong-selected-worker','failed-exit','unverified-journal')){Check $case 'unverified' 'INSTALLER_RESULT_UNVERIFIED'}
Check 'stale-journal' 'unverified' 'INSTALLER_JOURNAL_STALE'
foreach($case in @('offline','missing-live-pid')){Check $case 'unverified' 'INSTALLER_CONNECTION_UNVERIFIED'}
foreach($case in @('old-supervisor','old-runtime','missing-supervisor','missing-runtime','future-runtime')){Check $case 'unverified' 'INSTALLER_ACTIVE_RELEASE_UNVERIFIED'}
foreach($case in @('held','restricted')){Check $case 'unverified' 'CONTROL_STATE_CHANGED_AFTER_LAUNCH'}
Check 'rollback' 'rolled_back' 'INSTALLER_ROLLBACK_OBSERVED'
Check 'wrong-rollback-worker' 'unverified' 'INSTALLER_ROLLBACK_UNVERIFIED'
ConvertTo-Json -InputObject @($script:rows) -Compress
`;
  const result=spawnSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:25000,env:windowsPowerShellChildEnv(ps)});
  assert.equal(result.status,0,result.stderr||result.stdout||result.error?.message);
  const rows=JSON.parse(result.stdout.trim().replace(/^\uFEFF/,''));
  assert.equal(rows.length,21);assert.equal(rows[0].phase,'verified');
 }finally{
  assert.equal(path.dirname(root),temporaryRoot);assert(path.basename(root).startsWith('pc-silent-release-owned-'));
  await fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});
