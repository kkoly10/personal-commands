param([ValidateSet('launch','run','status')][string]$Action='launch',[string]$SourceCommit,[ValidateSet('preserve','DesktopAgent','all')][string]$NativeComponent='preserve',[switch]$InstallDependencies)
$ErrorActionPreference='Stop'
$sourceRoot=Split-Path $PSScriptRoot -Parent
$repo=Split-Path $sourceRoot -Parent
if(-not $SourceCommit){$SourceCommit=(git -C $repo rev-parse HEAD).Trim()}
if($SourceCommit -notmatch '^[a-f0-9]{40}$'){throw 'SOURCE_CHECKPOINT_REQUIRED'}
$taskName='PersonalCommands.PrivateUpdate.'+$SourceCommit.Substring(0,12)
$records=Join-Path $env:USERPROFILE '.personal-commands-device\updates'
$statusPath=Join-Path $records ($SourceCommit+'.json')
$logPath=Join-Path $records ($SourceCommit+'.log')
$candidate=Join-Path $env:USERPROFILE ('PersonalCommands\releases\'+$SourceCommit.Substring(0,12)+'-private\agent')
function Save-UpdateStatus([string]$Phase,[string]$Reason=''){
 $value=@{schemaVersion=1;phase=$Phase;sourceCommit=$SourceCommit;installRoot=$candidate;taskName=$taskName;nativeComponent=$NativeComponent;installDependencies=[bool]$InstallDependencies;at=[DateTime]::UtcNow.ToString('o');reason=$Reason}
 $temp=$statusPath+'.tmp-'+[Guid]::NewGuid().ToString()
 [IO.File]::WriteAllText($temp,($value|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 Move-Item -LiteralPath $temp -Destination $statusPath -Force
}
if($Action -eq 'status'){Get-Content -LiteralPath $statusPath -Raw -Encoding UTF8;return}
New-Item -ItemType Directory -Path $records -Force | Out-Null
if($Action -eq 'launch'){
 if((git -C $repo rev-parse HEAD).Trim() -ne $SourceCommit -or (git -C $repo status --porcelain)){throw 'SOURCE_CHECKPOINT_CHANGED'}
 if(Test-Path -LiteralPath $statusPath){$existing=Get-Content -LiteralPath $statusPath -Raw -Encoding UTF8|ConvertFrom-Json;if(($existing.nativeComponent -and $existing.nativeComponent -ne $NativeComponent) -or (-not $existing.nativeComponent -and $NativeComponent -ne 'preserve') -or ([bool]$existing.installDependencies -ne [bool]$InstallDependencies)){throw 'UPDATE_COMPOSITION_CHANGED'};Get-Content -LiteralPath $statusPath -Raw -Encoding UTF8;return}
 if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'UPDATE_TASK_ALREADY_EXISTS'}
 if(Test-Path -LiteralPath $candidate){throw 'UPDATE_CANDIDATE_ALREADY_EXISTS'}
 # A separate, on-demand scheduler job survives retirement of the old agent's
 # process tree. It uses the same logged-in user, no elevation or password.
 $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 $arguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Action run -SourceCommit '+$SourceCommit+' -NativeComponent '+$NativeComponent
 if($InstallDependencies){$arguments+=' -InstallDependencies'}
 $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value) -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 Save-UpdateStatus 'launching'
 try{
  Register-ScheduledTask -TaskName $taskName -Action (New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $sourceRoot) -Principal $principal -Settings $settings | Out-Null
  Start-ScheduledTask -TaskName $taskName
 }catch{Save-UpdateStatus 'failed' 'UPDATE_LAUNCH_FAILED';throw}
 Get-Content -LiteralPath $statusPath -Raw -Encoding UTF8;return
}
try{
 if((git -C $repo rev-parse HEAD).Trim() -ne $SourceCommit -or (git -C $repo status --porcelain)){throw 'SOURCE_CHECKPOINT_CHANGED'}
 $state=Join-Path $env:USERPROFILE '.personal-commands-device\runtime'
 if((Test-Path -LiteralPath (Join-Path $state 'KILL_SWITCH')) -or (Test-Path -LiteralPath (Join-Path $state 'PRIVATE_HUMAN'))){throw 'OWNER_STOP_OR_PRIVACY_ACTIVE'}
 Save-UpdateStatus 'applying'
 $installOptions=@{InstallRoot=$candidate}
 if($InstallDependencies){$installOptions.InstallDependencies=$true}
 if($NativeComponent -eq 'all'){$installOptions.NativeComponents=@('DesktopAgent','ProcessHost','UtilityAgent')}
 elseif($NativeComponent -ne 'preserve'){$installOptions.NativeComponents=@($NativeComponent)}
 $result=& (Join-Path $PSScriptRoot 'install-windows-runtime-overlay.ps1') @installOptions
 [IO.File]::WriteAllText($logPath,($result|Out-String),(New-Object Text.UTF8Encoding($false)))
 Save-UpdateStatus 'verified'
}catch{
 [IO.File]::WriteAllText($logPath,[string]$_,(New-Object Text.UTF8Encoding($false)))
 Save-UpdateStatus 'failed' 'PRIVATE_UPDATE_FAILED'
 exit 1
}finally{
 # This is a disposable update job, not an additional service/update daemon.
 Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
}
