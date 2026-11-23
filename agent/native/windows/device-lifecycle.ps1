# Shared by setup, the supervisor and the local connection panel. No credentials
# or command payloads belong in these diagnostics.
function Get-PcDeviceStateDir {
 if($env:PC_DEVICE_STATE){return [IO.Path]::GetFullPath($env:PC_DEVICE_STATE)}
 return (Join-Path $env:USERPROFILE '.personal-commands-device')
}
function New-PcControlShortcut([string]$InstallRoot,[string]$StateDir=(Get-PcDeviceStateDir),[string]$TaskName='Personal Commands Device',[string]$Desktop=([Environment]::GetFolderPath('Desktop')),[string]$PreviousInstallRoot='') {
 # The web app owns Personal Commands.lnk. Native controls use their own name;
 # only a shortcut to an exact current/previous native target may be updated.
 $shell=New-Object -ComObject WScript.Shell
 $exe="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
 $control=Join-Path $InstallRoot 'scripts\device-control.ps1'
 $expected=@($control)
 if($PreviousInstallRoot){$expected+=Join-Path $PreviousInstallRoot 'scripts\device-control.ps1'}
 function Test-OwnedControlShortcut([string]$Path){
  if(-not (Test-Path -LiteralPath $Path)){return $false}
  try{
   $item=Get-Item -LiteralPath $Path -Force
   if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $false}
   $link=$shell.CreateShortcut($Path)
   $target=[regex]::Match($link.Arguments,'(?:^|\s)-File "([^"]+)"').Groups[1].Value
   return ($link.TargetPath -ieq $exe -and $target -and @($expected|Where-Object {$_ -ieq $target}).Count -gt 0)
  }catch{return $false}
 }
 function Write-ControlShortcut([string]$Path){
  $link=$shell.CreateShortcut($Path);$link.TargetPath=$exe
  $link.Arguments='-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$control+'" -StateDir "'+$StateDir+'" -TaskName "'+$TaskName+'"'
  $link.WorkingDirectory=$InstallRoot;$link.Save()
 }
 $path=Join-Path $Desktop 'Personal Commands Control.lnk'
 if((Test-Path -LiteralPath $path) -and -not (Test-OwnedControlShortcut $path)){
  # Preserve even a foreign shortcut that happens to use the Control label.
  $path=Join-Path $Desktop ('Personal Commands Control '+[Guid]::NewGuid().ToString('N')+'.lnk')
 }
 Write-ControlShortcut $path
 $legacy=Join-Path $Desktop 'Personal Commands.lnk';$legacyUpdated=$false
 if(Test-OwnedControlShortcut $legacy){Write-ControlShortcut $legacy;$legacyUpdated=$true}
 return @{created=$true;path=$path;legacyNativeUpdated=$legacyUpdated}
}
function Write-PcSupervisorEvent([string]$StateDir,[string]$Event,[hashtable]$Details=@{}) {
 try {
  $log=Join-Path $StateDir 'supervisor-events.jsonl'
  if((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 262144){Move-Item -LiteralPath $log -Destination ($log+'.1') -Force}
  $row=@{at=[DateTime]::UtcNow.ToString('o');event=$Event;supervisorPid=$PID}
  foreach($key in $Details.Keys){$row[$key]=$Details[$key]}
  [IO.File]::AppendAllText($log,(($row|ConvertTo-Json -Compress)+[Environment]::NewLine),(New-Object Text.UTF8Encoding($false)))
 }catch{} # A full disk must not disable recovery.
}
function Read-PcConnectionStatus([string]$StateDir) {
 try{return (Get-Content -LiteralPath (Join-Path $StateDir 'connection-status.json') -Raw -ErrorAction Stop|ConvertFrom-Json -ErrorAction Stop)}catch{return $null}
}
function ConvertTo-PcUtcTimestamp($Value) {
 # PS 5 returns ISO JSON timestamps as strings; PS 7 can return DateTime.
 # Parsing DateTime again via its culture-formatted string discards its Kind.
 if($Value -is [DateTimeOffset]){return $Value.UtcDateTime}
 if($Value -is [DateTime]){return $Value.ToUniversalTime()}
 return [DateTimeOffset]::Parse([string]$Value,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::AssumeUniversal).UtcDateTime
}
function Get-PcReleaseChannelSha256([string]$StateDir) {
 $stream=$null;$hasher=$null
 try {
  $file=Get-Item -LiteralPath (Join-Path $StateDir 'release-channel.json') -Force -ErrorAction Stop
  if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -lt 1 -or $file.Length -gt 262144){return $null}
  $stream=[IO.File]::Open($file.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::Read -bor [IO.FileShare]::Delete))
  if($stream.Length -ne $file.Length){return $null}
  $hasher=[Security.Cryptography.SHA256]::Create()
  return [BitConverter]::ToString($hasher.ComputeHash($stream)).Replace('-','').ToLowerInvariant()
 }catch{return $null}finally{
  if($hasher){$hasher.Dispose()}
  if($stream){$stream.Dispose()}
 }
}
function Get-PcConnectionDrainRequest([string]$StateDir) {
 try {
  $file=Get-Item -LiteralPath (Join-Path $StateDir 'CONNECTION_DRAIN') -Force -ErrorAction Stop
  if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -lt 1 -or $file.Length -gt 1024){return $null}
  $value=Get-Content -LiteralPath $file.FullName -Raw -ErrorAction Stop|ConvertFrom-Json -ErrorAction Stop
  if((@($value.PSObject.Properties.Name|Sort-Object) -join ',') -cne 'ownerPid,requestId,startedUtcTicks,version' -or
    $value.version -isnot [int] -and $value.version -isnot [long] -or $value.version -ne 1 -or
    $value.ownerPid -isnot [int] -and $value.ownerPid -isnot [long] -or $value.ownerPid -le 0 -or
    $value.requestId -isnot [string] -or $value.requestId -cnotmatch '^[a-f0-9]{32}$' -or
    $value.startedUtcTicks -isnot [string] -or $value.startedUtcTicks -cnotmatch '^[0-9]{18}$'){return $null}
  $owner=Get-Process -Id $value.ownerPid -ErrorAction Stop
  if(!$owner.HasExited -and $owner.StartTime.ToUniversalTime().Ticks.ToString() -ceq $value.startedUtcTicks){return $value}
 }catch{}
 return $null
}
function Get-PcWorkerCustodyRecovery([string]$StateDir) {
 try {
  $file=Get-Item -LiteralPath (Join-Path $StateDir 'worker-custody-recovery.json') -Force -ErrorAction Stop
  if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.Length -lt 1 -or $file.Length -gt 2048){return $null}
  $value=Get-Content -LiteralPath $file.FullName -Raw -ErrorAction Stop|ConvertFrom-Json -ErrorAction Stop
  if((@($value.PSObject.Properties.Name|Sort-Object) -join ',') -cne 'at,code,releaseChannelSha256,version,workerPid' -or
    $value.version -isnot [int] -and $value.version -isnot [long] -or $value.version -ne 1 -or
    $value.code -isnot [string] -or $value.code -cne 'UPDATE_CHANNEL_RECOVERY_REQUIRED' -or
    $value.releaseChannelSha256 -isnot [string] -or
    $value.releaseChannelSha256 -cnotmatch '^[a-f0-9]{64}$' -or
    $value.workerPid -isnot [int] -and $value.workerPid -isnot [long] -or $value.workerPid -le 0){return $null}
  $at=ConvertTo-PcUtcTimestamp $value.at
  if($at -gt [DateTime]::UtcNow.AddSeconds(30) -or $value.releaseChannelSha256 -cne (Get-PcReleaseChannelSha256 $StateDir)){return $null}
  return @{at=$at;code=$value.code;workerPid=$value.workerPid;releaseChannelSha256=$value.releaseChannelSha256}
 }catch{return $null}
}
function Get-PcStartupFailure([string]$StateDir) {
 # Fixed first-party metadata only; never display helper stderr or enrollment.
 try {
  $file=Join-Path $StateDir 'startup-error.json';$item=Get-Item -LiteralPath $file -Force -ErrorAction Stop
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -gt 8192){return $null}
  $value=Get-Content -LiteralPath $file -Raw -ErrorAction Stop|ConvertFrom-Json -ErrorAction Stop
  $at=ConvertTo-PcUtcTimestamp $value.at
  if($value.phase -ne 'startup_or_worker' -or $value.processId -isnot [int] -and $value.processId -isnot [long] -or $value.processId -le 0){return $null}
  $known=@('DEVICE_STARTUP_FAILED','ERR_MODULE_NOT_FOUND','ERR_DLOPEN_FAILED','DEVICE_AUTHORITY_BUSY','DEVICE_AUTHORITY_UNAVAILABLE','DEVICE_AUTHENTICATION_REQUIRED','DEVICE_SESSION_SUPERSEDED','CONFIG_INVALID','CONFIG_REQUIRED','EACCES','EPERM','ENOENT','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','WINDOWS_HELPER_FAILED','WINDOWS_HELPER_TIMEOUT','WINDOWS_DESKTOP_UNAVAILABLE','SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID','UPDATE_CHANNEL_RECOVERY_REQUIRED')
  $code=if($value.code -is [string] -and $known -ccontains $value.code){$value.code}else{'UNCLASSIFIED_FAILURE'}
  $failure=@{at=$at;code=$code;processId=$value.processId;drainRequestBasename=$null;releaseChannelSha256=$null}
  if($code -eq 'UPDATE_CHANNEL_RECOVERY_REQUIRED'){
   $basename=$value.PSObject.Properties['drainRequestBasename'];$digest=$value.PSObject.Properties['releaseChannelSha256']
   if($basename -and $basename.Value -is [string] -and $basename.Value -cmatch '^\.worker-drain-[a-f0-9]{32}$' -and
      $digest -and $digest.Value -is [string] -and $digest.Value -cmatch '^[a-f0-9]{64}$'){
    $failure.drainRequestBasename=$basename.Value;$failure.releaseChannelSha256=$digest.Value
   }
  }
  return $failure
 }catch{return $null}
}
function Get-PcConnectionView([string]$StateDir,[string]$WorkerPath) {
 if(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')){
  $status='disconnecting'
  try{if(!(Test-PcDeviceSupervisorRunning $StateDir)){$status='disconnected'}}catch{}
  return @{status=$status;reason='Selected locally';updatedAt=$null;deviceId=$null}
 }
 if(Get-PcConnectionDrainRequest $StateDir){return @{status='disconnecting';reason='Reconnect requested';updatedAt=$null;deviceId=$null}}
 $state=Read-PcConnectionStatus $StateDir
 $updatedAt=if($state){$state.updatedAt}else{$null}
 $deviceId=if($state){$state.deviceId}else{$null}
 $repair=Get-PcWorkerCustodyRecovery $StateDir
 if($repair){return @{status='recovery_required';reason=$repair.code;updatedAt=$repair.at;deviceId=$deviceId}}
 $offline=@{status='offline';reason='No current worker heartbeat';updatedAt=$updatedAt;deviceId=$deviceId}
 if($null -eq $state){return $offline}
 if($state.status -in @('revoked_or_invalid','replaced')){return @{status=$state.status;reason='Reconnect or pair this device again';updatedAt=$state.updatedAt;deviceId=$state.deviceId}}
 try {
  $updated=ConvertTo-PcUtcTimestamp $state.updatedAt;$age=([DateTime]::UtcNow-$updated).TotalSeconds
  if($age -gt 120 -or $age -lt -30 -or -not $state.processId -or -not $WorkerPath){return $offline}
  $worker=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$state.processId) -ErrorAction Stop
  if(-not $worker.CommandLine -or $worker.CommandLine.IndexOf(('"'+[IO.Path]::GetFullPath($WorkerPath)+'"'),[StringComparison]::OrdinalIgnoreCase) -lt 0 -or $worker.CreationDate.ToUniversalTime() -gt $updated){return $offline}
  return @{status=$state.status;reason=$state.reasonCode;updatedAt=$state.updatedAt;deviceId=$state.deviceId;processId=$state.processId;control=$state.control;supervisor=$state.supervisor}
 }catch{return $offline}
}
function Get-PcControlWorkerPath([string]$StateDir,[string]$TaskName='Personal Commands Device') {
 # An already-open panel can outlive a release selection. Bind observation to
 # the actual selected first-party task, never to the panel's old script path.
 try {
  $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
  if(@($task.Actions).Count -ne 1){return $null}
  $action=$task.Actions[0];$exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  if($action.Execute -ine $exe){return $null}
  $fields=@{}
  foreach($name in @('File','WorkerPath','StateDir')){
   $pcFieldMatches=[regex]::Matches($action.Arguments,('(?:^|\s)-'+$name+' "([^"]+)"(?=\s|$)'),[Text.RegularExpressions.RegexOptions]::IgnoreCase)
   if($pcFieldMatches.Count -ne 1){return $null}
   $value=$pcFieldMatches[0].Groups[1].Value
   if(-not [IO.Path]::IsPathRooted($value)){return $null}
   $fields[$name]=[IO.Path]::GetFullPath($value)
  }
  if($fields.StateDir -ine [IO.Path]::GetFullPath($StateDir) -or [IO.Path]::GetFileName($fields.WorkerPath) -ine 'start-device.mjs'){return $null}
  $scripts=Split-Path $fields.WorkerPath -Parent
  if((Split-Path $scripts -Leaf) -ine 'scripts'){return $null}
  $root=Split-Path $scripts -Parent
  if($fields.File -ine (Join-Path $root 'native\windows\launch-device.ps1')){return $null}
  return $fields.WorkerPath
 }catch{return $null}
}
function Stop-PcDeviceTaskAndWait([string]$TaskName,[ValidateRange(1,30000)][int]$TimeoutMs=10000) {
 # Task Scheduler's stop request is asynchronous. IgnoreNew may silently drop
 # an immediate start while the prior supervisor is still stopping.
 Stop-ScheduledTask -TaskName $TaskName -ErrorAction Stop
 $clock=[Diagnostics.Stopwatch]::StartNew()
 do {
  $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
  if($task.State -in @('Ready','Disabled')){return}
  if($clock.ElapsedMilliseconds -ge $TimeoutMs){throw 'The previous Personal Commands task has not stopped. No replacement was started. Retry after it finishes.'}
  Start-Sleep -Milliseconds 50
 }while($true)
}
function Get-PcDeviceSupervisorMutexName([string]$StateDir) {
 $dir=[IO.Path]::GetFullPath($StateDir)
 $hasher=[Security.Cryptography.SHA256]::Create()
 try{$stateHash=([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($dir.ToLowerInvariant())))).Replace('-','')}finally{$hasher.Dispose()}
 return ('Global\PersonalCommands.Device.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value+'.'+$stateHash)
}
function Test-PcDeviceSupervisorRunning([string]$StateDir) {
 try{$mutex=[Threading.Mutex]::OpenExisting((Get-PcDeviceSupervisorMutexName $StateDir))}
 catch [Threading.WaitHandleCannotBeOpenedException]{return $false}
 try {
  try{$available=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$available=$true}
  if($available){$mutex.ReleaseMutex()}
  return !$available
 }finally{$mutex.Dispose()}
}
function Wait-PcDeviceTaskDrain([string]$TaskName,[string]$StateDir,[ValidateRange(1,30000)][int]$TimeoutMs=30000) {
 $clock=[Diagnostics.Stopwatch]::StartNew()
 do {
  $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
  if($task.State -in @('Ready','Disabled') -and !(Test-PcDeviceSupervisorRunning $StateDir)){return}
  if($clock.ElapsedMilliseconds -ge $TimeoutMs){throw 'Personal Commands is still stopping. The connection remains paused while the worker finishes.'}
  Start-Sleep -Milliseconds 50
 }while($true)
}
function Get-PcDeviceTaskSnapshot([string]$TaskName) {
 $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
 if($task.Settings.Enabled -isnot [bool]){throw 'The task enabled state could not be read. No connection action was performed.'}
 $document=[xml](Export-ScheduledTask -TaskName $TaskName -ErrorAction Stop)
 # Compare the actual definition while ignoring only the flag changed by this
 # transaction. Preserve a concurrently replaced task instead of enabling it.
 $settings=$document.DocumentElement.SelectSingleNode("*[local-name()='Settings']")
 if(-not $settings){$settings=$document.CreateElement('Settings',$document.DocumentElement.NamespaceURI);[void]$document.DocumentElement.AppendChild($settings)}
 # Task Scheduler omits the default true value and can place an explicit flag
 # elsewhere when disabled. Remove only that flag from the comparison rather
 # than treating its serializer's child ordering as a replacement task.
 foreach($enabled in @($settings.SelectNodes("*[local-name()='Enabled']"))){[void]$settings.RemoveChild($enabled)}
 return @{enabled=$task.Settings.Enabled;definition=$document.OuterXml}
}
function Set-PcConnectionAction([ValidateSet('Reconnect','Disconnect')][string]$Action,[string]$StateDir=(Get-PcDeviceStateDir),[string]$TaskName='Personal Commands Device') {
 $controlMutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
 $owned=$false
 try {
  try{$owned=$controlMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
  if(-not $owned){throw 'Personal Commands setup or connection control is busy. Try again when it finishes.'}
  New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
  $marker=Join-Path $StateDir 'CONNECTION_PAUSED'
  if($Action -eq 'Disconnect' -and !(Test-Path -LiteralPath $marker)){[IO.File]::WriteAllText($marker,'Selected locally by owner')}
  if($Action -eq 'Reconnect' -and (Get-PcWorkerCustodyRecovery $StateDir)){throw 'This device requires signed recovery before it can reconnect.'}
  $before=Get-PcDeviceTaskSnapshot $TaskName
  $disableAttempted=$false;$startAttempted=$false;$drained=$false
  $drainFile=Join-Path $StateDir 'CONNECTION_DRAIN'
  $drainText=$null
  try {
   if($Action -eq 'Reconnect'){
    if(Get-PcConnectionDrainRequest $StateDir){throw 'Another Personal Commands reconnect is still finishing.'}
    $prior=Get-Item -LiteralPath $drainFile -Force -ErrorAction SilentlyContinue
    if($prior -and ($prior.PSIsContainer -or ($prior.Attributes -band [IO.FileAttributes]::ReparsePoint))){throw 'The previous connection drain request is not a regular file.'}
    $drainText=@{version=1;ownerPid=$PID;startedUtcTicks=(Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks.ToString();requestId=[Guid]::NewGuid().ToString('N')}|ConvertTo-Json -Compress
    [IO.File]::WriteAllText($drainFile,$drainText)
   }
   # Block new launches first. Let the native supervisor drain its worker
   # before Task Scheduler changes the state of the owned task.
   Wait-PcDeviceTaskDrain -TaskName $TaskName -StateDir $StateDir
   $drained=$true
   if($Action -eq 'Reconnect' -and (Get-PcWorkerCustodyRecovery $StateDir)){throw 'This device requires signed recovery before it can reconnect.'}
   if((Get-PcDeviceTaskSnapshot $TaskName).definition -cne $before.definition){throw 'The task definition changed during connection control; its new definition was preserved.'}
   $disableAttempted=$true
   Disable-ScheduledTask -TaskName $TaskName -ErrorAction Stop | Out-Null
   if($Action -eq 'Reconnect'){
    # Preserve the old telemetry before resetting terminal connection status.
    # A failed/lost start acknowledgement must not erase the failure evidence
    # or overwrite a new worker's status. No encrypted connection is touched.
    $status=Join-Path $StateDir 'connection-status.json'
    if(Test-Path -LiteralPath $status){
     $item=Get-Item -LiteralPath $status -Force -ErrorAction Stop
     if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Connection status is not a regular file; it was preserved.'}
     Move-Item -LiteralPath $status -Destination (Join-Path $StateDir ('connection-status.before-reconnect-'+[Guid]::NewGuid().ToString('N')+'.json')) -ErrorAction Stop
    }
    Enable-ScheduledTask -TaskName $TaskName -ErrorAction Stop | Out-Null
    if([IO.File]::ReadAllText($drainFile) -cne $drainText){throw 'The connection drain request changed during reconnect.'}
    if(Test-Path -LiteralPath $marker){Remove-Item -LiteralPath $marker -Force -ErrorAction Stop}
    Remove-Item -LiteralPath $drainFile -ErrorAction Stop
    $drainText=$null
    $startAttempted=$true
    Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
    # A sidecar disabled by an installer while the primary task was paused
    # resumes only when the owner explicitly reconnects this same task.
    try{Resume-PcMeshKvmAfterReconnect -StateDir $StateDir -PrimaryTaskName $TaskName}
    catch{Write-Warning ('Primary reconnect started; Mesh screen control remains suspended: '+$_.Exception.Message)}
   }
  } catch {
   $originalError=$_;$restorationFailure=$null
   # Disconnect remains deliberate. A start attempt may already have run, so
   # never repeat it or roll a new worker's state back after an uncertain ACK.
   if($Action -eq 'Reconnect' -and $drained -and -not $startAttempted){
    try {
     $current=Get-PcDeviceTaskSnapshot $TaskName
     if($current.definition -cne $before.definition){throw 'The task definition changed during reconnect; its new definition was preserved.'}
     if($disableAttempted -and $current.enabled -ne $before.enabled){
      if($before.enabled){Enable-ScheduledTask -TaskName $TaskName -ErrorAction Stop|Out-Null}else{Disable-ScheduledTask -TaskName $TaskName -ErrorAction Stop|Out-Null}
      $restored=Get-PcDeviceTaskSnapshot $TaskName
      if($restored.definition -cne $before.definition -or $restored.enabled -ne $before.enabled){throw 'The previous task enabled state could not be verified.'}
     }
    }catch{$restorationFailure=$_.Exception.Message}
   }
   if($restorationFailure){throw ($originalError.Exception.Message+' Recovery also failed: '+$restorationFailure)}
   throw $originalError
  }finally{
   if($drainText){
    try {
     $request=Get-Item -LiteralPath $drainFile -Force -ErrorAction Stop
     if(!$request.PSIsContainer -and !($request.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
       $request.Length -le 1024 -and [IO.File]::ReadAllText($drainFile) -ceq $drainText){Remove-Item -LiteralPath $drainFile -ErrorAction Stop}
    }catch{}
   }
  }
 }finally{if($owned){$controlMutex.ReleaseMutex()};$controlMutex.Dispose()}
}
function New-PcDeviceTaskXml([string]$InstallRoot,[string]$NodePath,[string]$StateDir=(Get-PcDeviceStateDir),[string]$UserId=([Security.Principal.WindowsIdentity]::GetCurrent().User.Value),[string]$TaskName='Personal Commands Device',[string]$StartBoundary=([DateTime]::Now.AddSeconds(15).ToString('s'))) {
 $launch=Join-Path $InstallRoot 'native\windows\launch-device.ps1'
 $worker=Join-Path $InstallRoot 'scripts\start-device.mjs'
 $arguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$launch+'" -NodePath "'+$NodePath+'" -WorkerPath "'+$worker+'" -StateDir "'+$StateDir+'"'
 $exe=[Security.SecurityElement]::Escape("$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe")
 $argsXml=[Security.SecurityElement]::Escape($arguments);$sid=[Security.SecurityElement]::Escape($UserId);$uri=[Security.SecurityElement]::Escape('\'+$TaskName)
 # Independent timer covers a dead launcher, clean termination, or missed logon.
 # No Duration/EndBoundary: recovery does not silently expire. No WakeToRun:
 # this reconnects an awake signed-in PC; it never wakes or signs into Windows.
 return @"
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
 <RegistrationInfo><Description>Personal Commands: recover automatically while signed in. Use Disconnect in Personal Commands to stay disconnected.</Description><URI>$uri</URI></RegistrationInfo>
 <Triggers>
  <LogonTrigger><Enabled>true</Enabled><UserId>$sid</UserId><Delay>PT15S</Delay></LogonTrigger>
  <TimeTrigger><Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>$StartBoundary</StartBoundary><Enabled>true</Enabled></TimeTrigger>
  <SessionStateChangeTrigger><Enabled>true</Enabled><UserId>$sid</UserId><Delay>PT5S</Delay><StateChange>SessionUnlock</StateChange></SessionStateChangeTrigger>
  <SessionStateChangeTrigger><Enabled>true</Enabled><UserId>$sid</UserId><Delay>PT5S</Delay><StateChange>ConsoleConnect</StateChange></SessionStateChangeTrigger>
  <SessionStateChangeTrigger><Enabled>true</Enabled><UserId>$sid</UserId><Delay>PT5S</Delay><StateChange>RemoteConnect</StateChange></SessionStateChangeTrigger>
 </Triggers>
 <Principals><Principal id="Author"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
 <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><StartWhenAvailable>true</StartWhenAvailable><RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable><IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings><AllowStartOnDemand>true</AllowStartOnDemand><Enabled>true</Enabled><Hidden>false</Hidden><RunOnlyIfIdle>false</RunOnlyIfIdle><WakeToRun>false</WakeToRun><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure></Settings>
 <Actions Context="Author"><Exec><Command>$exe</Command><Arguments>$argsXml</Arguments></Exec></Actions>
</Task>
"@
}
function New-PcMeshKvmTaskXml([string]$InstallRoot,[string]$NodePath,[string]$StateDir=(Get-PcDeviceStateDir),[string]$TaskName='Personal Commands Mesh KVM') {
 # Reuse the primary task's logon, unlock, minute recovery and least-privilege
 # interactive principal. A GUI-subsystem host starts the PowerShell supervisor
 # with CREATE_NO_WINDOW and owns its process tree on task stop.
 $document=[xml](New-PcDeviceTaskXml -InstallRoot $InstallRoot -NodePath $NodePath -StateDir $StateDir -TaskName $TaskName)
 $action=$document.SelectSingleNode("//*[local-name()='Actions']/*[local-name()='Exec']/*[local-name()='Arguments']")
 $command=$document.SelectSingleNode("//*[local-name()='Actions']/*[local-name()='Exec']/*[local-name()='Command']")
 $description=$document.SelectSingleNode("//*[local-name()='RegistrationInfo']/*[local-name()='Description']")
 if(-not $action -or -not $command -or -not $description){throw 'MESH_KVM_TASK_TEMPLATE_INVALID'}
 $launcher=Join-Path $InstallRoot 'native\windows\launch-mesh-kvm-sidecar.ps1'
 $worker=Join-Path $InstallRoot 'scripts\start-mesh-kvm-sidecar.mjs'
 $command.InnerText=Join-Path $InstallRoot 'bin\windows\MeshKvmHost.exe'
 $action.InnerText='--mesh-kvm-task "'+$launcher+'" "'+$NodePath+'" "'+$worker+'" "'+$StateDir+'"'
 $description.InnerText='Personal Commands: user-session screen and UI backup over authenticated Mesh. Local Full, Private, Stop and Disconnect remain authoritative.'
 return $document.OuterXml
}
function Get-PcMeshKvmTaskActionInfo($Task) {
 if(-not $Task -or $Task.Actions.Count -ne 1){return $null}
 $action=$Task.Actions[0]
 $powershell="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
 $legacy=$action.Execute -ieq $powershell
 $pattern=if($legacy){
  '^-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "([^"\r\n]+\\native\\windows\\launch-mesh-kvm-sidecar\.ps1)" -NodePath "([^"\r\n]+)" -WorkerPath "([^"\r\n]+\\scripts\\start-mesh-kvm-sidecar\.mjs)" -StateDir "([^"\r\n]+)"$'
 }else{
  '^--mesh-kvm-task "([^"\r\n]+\\native\\windows\\launch-mesh-kvm-sidecar\.ps1)" "([^"\r\n]+)" "([^"\r\n]+\\scripts\\start-mesh-kvm-sidecar\.mjs)" "([^"\r\n]+)"$'
 }
 $match=[regex]::Match([string]$action.Arguments,$pattern,[Text.RegularExpressions.RegexOptions]::IgnoreCase)
 if(-not $match.Success){return $null}
 try{
  $launcher=[IO.Path]::GetFullPath($match.Groups[1].Value)
  $node=[IO.Path]::GetFullPath($match.Groups[2].Value)
  $worker=[IO.Path]::GetFullPath($match.Groups[3].Value)
  $state=[IO.Path]::GetFullPath($match.Groups[4].Value)
  $root=[IO.Path]::GetFullPath((Split-Path (Split-Path (Split-Path $launcher -Parent) -Parent) -Parent))
  if(-not [IO.Path]::IsPathRooted($match.Groups[2].Value) -or
   $worker -ine (Join-Path $root 'scripts\start-mesh-kvm-sidecar.mjs')){return $null}
  if($legacy){$kind='legacy_powershell'}
  else{
   if($action.Execute -ine (Join-Path $root 'bin\windows\MeshKvmHost.exe')){return $null}
   $kind='windowless_host'
  }
  return [pscustomobject]@{kind=$kind;root=$root;launcher=$launcher;node=$node;worker=$worker;state=$state}
 }catch{return $null}
}
function Get-PcMeshKvmRollbackPlan([string]$PreviousXml,[string]$PreviousKind,[bool]$PreviouslyEnabled,[bool]$KeepDisconnected) {
 if($PreviousKind -notin @('legacy_powershell','windowless_host')){throw 'MESH_KVM_ROLLBACK_TASK_UNRECOGNIZED'}
 $legacyDisabled=$PreviousKind -eq 'legacy_powershell'
 $restart=$PreviouslyEnabled -and -not $KeepDisconnected -and -not $legacyDisabled
 $document=[xml]$PreviousXml
 if(-not $restart){$document.Task.Settings.Enabled='false'}
 return [pscustomobject]@{xml=$document.OuterXml;restart=$restart;legacyDisabled=$legacyDisabled}
}
function Test-PcTaskOwnedByCurrentUser([string]$UserId) {
 if(-not $UserId){return $false}
 $current=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 if($UserId -match '^S-\d-\d+(?:-\d+)+$'){return $UserId -ieq $current}
 try{if(([Security.Principal.NTAccount]::new($UserId)).Translate([Security.Principal.SecurityIdentifier]).Value -ieq $current){return $true}}
 catch{}
 # Task Scheduler on local accounts may return the short account name even
 # when an identically named domain account also resolves.
 if($UserId.Contains('\')){return $false}
 try{return ([Security.Principal.NTAccount]::new("$env:COMPUTERNAME\$UserId")).Translate([Security.Principal.SecurityIdentifier]).Value -ieq $current}
 catch{return $false}
}
function Get-PcMeshKvmSuspended([string]$StateDir) {
 $file=Join-Path $StateDir 'MESH_KVM_SUSPENDED'
 if(-not (Test-Path -LiteralPath $file)){return $false}
 $item=Get-Item -LiteralPath $file -Force -ErrorAction Stop
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
  (Get-Content -LiteralPath $file -Raw -ErrorAction Stop) -ne 'primary-task-disabled'){throw 'MESH_KVM_SUSPEND_MARKER_INVALID'}
 return $true
}
function Set-PcMeshKvmSuspended([string]$StateDir) {
 if(Get-PcMeshKvmSuspended $StateDir){return}
 $file=Join-Path $StateDir 'MESH_KVM_SUSPENDED'
 $stream=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$bytes=[Text.Encoding]::UTF8.GetBytes('primary-task-disabled');$stream.Write($bytes,0,$bytes.Length)}finally{$stream.Dispose()}
}
function Clear-PcMeshKvmSuspended([string]$StateDir) {
 if(Get-PcMeshKvmSuspended $StateDir){Remove-Item -LiteralPath (Join-Path $StateDir 'MESH_KVM_SUSPENDED') -Force -ErrorAction Stop}
}
function Resume-PcMeshKvmAfterReconnect([string]$StateDir,[string]$PrimaryTaskName='Personal Commands Device') {
 if(-not (Get-PcMeshKvmSuspended $StateDir)){return}
 $primary=Get-ScheduledTask -TaskName $PrimaryTaskName -ErrorAction Stop
 $mesh=Get-ScheduledTask -TaskName 'Personal Commands Mesh KVM' -ErrorAction Stop
 $worker=Get-PcControlWorkerPath -StateDir $StateDir -TaskName $PrimaryTaskName
 $meshInfo=Get-PcMeshKvmTaskActionInfo $mesh
 $primaryNode=[regex]::Match([string]$primary.Actions[0].Arguments,'-NodePath "([^"]+)"').Groups[1].Value
 if(-not $worker -or -not $primary.Settings.Enabled -or
  -not (Test-PcTaskOwnedByCurrentUser $primary.Principal.UserId) -or
  -not (Test-PcTaskOwnedByCurrentUser $mesh.Principal.UserId) -or $mesh.Principal.RunLevel -ne 'Limited' -or
  -not $meshInfo -or $meshInfo.kind -ne 'windowless_host'){
  throw 'MESH_KVM_RESUME_TASK_UNRECOGNIZED'
 }
 $root=[IO.Path]::GetFullPath((Split-Path (Split-Path $worker -Parent) -Parent))
 if($meshInfo.root -ine $root -or $meshInfo.state -ine ([IO.Path]::GetFullPath($StateDir)) -or
  -not $primaryNode -or $meshInfo.node -ine ([IO.Path]::GetFullPath($primaryNode))){
  throw 'MESH_KVM_RESUME_TASK_UNRECOGNIZED'
 }
 Clear-PcMeshKvmSuspended $StateDir
 try{Enable-ScheduledTask -TaskName 'Personal Commands Mesh KVM' -ErrorAction Stop|Out-Null;Start-ScheduledTask -TaskName 'Personal Commands Mesh KVM' -ErrorAction Stop}
 catch{Set-PcMeshKvmSuspended $StateDir;Disable-ScheduledTask -TaskName 'Personal Commands Mesh KVM' -ErrorAction SilentlyContinue|Out-Null;throw}
}
function Test-PcMeshKvmListenerOwnedByProcess([int]$ProcessId) {
 try{
  if($ProcessId -le 0){return $false}
  $listeners=@(Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 48791 -State Listen -ErrorAction Stop)
  return @($listeners|Where-Object {$_.OwningProcess -eq $ProcessId}).Count -gt 0
 }catch{return $false}
}
