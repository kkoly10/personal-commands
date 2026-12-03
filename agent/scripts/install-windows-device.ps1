param([string]$InstallRoot = "$env:USERPROFILE\PersonalCommands\agent",[string]$ConnectionFile,[string]$StateDir,[string]$TaskName='Personal Commands Device',[switch]$NoShortcut,[switch]$StageOnly)
$ErrorActionPreference = 'Stop'
function Invoke-PcNativeCommand {
 param([string]$Executable,[string[]]$Arguments,[string]$WorkingDirectory)
 # A hosted PowerShell can leave LASTEXITCODE null and $? true even when a
 # native child exits nonzero. Read the actual process handle exactly once.
 $info=New-Object System.Diagnostics.ProcessStartInfo
 $info.FileName=$Executable
 if($WorkingDirectory){$info.WorkingDirectory=$WorkingDirectory}
 $info.Arguments=(@($Arguments | ForEach-Object {
  if($_.Contains('"')){throw 'Invalid native command argument.'}
  '"'+$_+'"'
 }) -join ' ')
 $info.UseShellExecute=$false
 $info.CreateNoWindow=$true
 $info.RedirectStandardOutput=$true
 $info.RedirectStandardError=$true
 $child=[Diagnostics.Process]::Start($info)
 try{
  $stdout=$child.StandardOutput.ReadToEndAsync()
  $stderr=$child.StandardError.ReadToEndAsync()
  $child.WaitForExit()
  $lines=@(@($stdout.Result -split '\r?\n')+@($stderr.Result -split '\r?\n') | Where-Object {$_ -ne ''})
  return [pscustomobject]@{ExitCode=$child.ExitCode;Lines=$lines}
 }finally{$child.Dispose()}
}
function Get-PcEnrollmentFailureMessage {
 param([object[]]$Lines,[string]$NodePath,[string]$EnrollmentScript,[string]$ConnectionFile)
 foreach($line in $Lines){
  try{$receipt=ConvertFrom-Json -InputObject ([string]$line) -ErrorAction Stop}catch{continue}
  if($receipt.enrollmentConfirmed -eq $true -and $receipt.invitationRetryAllowed -eq $false -and [string]$receipt.deviceId -match '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'){
   $resume="& '"+$NodePath.Replace("'","''")+"' '"+$EnrollmentScript.Replace("'","''")+"' --resume-fleet-bootstrap"
   return ('Pairing is saved for device '+[string]$receipt.deviceId+'. Fleet updater setup did not complete. Do not choose another connection file or consume another invitation. Resume the saved setup with: '+$resume+'. The previous task is unchanged.')
  }
  if($receipt.pairingProtocolVersion -eq 2 -and $receipt.invitationRetryAllowed -eq $true -and $receipt.retrySameConnectionFile -eq $true){
   if($ConnectionFile){
    $resume="& '"+$NodePath.Replace("'","''")+"' '"+$EnrollmentScript.Replace("'","''")+"' '"+$ConnectionFile.Replace("'","''")+"'"
    return ('Enrollment acknowledgement is unconfirmed. Keep this exact connection.pcdevice file and recover its saved identity with: '+$resume+'. Do not choose another invitation or remove private setup state. The previous task is unchanged.')
   }
   return 'Enrollment acknowledgement is unconfirmed. Keep this exact connection.pcdevice file and retry its saved enrollment command. Do not choose another invitation or remove private setup state. The previous task is unchanged.'
  }
 }
 return 'Pairing did not complete. Retain the pairing diagnostics; do not blindly retry a consumed invitation. The previous task is unchanged.'
}
function Invoke-PcEnrollmentCommand {
 param([string]$NodePath,[string]$EnrollmentScript,[string]$ConnectionFile)
 try{
  $result=Invoke-PcNativeCommand -Executable $NodePath -Arguments @($EnrollmentScript,$ConnectionFile)
  return [pscustomobject]@{Lines=$result.Lines;ExitCode=$result.ExitCode;LaunchFailed=$false}
 }catch{return [pscustomobject]@{Lines=@($_);ExitCode=$null;LaunchFailed=$true}}
}
if($TaskName -notmatch '^[A-Za-z0-9 ._-]{1,120}$'){throw 'Invalid task name.'}
$installMutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$mutexOwned=$false
try {
try{$mutexOwned=$installMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$mutexOwned=$true}
if(-not $mutexOwned){throw 'Personal Commands setup is already running. Let it finish before running another setup.'}
$sourceRoot = Split-Path $PSScriptRoot -Parent
. (Join-Path $sourceRoot 'native\windows\device-lifecycle.ps1')
if(-not $StateDir){$StateDir=Get-PcDeviceStateDir}
$StateDir=[IO.Path]::GetFullPath($StateDir)
$InstallRoot=[IO.Path]::GetFullPath($InstallRoot)
if($InstallRoot -eq $sourceRoot -or $InstallRoot.StartsWith($sourceRoot.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase) -or $sourceRoot.StartsWith($InstallRoot.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Source and install directories must not overlap.'}
# Never copy through a junction into someone else's directory, or mix runtime
# state into the immutable code inventory. Check ancestors as well as the leaf.
foreach($location in @($InstallRoot,$StateDir)){
 $cursor=$location
 while($cursor){
  if((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Setup paths must not contain junctions or symbolic links.'}
  $parent=Split-Path $cursor -Parent;if($parent -eq $cursor){break};$cursor=$parent
 }
}
if($StateDir.StartsWith($InstallRoot.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase) -or $InstallRoot.StartsWith($StateDir.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase) -or $StateDir -eq $InstallRoot){throw 'Connection state and installed code must not overlap.'}
$env:PC_DEVICE_STATE=$StateDir
$bundled=Test-Path -LiteralPath (Join-Path $sourceRoot 'COMPANION.json')
if($bundled){
 $sourceNode=Join-Path $sourceRoot 'runtime\node.exe'
 $verified=Invoke-PcNativeCommand -Executable $sourceNode -Arguments @((Join-Path $sourceRoot 'scripts\verify-windows-service.mjs'))
 if($verified.ExitCode -ne 0){throw 'The bundled release failed integrity or native startup verification. The installed task has not changed.'}
 $sourceMeta=Get-Content -LiteralPath (Join-Path $sourceRoot 'COMPANION.json') -Raw | ConvertFrom-Json
}
if(-not $StageOnly -and -not ($ConnectionFile -or (Test-Path -LiteralPath (Join-Path $StateDir 'connection.dpapi')) -or (Test-Path -LiteralPath (Join-Path $StateDir 'cloud-connection.dpapi')))){throw 'Choose a connection.pcdevice file from your signed-in device page.'}
if((Test-Path -LiteralPath $InstallRoot) -and (Get-ChildItem -LiteralPath $InstallRoot -Force | Select-Object -First 1)){throw 'Install directory already exists. Retain it and choose a new version directory.'}
New-Item -ItemType Directory -Path $InstallRoot -Force | Out-Null
if($bundled){
 foreach($item in Get-ChildItem -LiteralPath $sourceRoot -Force){Copy-Item -LiteralPath $item.FullName -Destination $InstallRoot -Recurse}
 $nodePath=Join-Path $InstallRoot 'runtime\node.exe'
 $verified=Invoke-PcNativeCommand -Executable $nodePath -Arguments @((Join-Path $InstallRoot 'scripts\verify-windows-service.mjs'))
 if($verified.ExitCode -ne 0){throw 'The staged bundle changed or could not start. The previous installed task remains active.'}
}else{
 # Retained source-checkout developer path. Packaged setup never reaches it.
 foreach($item in @('src','native','scripts','protocol','package.json','package-lock.json')){Copy-Item -LiteralPath (Join-Path $sourceRoot $item) -Destination $InstallRoot -Recurse}
 $nodePath=(Get-Command node.exe).Source
 $npmCli=Join-Path (Split-Path $nodePath -Parent) 'node_modules\npm\bin\npm-cli.js'
 if(-not (Test-Path -LiteralPath $npmCli)){throw 'The local Node installation does not include npm CLI.'}
 $installed=Invoke-PcNativeCommand -Executable $nodePath -Arguments @($npmCli,'ci','--ignore-scripts') -WorkingDirectory $InstallRoot
 if($installed.ExitCode -ne 0){throw 'Dependency installation failed'}
 if((Test-Path -LiteralPath (Join-Path $sourceRoot 'bin\windows\UtilityAgent.exe')) -and (Test-Path -LiteralPath (Join-Path $sourceRoot 'bin\windows\MeshKvmHost.exe'))){Copy-Item -LiteralPath (Join-Path $sourceRoot 'bin') -Destination $InstallRoot -Recurse}else{& (Join-Path $InstallRoot 'scripts\build-windows-native.ps1')}
 $preflight=Invoke-PcNativeCommand -Executable $nodePath -Arguments @((Join-Path $InstallRoot 'scripts\preflight-windows-native.mjs'),'--record-manifest')
 if($preflight.ExitCode -ne 0){throw 'Native startup failed. The previous installed task remains active.'}
}
if($StageOnly){Write-Output 'Personal Commands bundle staged and verified. No connection, task or shortcut was changed.';return}
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
if($ConnectionFile){
 $enrollmentScript=Join-Path $InstallRoot 'scripts\enroll-cloud-device.mjs'
 $enrollmentAttempt=Invoke-PcEnrollmentCommand -NodePath $nodePath -EnrollmentScript $enrollmentScript -ConnectionFile $ConnectionFile
 $enrollmentLines=$enrollmentAttempt.Lines;$enrollmentExit=$enrollmentAttempt.ExitCode
 foreach($line in $enrollmentLines){Write-Output ([string]$line)}
 if($enrollmentAttempt.LaunchFailed -or $enrollmentExit -ne 0 -or $null -eq $enrollmentExit){throw (Get-PcEnrollmentFailureMessage -Lines $enrollmentLines -NodePath $nodePath -EnrollmentScript $enrollmentScript -ConnectionFile $ConnectionFile)}
}elseif(Test-Path -LiteralPath (Join-Path $StateDir 'cloud-connection.dpapi')){
 $checked=Invoke-PcNativeCommand -Executable $nodePath -Arguments @((Join-Path $InstallRoot 'scripts\enroll-cloud-device.mjs'),'--check')
 if($checked.ExitCode -ne 0){throw 'Saved connection could not be read. The previous task is unchanged; inspect local connection diagnostics.'}
}
$activationStarted=[DateTime]::UtcNow
$previousTask=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
$previousXml=if($previousTask){Export-ScheduledTask -TaskName $TaskName}else{$null}
$ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
function Assert-PcTaskSnapshot($Expected,[bool]$Enabled,[string]$WorkerPath) {
 $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
 if(@($task.Actions).Count -ne 1){throw 'The Personal Commands task changed during setup.'}
 $principal=[string]$task.Principal.UserId
 try{$taskSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{throw 'The Personal Commands task owner could not be verified.'}
 if($taskSid -ne $ownerSid){throw 'The Personal Commands task owner changed during setup.'}
 $snapshot=Get-PcDeviceTaskSnapshot $TaskName
 if($snapshot.definition -cne $Expected -or $snapshot.enabled -ne $Enabled -or
    (Get-PcControlWorkerPath -StateDir $StateDir -TaskName $TaskName) -ine $WorkerPath){throw 'The Personal Commands task changed during setup.'}
 return $snapshot
}
function Pc-OwnerControlsDigest {
 $rows=@()
 foreach($root in @($StateDir,(Join-Path $StateDir 'runtime'))){
  foreach($name in @('STOP','KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED','PRIVATE_REMOTE.json','full-control.json')){
   $file=Join-Path $root $name
   if(Test-Path -LiteralPath $file){
    $item=Get-Item -LiteralPath $file -Force
    if($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Owner control state changed during setup.'}
    $rows+=($file+'='+(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash)
   }else{$rows+=($file+'=<absent>')}
  }
 }
 return ($rows -join [Environment]::NewLine)
}
$previousRoot=''
if($previousTask){
 $previousWorker=Get-PcControlWorkerPath -StateDir $StateDir -TaskName $TaskName
 if(-not $previousWorker){throw 'The previous task is not a verified Personal Commands task.'}
 $previousRoot=Split-Path (Split-Path $previousWorker -Parent) -Parent
 $previousSnapshot=Get-PcDeviceTaskSnapshot $TaskName
 $null=Assert-PcTaskSnapshot $previousSnapshot.definition $previousSnapshot.enabled $previousWorker
 $previousView=Get-PcConnectionView -StateDir $StateDir -WorkerPath $previousWorker
}
$keepDisconnected=(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')) -or ($previousTask -and -not $previousTask.Settings.Enabled)
$ownerControlsBefore=Pc-OwnerControlsDigest
$connectionStatus=Join-Path $StateDir 'connection-status.json'
$journal=Join-Path $StateDir 'installation.json'
function Pc-HashText([string]$Value){
 $hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
$replacementDefinitionSha=$null
function Write-InstallRecord([string]$Phase){
 $value=@{schemaVersion=1;phase=$Phase;installRoot=$InstallRoot;taskName=$TaskName;sourceCommit=$sourceMeta.sourceCommit;previousInstallRoot=$previousRoot;newTaskDefinitionSha256=$replacementDefinitionSha;at=[DateTime]::UtcNow.ToString('o')}
 $temporary=$journal+'.tmp';[IO.File]::WriteAllText($temporary,($value|ConvertTo-Json),(New-Object Text.UTF8Encoding($false)));Move-Item -LiteralPath $temporary -Destination $journal -Force
}
# The prior task is retained for manual crash recovery as well as catch rollback.
if($previousXml){[IO.File]::WriteAllText((Join-Path $StateDir 'task-before-install.xml'),$previousXml)}
Write-InstallRecord 'activating'
$newStartAttempted=$false
$oldRestartAttempted=$false
try {
 if($previousTask){
  $null=Assert-PcTaskSnapshot $previousSnapshot.definition $previousSnapshot.enabled $previousWorker
  Disable-ScheduledTask -TaskName $TaskName | Out-Null
  Stop-PcDeviceTaskAndWait -TaskName $TaskName
  $null=Assert-PcTaskSnapshot $previousSnapshot.definition $false $previousWorker
 }
 [IO.File]::WriteAllText($connectionStatus,'{"status":"installing"}')
 $taskXml=New-PcDeviceTaskXml -InstallRoot $InstallRoot -NodePath $nodePath -StateDir $StateDir -TaskName $TaskName
 if($keepDisconnected){$taskDocument=[xml]$taskXml;$taskDocument.Task.Settings.Enabled='false';$taskXml=$taskDocument.OuterXml}
 if($previousTask){$null=Assert-PcTaskSnapshot $previousSnapshot.definition $false $previousWorker}
 Register-ScheduledTask -TaskName $TaskName -Xml $taskXml -Force | Out-Null
 $replacementWorker=Join-Path $InstallRoot 'scripts\start-device.mjs'
 $replacementSnapshot=Get-PcDeviceTaskSnapshot $TaskName
 $null=Assert-PcTaskSnapshot $replacementSnapshot.definition (-not $keepDisconnected) $replacementWorker
 $planned=[xml]$taskXml
 $exec=$planned.SelectSingleNode("//*[local-name()='Actions']/*[local-name()='Exec']")
 $principal=$planned.SelectSingleNode("//*[local-name()='Principals']/*[local-name()='Principal']/*[local-name()='UserId']")
 $plannedCommand=if($exec){$exec.SelectSingleNode("*[local-name()='Command']")}else{$null}
 $plannedArguments=if($exec){$exec.SelectSingleNode("*[local-name()='Arguments']")}else{$null}
 $selected=Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
 if(-not $plannedCommand -or -not $plannedArguments -or -not $principal -or $selected.Actions[0].Execute -ine $plannedCommand.InnerText -or
    $selected.Actions[0].Arguments -cne $plannedArguments.InnerText -or [string]$selected.Actions[0].WorkingDirectory -ne '' -or
    $principal.InnerText -cne $ownerSid -or -not $selected.Settings.StartWhenAvailable -or
    [string]$selected.Settings.MultipleInstances -ne 'IgnoreNew'){throw 'The registered Personal Commands task differs from the verified release plan.'}
 $replacementDefinitionSha=Pc-HashText $replacementSnapshot.definition
 if(-not $keepDisconnected){$newStartAttempted=$true;Write-InstallRecord 'start_attempted';Start-ScheduledTask -TaskName $TaskName}
 $readyDeadline=[DateTime]::UtcNow.AddSeconds(30)
 $ready=$keepDisconnected;$connection=@{status='disconnected'}
 if(-not $keepDisconnected){
  do{
   Start-Sleep -Milliseconds 200
   $connection=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
   $ready=$connection.status -eq 'connected'
  }while(-not $ready -and [DateTime]::UtcNow -lt $readyDeadline)
 }
 if(-not $ready){throw 'The new worker did not reconnect with verified process identity before the startup deadline.'}
 Write-InstallRecord 'verified'
}catch{
 $activationError=$_.Exception.Message
 # Once a new task start was attempted it may have admitted work even when
 # its acknowledgment or heartbeat was lost. Preserve both task definitions
 # for the independent recovery watchdog; never start a second executor here.
 if($newStartAttempted){
  Write-InstallRecord 'recovery_required'
  throw ('New worker startup is unconfirmed. The prior task XML and installed code were retained for independent recovery. '+$activationError)
 }
 if(Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue){
  try{
   $current=Get-PcDeviceTaskSnapshot $TaskName
   if($replacementSnapshot -and $current.definition -ceq $replacementSnapshot.definition){
    $null=Assert-PcTaskSnapshot $replacementSnapshot.definition $current.enabled $replacementWorker
   }elseif($previousSnapshot -and $current.definition -ceq $previousSnapshot.definition){
    $null=Assert-PcTaskSnapshot $previousSnapshot.definition $current.enabled $previousWorker
   }else{throw 'The task changed; automatic restoration is unsafe.'}
   $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
   if($task.State -notin @('Ready','Disabled')){Stop-PcDeviceTaskAndWait -TaskName $TaskName}
  }
  catch{Write-InstallRecord 'prestart_recovery_required';throw ('Setup could not stop its task before restoration. The saved task-before-install.xml and code are retained. '+$activationError)}
 }
 if($previousXml){
  try{
   if((Pc-OwnerControlsDigest) -cne $ownerControlsBefore){throw 'Owner control state changed during setup.'}
   Register-ScheduledTask -TaskName $TaskName -Xml $previousXml -Force | Out-Null
   $null=Assert-PcTaskSnapshot $previousSnapshot.definition $previousSnapshot.enabled $previousWorker
   if(-not $keepDisconnected){
    if($previousView.status -ne 'connected' -or -not $previousView.processId -or -not $previousView.deviceId){throw 'The prior connection was not verified before setup.'}
    $restartedAt=[DateTime]::UtcNow
    $oldRestartAttempted=$true
    Start-ScheduledTask -TaskName $TaskName
    $restored=$false;$deadline=[DateTime]::UtcNow.AddSeconds(30)
    do{
     Start-Sleep -Milliseconds 200
     $null=Assert-PcTaskSnapshot $previousSnapshot.definition $true $previousWorker
     $view=Get-PcConnectionView -StateDir $StateDir -WorkerPath $previousWorker
     if($view.status -eq 'connected' -and $view.processId -ne $previousView.processId -and
        $view.deviceId -eq $previousView.deviceId -and $view.control.effectiveMode -eq $previousView.control.effectiveMode -and
        (ConvertTo-PcUtcTimestamp $view.updatedAt) -gt $restartedAt){$restored=$true;break}
    }while([DateTime]::UtcNow -lt $deadline)
    if(-not $restored){throw 'The prior connection did not return with a new verified worker.'}
   }
   Write-InstallRecord 'rolled_back'
  }catch{
   Write-InstallRecord $(if($oldRestartAttempted){'recovery_required'}else{'prestart_recovery_required'})
   throw ('The previous task definition was retained, but its connection was not verified. Recovery is required. '+$activationError)
  }
  throw ('The previous task and connection have been verified after restoration. '+$activationError)
 }
 Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
 Write-InstallRecord 'rolled_back'
 throw $activationError
}
if(-not $NoShortcut){
 try{New-PcControlShortcut -InstallRoot $InstallRoot -StateDir $StateDir -TaskName $TaskName -PreviousInstallRoot $previousRoot | Out-Null}
 catch{Write-Output 'Personal Commands installation is verified, but its shortcut could not be updated.'}
}
Write-Output "Personal Commands installed. Connection: $($connection.status). The browser may be closed. Desktop control requires an unlocked session."
}finally{if($mutexOwned){$installMutex.ReleaseMutex()};$installMutex.Dispose()}
