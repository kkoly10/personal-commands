param([string]$InstallRoot = "$env:USERPROFILE\PersonalCommands\agent",[string]$ConnectionFile)
$ErrorActionPreference = 'Stop'
$installMutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$mutexOwned=$false
try {
try{$mutexOwned=$installMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$mutexOwned=$true}
if(-not $mutexOwned){throw 'Personal Commands setup is already running. Let it finish before running another setup.'}
$sourceRoot = Split-Path $PSScriptRoot -Parent
$activationStarted=[DateTime]::UtcNow
$previousTask=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction SilentlyContinue
$previousXml=if($previousTask){Export-ScheduledTask -TaskName 'Personal Commands Device'}else{$null}
if (-not ($ConnectionFile -or (Test-Path -LiteralPath "$env:USERPROFILE\.personal-commands-device\connection.dpapi") -or (Test-Path -LiteralPath "$env:USERPROFILE\.personal-commands-device\cloud-connection.dpapi"))) { throw 'Pair this computer first.' }
if ((Test-Path -LiteralPath $InstallRoot) -and (Get-ChildItem -LiteralPath $InstallRoot -Force | Select-Object -First 1)) { throw 'Install directory already exists; use a new version directory and retain the old version for rollback.' }
New-Item -ItemType Directory -Path $InstallRoot -Force | Out-Null
foreach ($item in @('src','native','scripts','protocol','package.json','package-lock.json')) { Copy-Item -LiteralPath (Join-Path $sourceRoot $item) -Destination $InstallRoot -Recurse }
$nodePath = (Get-Command node.exe).Source
Push-Location $InstallRoot
try { & npm.cmd ci --ignore-scripts; if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' } } finally { Pop-Location }
if(Test-Path -LiteralPath (Join-Path $sourceRoot 'bin\windows\UtilityAgent.exe')) {
 Copy-Item -LiteralPath (Join-Path $sourceRoot 'bin') -Destination $InstallRoot -Recurse
} else {
 & (Join-Path $InstallRoot 'scripts\build-windows-native.ps1')
}
& $nodePath (Join-Path $InstallRoot 'scripts\preflight-windows-native.mjs') --record-manifest
if($LASTEXITCODE -ne 0){throw 'Windows could not start this release. The previous installed version remains active. See the native startup diagnostic above.'}
if($ConnectionFile){
 & $nodePath (Join-Path $InstallRoot 'scripts\enroll-cloud-device.mjs') $ConnectionFile
 if($LASTEXITCODE -ne 0){throw 'The connection did not complete. The previous installed version is still active.'}
}
# Switch only after the new release and its native provider are ready.
try {
Stop-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction SilentlyContinue
$connectionStatus=Join-Path $env:USERPROFILE '.personal-commands-device\connection-status.json'
[IO.File]::WriteAllText($connectionStatus,'{"status":"installing"}')
$taskName = 'Personal Commands Device'
$launchPath = Join-Path $InstallRoot 'native\windows\launch-device.ps1'
$taskArguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $launchPath + '" -NodePath "' + $nodePath + '" -WorkerPath "' + (Join-Path $InstallRoot 'scripts\start-device.mjs') + '"'
$taskAction = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument $taskArguments
$taskTrigger = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
$taskPrincipal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $taskTrigger -Principal $taskPrincipal -Settings $taskSettings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
$readyDeadline=[DateTime]::UtcNow.AddSeconds(30)
$ready=$false
do {
 Start-Sleep -Milliseconds 200
 try {
  $connection=Get-Content -LiteralPath $connectionStatus -Raw | ConvertFrom-Json
  if($connection.status -eq 'connected' -and $connection.processId){$workerProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$($connection.processId)";$ready=$workerProcess.CommandLine -and $workerProcess.CommandLine.IndexOf($InstallRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0}
 } catch { $connection=$null }
} while (-not $ready -and [DateTime]::UtcNow -lt $readyDeadline)
$startupError=Join-Path $env:USERPROFILE '.personal-commands-device\startup-error.json'
if(-not $ready -and (Test-Path -LiteralPath $startupError) -and (Get-Item -LiteralPath $startupError).LastWriteTimeUtc -ge $activationStarted){
 throw 'The new agent did not start; diagnostics are in the local connection folder.'
}
if(-not $ready){throw 'The new agent did not reconnect before the startup deadline.'}
} catch {
 $activationError=$_.Exception.Message
 Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if($previousXml){
  try {Register-ScheduledTask -TaskName $taskName -Xml $previousXml -Force | Out-Null;Start-ScheduledTask -TaskName $taskName}
  catch {throw ('Setup failed and automatic restoration also failed. Open the local connection folder for diagnostics. '+$activationError)}
  throw ('The previous installed version has been restored. '+$activationError)
 }
 Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
 throw $activationError
}
# Packaged desktop clients can virtualize AppData writes. Install into the
# real user home and put the control shortcut on the shared Desktop instead.
$shortcutPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Personal Commands.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
$shortcut.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$shortcut.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $InstallRoot 'scripts\device-control.ps1') + '"'
$shortcut.WorkingDirectory = $InstallRoot
$shortcut.Save()
Write-Output "Personal Commands installed. Connection: $($connection.status). Reconnect is automatic; desktop control requires an unlocked session."
} finally {if($mutexOwned){$installMutex.ReleaseMutex()};$installMutex.Dispose()}
