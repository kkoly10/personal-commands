param([string]$InstallRoot)
$ErrorActionPreference='Stop'
$pcInstallMutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$pcMutexOwned=$false
try {
try{$pcMutexOwned=$pcInstallMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$pcMutexOwned=$true}
if(-not $pcMutexOwned){throw 'Personal Commands setup is already running. Let it finish before running another setup.'}
$pcSourceRoot=Split-Path $PSScriptRoot -Parent
$pcRepoRoot=Split-Path $pcSourceRoot -Parent
if(git -C $pcRepoRoot status --porcelain){throw 'Commit the source checkpoint before staging a runtime update.'}
$pcCommit=(git -C $pcRepoRoot rev-parse HEAD).Trim()
$pcTask=Get-ScheduledTask -TaskName 'Personal Commands Device'
$pcPreviousXml=Export-ScheduledTask -TaskName $pcTask.TaskName
$pcArguments=$pcTask.Actions[0].Arguments
$pcWorkerMatch=[regex]::Match($pcArguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"')
$pcNodeMatch=[regex]::Match($pcArguments,'-NodePath "([^"]+)"')
if(-not $pcWorkerMatch.Success -or -not $pcNodeMatch.Success){throw 'The existing installed task was not recognized.'}
$pcPreviousRoot=[IO.Path]::GetFullPath((Split-Path (Split-Path $pcWorkerMatch.Groups[1].Value -Parent) -Parent))
$pcNode=$pcNodeMatch.Groups[1].Value
$pcReleasePrefix=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\releases')).TrimEnd('\')+'\'
if(-not $InstallRoot){$InstallRoot=Join-Path $pcReleasePrefix ($pcCommit.Substring(0,12)+'-runtime-'+[DateTime]::UtcNow.ToString('yyyyMMddHHmmss')+'\agent')}
$pcCandidate=[IO.Path]::GetFullPath($InstallRoot)
foreach($pcPath in @($pcPreviousRoot,$pcCandidate)){if(-not $pcPath.StartsWith($pcReleasePrefix,[StringComparison]::OrdinalIgnoreCase)){throw 'Runtime update target was outside the managed release folder.'}}
if(Test-Path -LiteralPath $pcCandidate){throw 'The candidate release folder already exists.'}
if((Get-FileHash -LiteralPath (Join-Path $pcPreviousRoot 'package-lock.json')).Hash -ne (Get-FileHash -LiteralPath (Join-Path $pcSourceRoot 'package-lock.json')).Hash){throw 'Runtime dependencies changed. A runtime-only update cannot reuse the installed dependencies.'}
$pcNativeHashes=@{}
foreach($pcName in @('DesktopAgent.exe','ProcessHost.exe')){$pcNativeHashes[$pcName]=(Get-FileHash -LiteralPath (Join-Path $pcPreviousRoot ('bin\windows\'+$pcName)) -Algorithm SHA256).Hash}
New-Item -ItemType Directory -Path $pcCandidate -Force | Out-Null
foreach($pcPart in @('native','bin','node_modules')){Copy-Item -LiteralPath (Join-Path $pcPreviousRoot $pcPart) -Destination $pcCandidate -Recurse}
foreach($pcPart in @('src','scripts','protocol','package.json','package-lock.json')){Copy-Item -LiteralPath (Join-Path $pcSourceRoot $pcPart) -Destination $pcCandidate -Recurse -Force}
foreach($pcName in $pcNativeHashes.Keys){if((Get-FileHash -LiteralPath (Join-Path $pcCandidate ('bin\windows\'+$pcName)) -Algorithm SHA256).Hash -ne $pcNativeHashes[$pcName]){throw 'The existing native executor changed while staging.'}}
& $pcNode (Join-Path $pcCandidate 'scripts\preflight-windows-native.mjs') --legacy
if($LASTEXITCODE -ne 0){throw 'The preserved native executor failed launch qualification. The existing installation is still active.'}
$pcRecord=Join-Path $pcCandidate 'RUNTIME-OVERLAY.json'
@{schemaVersion=1;sourceCommit=$pcCommit;nativeBase=$pcPreviousRoot;nativeSha256=$pcNativeHashes;nativePreserved=$true;extendedNativeQualified=$false;createdAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $pcRecord -Encoding UTF8
$pcBackup=Join-Path $pcCandidate 'previous-task.xml'
[IO.File]::WriteAllText($pcBackup,$pcPreviousXml)
$pcCandidateXml=$pcPreviousXml.Replace($pcPreviousRoot,$pcCandidate)
if($pcCandidateXml -eq $pcPreviousXml){throw 'The task did not reference the recognized installation.'}
$pcStatusPath=Join-Path $env:USERPROFILE '.personal-commands-device\connection-status.json'
try {
 Stop-ScheduledTask -TaskName $pcTask.TaskName
 Register-ScheduledTask -TaskName $pcTask.TaskName -Xml $pcCandidateXml -Force | Out-Null
 Start-ScheduledTask -TaskName $pcTask.TaskName
 $pcReady=$false
 $pcDeadline=[DateTime]::UtcNow.AddSeconds(45)
 do {
  Start-Sleep -Milliseconds 250
  try {$pcStatus=Get-Content -LiteralPath $pcStatusPath -Raw | ConvertFrom-Json;if($pcStatus.status -eq 'connected' -and $pcStatus.processId){$pcWorker=Get-CimInstance Win32_Process -Filter "ProcessId=$($pcStatus.processId)";$pcReady=$pcWorker.CommandLine -and $pcWorker.CommandLine.IndexOf($pcCandidate,[StringComparison]::OrdinalIgnoreCase) -ge 0}}catch{}
 }while(-not $pcReady -and [DateTime]::UtcNow -lt $pcDeadline)
 if(-not $pcReady){throw 'The runtime candidate did not reconnect before the deadline.'}
}catch{
 $pcFailure=$_.Exception.Message
 Stop-ScheduledTask -TaskName $pcTask.TaskName -ErrorAction SilentlyContinue
 Register-ScheduledTask -TaskName $pcTask.TaskName -Xml $pcPreviousXml -Force | Out-Null
 Start-ScheduledTask -TaskName $pcTask.TaskName
 throw ('The previous installation has been restored. '+$pcFailure)
}
@{ok=$true;sourceCommit=$pcCommit;installRoot=$pcCandidate;nativePreserved=$true;extendedNativeQualified=$false;connection=$pcStatus.status} | ConvertTo-Json -Compress
} finally {if($pcMutexOwned){$pcInstallMutex.ReleaseMutex()};$pcInstallMutex.Dispose()}
