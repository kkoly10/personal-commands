param([string]$InstallRoot=(Join-Path $env:USERPROFILE 'PersonalCommands\releases\0622e00860d56743f3f0671e741483cec9a8a855\agent'),[string]$StateDir=(Join-Path $env:USERPROFILE '.personal-commands-device'),[string]$TaskName='Personal Commands Device')
$ErrorActionPreference='Stop'
if($TaskName -notmatch '^[A-Za-z0-9 ._-]{1,120}$'){throw 'Invalid task name.'}
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'device-lifecycle.ps1')
$InstallRoot=[IO.Path]::GetFullPath($InstallRoot);$StateDir=[IO.Path]::GetFullPath($StateDir)
$mutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value));$owned=$false;$changed=$false
function Assert-RecoveryPath([string]$Location){
 $cursor=$Location
 while($cursor){if((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Recovery paths contain an alias. No task was changed.'};$parent=Split-Path $cursor -Parent;if($parent -eq $cursor){break};$cursor=$parent}
}
function Read-RecoveryTask {
 $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
 if($task -and ($task.Actions.Count -ne 1 -or $task.Actions[0].Arguments -notlike '*launch-device.ps1*' -or -not $task.Actions[0].Arguments.Contains('-StateDir "'+$StateDir+'"'))){throw 'The existing task is not the expected Personal Commands task. No task was changed.'}
 return $task
}
function Test-RecoveryHealthy($Task){
 if(-not $Task){return $false}
 $currentWorker=[regex]::Match($Task.Actions[0].Arguments,'-WorkerPath "([^"]+)"').Groups[1].Value
 return ($currentWorker -and (Get-PcConnectionView -StateDir $StateDir -WorkerPath $currentWorker).status -eq 'connected')
}
function Test-RecoveryPayload([string]$Root){
 try{
  Assert-RecoveryPath $Root
  $candidateNode=Join-Path $Root 'runtime\node.exe'
  if(-not (Test-Path -LiteralPath $candidateNode) -or (Get-FileHash -LiteralPath $candidateNode -Algorithm SHA256).Hash.ToLowerInvariant() -ne '3331e1ffe19874215472217c5e94f5a0c6d8e18c4ac7111d3937aa0ad5e9b4a5'){return $false}
  & $candidateNode (Join-Path $PSScriptRoot 'verify-windows-recovery.mjs') $Root | Out-Host
  return ($LASTEXITCODE -eq 0)
 }catch{return $false}
}
try{
 Assert-RecoveryPath $InstallRoot;Assert-RecoveryPath $StateDir
 if($StateDir -eq $InstallRoot -or $StateDir.StartsWith($InstallRoot.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase) -or $InstallRoot.StartsWith($StateDir.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Connection state and installed code must not overlap.'}
 $previous=Read-RecoveryTask
 $previousXml=if($previous){Export-ScheduledTask -TaskName $TaskName}else{$null}
 if(Test-RecoveryHealthy $previous){Write-Output 'EXISTING_CONNECTION_HEALTHY: No downgrade or task change performed.';return}
 if(-not ((Test-Path -LiteralPath (Join-Path $StateDir 'cloud-connection.dpapi')) -or (Test-Path -LiteralPath (Join-Path $StateDir 'connection.dpapi')))){throw 'The saved connection is absent. No task was changed; connect this device from your workspace.'}
 $evidence=Join-Path $StateDir ('recovery-'+[DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfff')+'-'+[Guid]::NewGuid().ToString('N'))
 New-Item -ItemType Directory -Path $evidence | Out-Null
 if($previousXml){[IO.File]::WriteAllText((Join-Path $evidence 'task-before.xml'),$previousXml)}
 foreach($name in @('installation.json','connection-status.json','supervisor-events.jsonl','startup-error.json')){if(Test-Path -LiteralPath (Join-Path $StateDir $name)){Copy-Item -LiteralPath (Join-Path $StateDir $name) -Destination $evidence}}
 $requestedRoot=$InstallRoot;$payloadRestaged=$false
 if(-not (Test-RecoveryPayload $InstallRoot) -and $previous){
  $priorWorker=[regex]::Match($previous.Actions[0].Arguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"').Groups[1].Value
  if($priorWorker){$priorRoot=Split-Path (Split-Path $priorWorker -Parent) -Parent;if(Test-RecoveryPayload $priorRoot){$InstallRoot=$priorRoot}}
 }
 if(-not (Test-RecoveryPayload $InstallRoot)){
  $setup=Join-Path $PSScriptRoot 'previous-verified-setup.exe'
  if(-not (Test-Path -LiteralPath $setup) -or (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash.ToLowerInvariant() -ne '901d6b3dfc232a6c3bb3de0dd210f5b065182a4b2e6cd3d96e8abef604609393'){throw 'Bundled previous installer failed integrity verification. No task was changed.'}
  # Never reuse or delete a partial release. The immutable embedded installer
  # stages only code. It takes the same setup mutex, so do not hold it here.
  $stageParent=Join-Path (Split-Path (Split-Path $InstallRoot -Parent) -Parent) ('recovered-0622e00860d5-'+[Guid]::NewGuid().ToString('N'))
  Assert-RecoveryPath $stageParent
  if($StateDir -eq $stageParent -or $StateDir.StartsWith($stageParent+'\',[StringComparison]::OrdinalIgnoreCase) -or $stageParent.StartsWith($StateDir.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Restored code and connection state must not overlap.'}
  $staging=Start-Process -FilePath $setup -ArgumentList ('/S /STAGEONLY /D='+$stageParent) -Wait -PassThru
  if($staging.ExitCode -ne 0){throw ('Previous runtime staging failed with exit '+$staging.ExitCode+'. No task was changed.')}
  $InstallRoot=Join-Path $stageParent 'agent';$payloadRestaged=$true
  if(-not (Test-RecoveryPayload $InstallRoot)){throw 'Restored runtime failed independent byte verification. No task was changed.'}
 }
 $node=Join-Path $InstallRoot 'runtime\node.exe';$worker=Join-Path $InstallRoot 'scripts\start-device.mjs'
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(-not $owned){throw 'Another Personal Commands setup is running. No task was changed.'}
 $latest=Read-RecoveryTask;$latestXml=if($latest){Export-ScheduledTask -TaskName $TaskName}else{$null}
 if(Test-RecoveryHealthy $latest){Write-Output 'EXISTING_CONNECTION_HEALTHY: No downgrade or task change performed.';return}
 if($latestXml -ne $previousXml){throw 'The task changed during recovery staging. No task was changed by recovery.'}
 # Preserve every owner-control file and encrypted connection exactly. An
 # update-disabled task is repairable; explicit Disconnect/Stop/privacy is not
 # interpreted as an update artifact and is never released by this utility.
 $hold=Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')
 foreach($controlRoot in @($StateDir,(Join-Path $StateDir 'runtime'))){
  foreach($name in @('KILL_SWITCH','PRIVATE_HUMAN')){if(Test-Path -LiteralPath (Join-Path $controlRoot $name)){$hold=$true}}
  $remote=Join-Path $controlRoot 'PRIVATE_REMOTE.json'
  if(Test-Path -LiteralPath $remote){
   try{$info=Get-Item -LiteralPath $remote -Force;if($info.PSIsContainer -or $info.Length -gt 4096 -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid privacy state'};$privacy=Get-Content -LiteralPath $remote -Raw -Encoding UTF8|ConvertFrom-Json;if($privacy.version -ne 1 -or $privacy.active -isnot [bool] -or $privacy.epoch -isnot [long] -and $privacy.epoch -isnot [int] -or $privacy.epoch -lt 0){throw 'Invalid privacy state'};if($privacy.active){$hold=$true}}catch{$hold=$true}
  }
 }
 $xml=New-PcDeviceTaskXml -InstallRoot $InstallRoot -NodePath $node -StateDir $StateDir -TaskName $TaskName
 if($hold){$doc=[xml]$xml;$doc.Task.Settings.Enabled='false';$xml=$doc.OuterXml}
 try{
  if($previous){Disable-ScheduledTask -TaskName $TaskName|Out-Null;Stop-PcDeviceTaskAndWait -TaskName $TaskName}
  $changed=$true;Register-ScheduledTask -TaskName $TaskName -Xml $xml -Force|Out-Null
  $actual=Get-ScheduledTask -TaskName $TaskName
  if($actual.Actions.Count -ne 1 -or -not $actual.Actions[0].Arguments.Contains('"'+$worker+'"') -or -not $actual.Actions[0].Arguments.Contains('"'+$StateDir+'"')){throw 'Recovery task readback did not match.'}
  if(-not $hold){Start-ScheduledTask -TaskName $TaskName}
 }catch{
  if($changed){try{Stop-PcDeviceTaskAndWait -TaskName $TaskName;if($previousXml){Register-ScheduledTask -TaskName $TaskName -Xml $previousXml -Force|Out-Null;if($previous.Settings.Enabled){Start-ScheduledTask -TaskName $TaskName}}else{Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false}}catch{throw 'Recovery and task restoration failed. Original task and diagnostics remain in the recovery folder.'}}
  throw
 }
 $phase='controls_preserved';$view=$null
 if(-not $hold){
  $deadline=[DateTime]::UtcNow.AddSeconds(30)
  do{Start-Sleep -Milliseconds 200;$view=Get-PcConnectionView -StateDir $StateDir -WorkerPath $worker;if($view.status -eq 'connected'){break}}while([DateTime]::UtcNow -lt $deadline)
  $phase=if($view.status -eq 'connected'){'connected'}else{'restored_waiting_for_connection'}
 }
 $record=@{schemaVersion=2;at=[DateTime]::UtcNow.ToString('o');phase=$phase;taskName=$TaskName;requestedRoot=$requestedRoot;installRoot=$InstallRoot;payloadRestaged=$payloadRestaged;sourceCommit='0622e00860d56743f3f0671e741483cec9a8a855';evidence=$evidence;controlsPreserved=$true;connectionVerified=($phase -eq 'connected')}
 [IO.File]::WriteAllText((Join-Path $evidence 'result.json'),($record|ConvertTo-Json),(New-Object Text.UTF8Encoding($false)))
 $record|ConvertTo-Json -Compress
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
