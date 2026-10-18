param([string]$InstallRoot = "$env:USERPROFILE\PersonalCommands\agent")
$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path $PSScriptRoot -Parent
if (-not ((Test-Path -LiteralPath "$env:USERPROFILE\.personal-commands-device\connection.dpapi") -or (Test-Path -LiteralPath "$env:USERPROFILE\.personal-commands-device\cloud-connection.dpapi"))) { throw 'Pair this computer first.' }
if ((Test-Path -LiteralPath $InstallRoot) -and (Get-ChildItem -LiteralPath $InstallRoot -Force | Select-Object -First 1)) { throw 'Install directory already exists; use a new version directory and retain the old version for rollback.' }
New-Item -ItemType Directory -Path $InstallRoot -Force | Out-Null
foreach ($item in @('src','native','scripts','protocol','package.json','package-lock.json')) { Copy-Item -LiteralPath (Join-Path $sourceRoot $item) -Destination $InstallRoot -Recurse }
$nodePath = (Get-Command node.exe).Source
Push-Location $InstallRoot
try { & npm.cmd ci --ignore-scripts; if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' } } finally { Pop-Location }
& (Join-Path $InstallRoot 'scripts\build-windows-native.ps1')
# Switch only after the new release and its native provider are ready.
Stop-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction SilentlyContinue
$taskName = 'Personal Commands Device'
$launchPath = Join-Path $InstallRoot 'native\windows\launch-device.ps1'
$taskArguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $launchPath + '" -NodePath "' + $nodePath + '" -WorkerPath "' + (Join-Path $InstallRoot 'scripts\start-device.mjs') + '"'
$taskAction = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument $taskArguments
$taskTrigger = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
$taskPrincipal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $taskTrigger -Principal $taskPrincipal -Settings $taskSettings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
# Packaged desktop clients can virtualize AppData writes. Install into the
# real user home and put the control shortcut on the shared Desktop instead.
$shortcutPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Personal Commands.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
$shortcut.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$shortcut.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $InstallRoot 'scripts\device-control.ps1') + '"'
$shortcut.WorkingDirectory = $InstallRoot
$shortcut.Save()
Write-Output 'Personal Commands installed for this signed-in Windows user. Reconnect is automatic; screen access requires an unlocked session.'
