param(
  [ValidateSet('Inspect','Start','Execute')][string]$Mode='Inspect',
  [string]$TaskRoot='',
  [ValidatePattern('^[a-f0-9]{64}$')][string]$RequestSha256,
  [int]$RuntimePid=0,
  [string]$StateDirectory=''
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$utf8=New-Object Text.UTF8Encoding($false)
function Is-Administrator { return ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
if($Mode -eq 'Inspect') {
  $subject=if($RuntimePid -gt 0){[Diagnostics.Process]::GetProcessById($RuntimePid)}else{[Diagnostics.Process]::GetCurrentProcess()}
  $broker=Get-MaintenanceBrokerReadiness -StateDirectory $StateDirectory
  [ordered]@{version=1;elevated=[bool](Get-ProcessElevation $subject.Id);subjectPid=$subject.Id;subjectStartTicks=$subject.StartTime.ToUniversalTime().Ticks.ToString();observation='OS_PROCESS_TOKEN';broker=$broker} | ConvertTo-Json -Depth 4 -Compress
  exit 0
}
# No caller-provided executable, command, script or credentials are accepted.
# This helper performs one fixed maintenance batch, never elevates the main agent.
$allowed=@('probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset')
function Hash-Bytes([byte[]]$bytes) { $sha=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()} }
function Check-Path([string]$value) {
  $item=Get-Item -LiteralPath $value -Force
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'MAINTENANCE_PATH_INVALID'}
}
Check-Path $TaskRoot
$requestPath=Join-Path $TaskRoot 'request.json'
Check-Path $requestPath
$bytes=[IO.File]::ReadAllBytes($requestPath)
if($bytes.Length -gt 32768 -or (Hash-Bytes $bytes) -cne $RequestSha256){throw 'MAINTENANCE_REQUEST_CHANGED'}
$request=ConvertFrom-Json -InputObject $utf8.GetString($bytes)
if($request.version -ne 1 -or $request.id -notmatch '^[a-f0-9]{64}$' -or $request.fingerprint -notmatch '^[a-f0-9]{64}$' -or $allowed -notcontains $request.plan){throw 'MAINTENANCE_REQUEST_INVALID'}
if((Split-Path $TaskRoot -Leaf) -cne $request.id){throw 'MAINTENANCE_TARGET_CHANGED'}
if((Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.helperSha256){throw 'MAINTENANCE_HELPER_CHANGED'}
$stepsCompleted=@();$child=$null;$mutex=$null;$mutexHeld=$false
if($Mode -eq 'Start') {
  # Restrict only this newly owned task directory and request, not device policy.
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
  $directoryAcl=New-Object Security.AccessControl.DirectorySecurity
  $directoryAcl.SetAccessRuleProtection($true,$false)
  foreach($identity in @($sid,[Security.Principal.SecurityIdentifier]'S-1-5-32-544',[Security.Principal.SecurityIdentifier]'S-1-5-18')) {
    $rule=New-Object Security.AccessControl.FileSystemAccessRule($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
    $directoryAcl.AddAccessRule($rule)
  }
  Set-Acl -LiteralPath $TaskRoot -AclObject $directoryAcl
}
$systemDirectory=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
function Save-Result([string]$state,[string]$reason='') {
  $value=[ordered]@{version=1;id=$request.id;fingerprint=$request.fingerprint;plan=$request.plan;state=$state;reasonCode=$reason;elevatedObserved=[bool](Is-Administrator);steps=@($script:stepsCompleted);updatedAt=[DateTime]::UtcNow.ToString('o');completionScope='OS_COMMAND_EXIT';requestedOutcomeVerified=$false}
  $target=Join-Path $TaskRoot 'result.json';$temp=Join-Path $TaskRoot ('result-'+[Guid]::NewGuid().ToString('N')+'.tmp')
  [IO.File]::WriteAllText($temp,($value | ConvertTo-Json -Depth 8 -Compress),$utf8)
  Move-Item -LiteralPath $temp -Destination $target -Force
}
function Stop-Reason {
  $leaseFile=Join-Path $TaskRoot 'lease.json'
  try {Check-Path $leaseFile;$lease=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($leaseFile));$now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();if($request.leaseRequired -ne $true -or $lease.id -cne $request.id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000){return 'MAINTENANCE_AUTHORITY_LEASE_EXPIRED'}}catch{return 'MAINTENANCE_AUTHORITY_LEASE_UNAVAILABLE'}
  if(Test-Path -LiteralPath (Join-Path $TaskRoot 'cancel')){return 'TASK_CANCELLED'}
  if([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$request.deadline){return 'MAINTENANCE_DEADLINE_EXCEEDED'}
  foreach($marker in @($request.stopPaths)){if(Test-Path -LiteralPath $marker){return 'OWNER_CONTROL_STOPPED'}}
  try {$parent=[Diagnostics.Process]::GetProcessById([int]$request.parentPid);if($parent.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$request.parentStartTicks){return 'RUNTIME_OWNER_CHANGED'}}catch{return 'RUNTIME_OWNER_GONE'}
  return ''
}
function Quote-Path([string]$value) { if($value -match '["\r\n]'){throw 'MAINTENANCE_PATH_INVALID'}; return '"'+$value+'"' }
try {
  $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
  # Task execution never opens UAC; the executor must already hold its OS token.
  if(-not (Is-Administrator)){Save-Result 'failed' 'WINDOWS_ADMINISTRATOR_TOKEN_REQUIRED';exit 0}
  # Prevent two elevated helpers from running the same durable request.
  $claim=Join-Path $TaskRoot 'execution.claim'
  try {$handle=[IO.File]::Open($claim,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$handle.Dispose()}
  catch {exit 0}
  $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
  $mutex=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance')
  try{$mutexHeld=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$mutexHeld=$true}
  if(-not $mutexHeld){Save-Result 'failed' 'MAINTENANCE_BUSY';exit 0}
  if(@('image_repair','system_repair') -contains $request.plan -and $request.networkAllowed -ne $true){Save-Result 'failed' 'NETWORK_COMMANDS_DISABLED';exit 0}
  Save-Result 'running'
  if($request.plan -eq 'probe'){Save-Result 'completed';exit 0}
  if($request.plan -eq 'portable_os_reset'){
    $library=Join-Path $PSScriptRoot 'windows-portable-os.ps1'
    if((Get-FileHash -LiteralPath $library -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.portableLibrarySha256){throw 'MAINTENANCE_LIBRARY_CHANGED'}
    . $library
    $assert={ $reason=Stop-Reason;if($reason){throw $reason} }
    $value=Invoke-FixedPortableOsReset -ExpectedHostname $request.expectedHostname -TaskRoot $TaskRoot -AssertActive $assert
    $script:stepsCompleted=@([ordered]@{index=0;command='registry.portable_os_reset';exitCode=0;restartRequired=$value.changed;registryValueVerified=$value.registryValueVerified;changed=$value.changed;before=$value.before;after=$value.after;backupCreated=$value.backupCreated;backupSha256=$value.backupSha256})
    Save-Result 'completed';exit 0
  }
  $plans=@{
    image_check=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/CheckHealth','/NoRestart')})
    image_scan=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/ScanHealth','/NoRestart')})
    image_repair=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/RestoreHealth','/NoRestart')})
    system_verify=@(@{exe='sfc.exe';args=@('/verifyonly')})
    system_repair=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/RestoreHealth','/NoRestart')},@{exe='sfc.exe';args=@('/scannow')})
  }
  $processHost=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\bin\windows\ProcessHost.exe'))
  Check-Path $processHost
  if((Get-FileHash -LiteralPath $processHost -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.processHostSha256){throw 'MAINTENANCE_PROCESS_HOST_CHANGED'}
  $index=0
  foreach($step in $plans[$request.plan]) {
    $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
    $launch=Join-Path $TaskRoot ('step-'+$index+'.request.json')
    $stdout=Join-Path $TaskRoot ('step-'+$index+'.stdout.txt');$stderr=Join-Path $TaskRoot ('step-'+$index+'.stderr.txt')
    foreach($newFile in @($launch,$stdout,$stderr)){if(Test-Path -LiteralPath $newFile){throw 'MAINTENANCE_OUTPUT_EXISTS'}}
    $input=[ordered]@{executable=(Join-Path $systemDirectory $step.exe);args=@($step.args);memoryLimitMb=2457;visible=$false}
    [IO.File]::WriteAllText($launch,($input | ConvertTo-Json -Depth 5 -Compress),$utf8)
    $child=Start-Process -FilePath $processHost -ArgumentList ('--request-file '+(Quote-Path $launch)) -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru -WindowStyle Hidden
    $null=$child.Handle
    while(-not $child.HasExited) {
      $reason=Stop-Reason
      if($reason){$child.Kill();$child.WaitForExit();Save-Result 'cancelled' $reason;exit 0}
      foreach($log in @($stdout,$stderr)){if((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 8388608){$child.Kill();$child.WaitForExit();throw 'MAINTENANCE_OUTPUT_LIMIT'}}
      Start-Sleep -Milliseconds 250
      $child.Refresh()
    }
    $child.WaitForExit();$code=$child.ExitCode
    $script:stepsCompleted+=@([ordered]@{index=$index;command=$step.exe;exitCode=$code;restartRequired=($code -eq 3010)})
    if($null -eq $code -or ($code -ne 0 -and $code -ne 3010)){Save-Result 'failed' 'MAINTENANCE_COMMAND_FAILED';exit 0}
    Save-Result 'running';$index++
  }
  Save-Result 'completed'
} catch {
  $code=if($_.Exception.Message -match '^(MAINTENANCE|PORTABLE_OS|WINDOWS_ADMINISTRATOR)_[A-Z_]+$'){$_.Exception.Message}else{'MAINTENANCE_EXECUTION_FAILED'}
  Save-Result 'failed' $code
  exit 1
}
finally {
  if($null -ne $child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}
  if($mutexHeld){try{$mutex.ReleaseMutex()}catch{}}
  if($null -ne $mutex){$mutex.Dispose()}
}
