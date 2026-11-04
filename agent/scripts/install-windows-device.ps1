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
 param([object[]]$Lines,[string]$NodePath,[string]$EnrollmentScript)
 foreach($line in $Lines){
  try{$receipt=ConvertFrom-Json -InputObject ([string]$line) -ErrorAction Stop}catch{continue}
  if($receipt.enrollmentConfirmed -eq $true -and $receipt.invitationRetryAllowed -eq $false -and [string]$receipt.deviceId -match '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'){
   $resume="& '"+$NodePath.Replace("'","''")+"' '"+$EnrollmentScript.Replace("'","''")+"' --resume-fleet-bootstrap"
   return ('Pairing is saved for device '+[string]$receipt.deviceId+'. Fleet updater setup did not complete. Do not choose another connection file or consume another invitation. Resume the saved setup with: '+$resume+'. The previous task is unchanged.')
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
 if($enrollmentAttempt.LaunchFailed -or $enrollmentExit -ne 0 -or $null -eq $enrollmentExit){throw (Get-PcEnrollmentFailureMessage -Lines $enrollmentLines -NodePath $nodePath -EnrollmentScript $enrollmentScript)}
}elseif(Test-Path -LiteralPath (Join-Path $StateDir 'cloud-connection.dpapi')){
 $checked=Invoke-PcNativeCommand -Executable $nodePath -Arguments @((Join-Path $InstallRoot 'scripts\enroll-cloud-device.mjs'),'--check')
 if($checked.ExitCode -ne 0){throw 'Saved connection could not be read. The previous task is unchanged; inspect local connection diagnostics.'}
}
$activationStarted=[DateTime]::UtcNow
$previousTask=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
$previousXml=if($previousTask){Export-ScheduledTask -TaskName $TaskName}else{$null}
$previousRoot=''
if($previousTask){$previousWorker=[regex]::Match($previousTask.Actions[0].Arguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"').Groups[1].Value;if($previousWorker){$previousRoot=Split-Path (Split-Path $previousWorker -Parent) -Parent}}
$keepDisconnected=(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')) -or ($previousTask -and -not $previousTask.Settings.Enabled)
$connectionStatus=Join-Path $StateDir 'connection-status.json'
$journal=Join-Path $StateDir 'installation.json'
function Write-InstallRecord([string]$Phase){
 $value=@{schemaVersion=1;phase=$Phase;installRoot=$InstallRoot;taskName=$TaskName;sourceCommit=$sourceMeta.sourceCommit;previousInstallRoot=$previousRoot;at=[DateTime]::UtcNow.ToString('o')}
 $temporary=$journal+'.tmp';[IO.File]::WriteAllText($temporary,($value|ConvertTo-Json),(New-Object Text.UTF8Encoding($false)));Move-Item -LiteralPath $temporary -Destination $journal -Force
}
# The prior task is retained for manual crash recovery as well as catch rollback.
if($previousXml){[IO.File]::WriteAllText((Join-Path $StateDir 'task-before-install.xml'),$previousXml)}
Write-InstallRecord 'activating'
try {
 if($previousTask){Disable-ScheduledTask -TaskName $TaskName | Out-Null;Stop-PcDeviceTaskAndWait -TaskName $TaskName}
 [IO.File]::WriteAllText($connectionStatus,'{"status":"installing"}')
 $taskXml=New-PcDeviceTaskXml -InstallRoot $InstallRoot -NodePath $nodePath -StateDir $StateDir -TaskName $TaskName
 if($keepDisconnected){$taskDocument=[xml]$taskXml;$taskDocument.Task.Settings.Enabled='false';$taskXml=$taskDocument.OuterXml}
 Register-ScheduledTask -TaskName $TaskName -Xml $taskXml -Force | Out-Null
 if(-not $keepDisconnected){Start-ScheduledTask -TaskName $TaskName}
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
 if(Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue){
  try{Stop-PcDeviceTaskAndWait -TaskName $TaskName}
  catch{Write-InstallRecord 'recovery_required';throw ('Setup could not stop its task before restoration. The saved task-before-install.xml and code are retained. '+$activationError)}
 }
 if($previousXml){
  try{Register-ScheduledTask -TaskName $TaskName -Xml $previousXml -Force | Out-Null;if(-not $keepDisconnected){Start-ScheduledTask -TaskName $TaskName};Write-InstallRecord 'rolled_back'}
  catch{Write-InstallRecord 'recovery_required';throw ('Setup and automatic task restoration failed. Inspect the saved task-before-install.xml. '+$activationError)}
  throw ('The previous task has been restored. '+$activationError)
 }
 Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
 Write-InstallRecord 'rolled_back'
 throw $activationError
}
if(-not $NoShortcut){
 New-PcControlShortcut -InstallRoot $InstallRoot -StateDir $StateDir -TaskName $TaskName -PreviousInstallRoot $previousRoot | Out-Null
}
Write-Output "Personal Commands installed. Connection: $($connection.status). The browser may be closed. Desktop control requires an unlocked session."
}finally{if($mutexOwned){$installMutex.ReleaseMutex()};$installMutex.Dispose()}
