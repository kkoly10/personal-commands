param(
 [ValidateSet('Inspect','Execute')][string]$Mode='Inspect',
 [string]$TaskRoot='',
 [ValidatePattern('^[a-f0-9]{64}$')][string]$RequestSha256,
 [int]$RuntimePid=0,
 [string]$StateDirectory=''
)
$ErrorActionPreference='Stop'
# Privileged subprocesses never search an owner-writable module directory.
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$utf8=New-Object Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
function Is-Administrator { return ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
if($Mode -eq 'Inspect') {
 $subject=if($RuntimePid -gt 0){[Diagnostics.Process]::GetProcessById($RuntimePid)}else{[Diagnostics.Process]::GetCurrentProcess()}
 $broker=Get-MaintenanceBrokerReadiness -StateDirectory $StateDirectory
 [ordered]@{version=1;elevated=[bool](Get-ProcessElevation $subject.Id);subjectPid=$subject.Id;subjectStartTicks=$subject.StartTime.ToUniversalTime().Ticks.ToString();observation='OS_PROCESS_TOKEN';broker=$broker} | ConvertTo-Json -Depth 4 -Compress
 exit 0
}
$allowed=@('probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset','signed_driver_install','upgrade_diagnostics','admin_operation')
Assert-MaintenanceCanonicalPath $TaskRoot
$bytes=Read-MaintenanceBytes (Join-Path $TaskRoot 'request.json')
if((Get-MaintenanceBytesHash $bytes) -cne $RequestSha256){throw 'MAINTENANCE_REQUEST_CHANGED'}
$request=ConvertFrom-Json -InputObject $utf8.GetString($bytes)
if($request.version -ne 1 -or $request.id -notmatch '^[a-f0-9]{64}$' -or $allowed -notcontains $request.plan){throw 'MAINTENANCE_REQUEST_INVALID'}
if($request.plan -eq 'signed_driver_install'){
 $driverLibrary=Join-Path $PSScriptRoot 'windows-signed-driver.ps1'
 if((Get-FileHash -LiteralPath $driverLibrary -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.driverLibrarySha256){throw 'MAINTENANCE_LIBRARY_CHANGED'}
 $driverUpdate=Join-Path $PSScriptRoot 'windows-driver-update.ps1'
 if((Get-FileHash -LiteralPath $driverUpdate -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.driverUpdateSha256){throw 'MAINTENANCE_LIBRARY_CHANGED'}
 . $driverLibrary
 Assert-SignedDriverRequest $request
}elseif($request.plan -eq 'admin_operation'){
 $adminLibrary=Join-Path $PSScriptRoot 'windows-admin-operations.ps1'
 if(-not (Test-AdministratorOwnedPath $adminLibrary) -or (Get-FileHash -LiteralPath $adminLibrary -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.adminOperationsSha256){throw 'MAINTENANCE_LIBRARY_CHANGED'}
 . $adminLibrary
 $null=Assert-AdminOperation $request
}else{if($request.fingerprint -cne (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($request.plan)))){throw 'MAINTENANCE_REQUEST_INVALID'}}
if((Split-Path $TaskRoot -Leaf) -cne $request.id){throw 'MAINTENANCE_TARGET_CHANGED'}
if((Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.helperSha256){throw 'MAINTENANCE_HELPER_CHANGED'}
$protected=$request.executorBasis -eq 'existing_enrolled_executor'
$ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$authorityRoot=if($protected){[IO.Path]::GetFullPath($request.authorityRoot)}else{$TaskRoot}
if($protected) {
 if(-not (Test-AdministratorOwnedPath $TaskRoot) -or $request.resultOwnerSid -cne $ownerSid){throw 'MAINTENANCE_SPOOL_UNPROTECTED'}
 $installRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
 $manifest=Read-MaintenanceJson (Join-Path $installRoot 'broker-manifest.json')
 if($manifest.version -ne 2 -or $manifest.ownerSid -cne $ownerSid -or $manifest.processHostContractVersion -ne 2){throw 'MAINTENANCE_EXECUTOR_BINDING_INVALID'}
 $expectedTask=Join-Path $installRoot ('runs\'+$request.id)
 $expectedAuthority=Join-Path $manifest.stateDirectory ('maintenance\'+$request.id)
 if([IO.Path]::GetFullPath($TaskRoot) -ine $expectedTask -or $authorityRoot -ine $expectedAuthority){throw 'MAINTENANCE_EXECUTOR_BINDING_INVALID'}
}
$stepsCompleted=@();$child=$null;$mutex=$null;$mutexHeld=$false
$systemDirectory=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
function Write-TaskBytes([string]$Path,[byte[]]$Value) {
 if($protected){Write-MaintenanceProtectedBytes -Path $Path -Bytes $Value -ReaderSid $ownerSid;return}
 $handle=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$handle.Write($Value,0,$Value.Length);$handle.Flush($true)}finally{$handle.Dispose()}
}
function Save-Result([string]$State,[string]$Reason='') {
 $value=[ordered]@{version=1;id=$request.id;fingerprint=$request.fingerprint;plan=$request.plan;state=$State;reasonCode=$Reason;elevatedObserved=[bool](Is-Administrator);steps=@($script:stepsCompleted);updatedAt=[DateTime]::UtcNow.ToString('o');completionScope='OS_COMMAND_EXIT';requestedOutcomeVerified=$false}
 if($request.plan -eq 'signed_driver_install'){
  $value.completionScope='DEVICE_AND_DRIVER_ASSOCIATION_READBACK'
  if($script:stepsCompleted.Count -gt 0){$value.effectOutcome=if($State -eq 'completed'){'verified'}else{'unconfirmed'}}
 }
 if($request.plan -eq 'upgrade_diagnostics'){$value.completionScope='WINDOWS_UPGRADE_DIAGNOSTIC_SNAPSHOT'}
 if($request.plan -eq 'admin_operation'){
  $value.completionScope='EXACT_ADMIN_TARGET_READBACK'
  $value.effectOutcome=if($State -eq 'completed'){'verified'}elseif($script:stepsCompleted.Count -gt 0){'unconfirmed'}else{'not_dispatched'}
 }
 $target=Join-Path $TaskRoot 'result.json'
 if($protected){Write-MaintenanceProtectedJson -Path $target -Value $value -ReaderSid $ownerSid -Replace;return}
 $temporary=Join-Path $TaskRoot ('result-'+[Guid]::NewGuid().ToString('N')+'.tmp')
 Write-TaskBytes $temporary ([Text.Encoding]::UTF8.GetBytes(($value|ConvertTo-Json -Depth 8 -Compress)))
 Move-Item -LiteralPath $temporary -Destination $target -Force
}
function Stop-Reason {
 try {
  $lease=Read-MaintenanceJson (Join-Path $authorityRoot 'lease.json') 8192
  $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if($request.leaseRequired -ne $true -or $lease.id -cne $request.id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000){return 'MAINTENANCE_AUTHORITY_LEASE_EXPIRED'}
 } catch {return 'MAINTENANCE_AUTHORITY_LEASE_UNAVAILABLE'}
 if(Test-Path -LiteralPath (Join-Path $authorityRoot 'cancel')){return 'TASK_CANCELLED'}
 if([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$request.deadline){return 'MAINTENANCE_DEADLINE_EXCEEDED'}
 foreach($marker in @($request.stopPaths)){if(Test-Path -LiteralPath $marker){return 'OWNER_CONTROL_STOPPED'}}
 try{$parent=[Diagnostics.Process]::GetProcessById([int]$request.parentPid);if($parent.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$request.parentStartTicks){return 'RUNTIME_OWNER_CHANGED'}}catch{return 'RUNTIME_OWNER_GONE'}
 if($protected){try{$broker=[Diagnostics.Process]::GetProcessById([int]$request.brokerPid);if($broker.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$request.brokerStartTicks){return 'MAINTENANCE_EXECUTOR_CHANGED'}}catch{return 'MAINTENANCE_EXECUTOR_GONE'}}
 return ''
}
function Quote-Path([string]$Value){if($Value -match '["\r\n]'){throw 'MAINTENANCE_PATH_INVALID'};return '"'+$Value+'"'}
try {
 $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
 # Task execution never opens UAC. Existing OS authority is necessary.
 if(-not (Is-Administrator)){Save-Result 'failed' 'WINDOWS_ADMINISTRATOR_TOKEN_REQUIRED';exit 0}
 if($request.plan -ne 'probe' -and -not $protected){Save-Result 'failed' 'MAINTENANCE_PROTECTED_EXECUTOR_REQUIRED';exit 0}
 try{Write-TaskBytes (Join-Path $TaskRoot 'execution.claim') ([Text.Encoding]::UTF8.GetBytes($request.id))}catch{exit 0}
 $mutex=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance')
 try{$mutexHeld=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$mutexHeld=$true}
 if(-not $mutexHeld){Save-Result 'failed' 'MAINTENANCE_BUSY';exit 0}
 $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
 if(@('image_repair','system_repair') -contains $request.plan -and $request.networkAllowed -ne $true){Save-Result 'failed' 'NETWORK_COMMANDS_DISABLED';exit 0}
 Save-Result 'running'
 if($request.plan -eq 'probe'){Save-Result 'completed';exit 0}
 if($request.plan -eq 'admin_operation'){
  $assertActive={ $why=Stop-Reason; if($why){throw $why} }
  $recordAttempt={param($record) $script:stepsCompleted=@($record);Save-Result 'running'}
  $adminStep=Invoke-AdminOperation -Request $request -TaskRoot $TaskRoot -ReaderSid $ownerSid -AssertActive $assertActive -RecordAttempt $recordAttempt
  $script:stepsCompleted=@($adminStep)
  Save-Result 'completed';exit 0
 }
 if($request.plan -eq 'portable_os_reset'){
  $library=Join-Path $PSScriptRoot 'windows-portable-os.ps1'
  if((Get-FileHash -LiteralPath $library -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.portableLibrarySha256){throw 'MAINTENANCE_LIBRARY_CHANGED'}
  . $library
  $assert={ $reason=Stop-Reason;if($reason){throw $reason} }
  $value=Invoke-FixedPortableOsReset -ExpectedHostname $request.expectedHostname -TaskRoot $TaskRoot -AssertActive $assert -ProtectedReaderSid $ownerSid
  $script:stepsCompleted=@([ordered]@{index=0;command='registry.portable_os_reset';exitCode=0;restartRequired=$value.changed;registryValueVerified=$value.registryValueVerified;changed=$value.changed;before=$value.before;after=$value.after;backupCreated=$value.backupCreated;backupSha256=$value.backupSha256})
  Save-Result 'completed';exit 0
 }
 if($request.plan -eq 'upgrade_diagnostics'){
  $library=Join-Path $PSScriptRoot 'windows-upgrade-evidence.ps1'
  if((Get-FileHash -LiteralPath $library -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.upgradeLibrarySha256){throw 'MAINTENANCE_LIBRARY_CHANGED'}
  . $library
  $assert={ $reason=Stop-Reason;if($reason){throw $reason} }
  $evidence=Get-WindowsUpgradeEvidence -AssertActive $assert
  $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
  $script:stepsCompleted=@([ordered]@{index=0;command='windows.upgrade_diagnostics';exitCode=0;restartRequired=$false;evidence=$evidence})
  Save-Result 'completed';exit 0
 }
 $driver=$null
 if($request.plan -eq 'signed_driver_install'){
  if(-not $protected){throw 'MAINTENANCE_PROTECTED_EXECUTOR_REQUIRED'}
  $assert={ $reason=Stop-Reason;if($reason){throw $reason} }
  $driver=Prepare-SignedDriver -Request $request -TaskRoot $TaskRoot -ReaderSid $ownerSid -AssertActive $assert
 }
 $plans=@{
  image_check=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/CheckHealth','/NoRestart')})
  image_scan=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/ScanHealth','/NoRestart')})
  image_repair=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/RestoreHealth','/NoRestart')})
  system_verify=@(@{exe='sfc.exe';args=@('/verifyonly')})
  system_repair=@(@{exe='dism.exe';args=@('/Online','/Cleanup-Image','/RestoreHealth','/NoRestart')},@{exe='sfc.exe';args=@('/scannow')})
 }
 if($null -ne $driver){$plans.signed_driver_install=@(@{exe='WindowsPowerShell\v1.0\powershell.exe';args=@('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',$driverUpdate,'-Inf',$driver.inf,'-HardwareId',$request.deviceHardwareId,'-InstanceId',$driver.scope[0].instanceId,'-TaskRoot',$TaskRoot)})}
 $processHost=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\bin\windows\ProcessHost.exe'))
 if(-not (Test-AdministratorOwnedPath $processHost) -or (Get-FileHash -LiteralPath $processHost -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.processHostSha256){throw 'MAINTENANCE_PROCESS_HOST_CHANGED'}
 $index=0
 foreach($step in $plans[$request.plan]) {
  $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
  $launch=Join-Path $TaskRoot ('step-'+$index+'.request.json')
  $stdout=Join-Path $TaskRoot ('step-'+$index+'.stdout.txt');$stderr=Join-Path $TaskRoot ('step-'+$index+'.stderr.txt')
  $self=[Diagnostics.Process]::GetCurrentProcess()
  $input=[ordered]@{executable=(Join-Path $systemDirectory $step.exe);args=@($step.args);memoryLimitMb=2457;visible=$false;ownerPid=$PID;ownerStartTimeUtcTicks=$self.StartTime.ToUniversalTime().Ticks.ToString()}
  Write-TaskBytes $launch ([Text.Encoding]::UTF8.GetBytes(($input|ConvertTo-Json -Depth 5 -Compress)))
  Write-TaskBytes $stdout ([byte[]]@());Write-TaskBytes $stderr ([byte[]]@())
  $record=$null
  if($request.plan -eq 'signed_driver_install'){
   # An installer can change devices before ProcessHost returns. Record the
   # attempted effect before launch so Stop, a crash, or an ACK loss cannot
   # masquerade as a clean pre-dispatch cancellation.
   $record=[ordered]@{index=$index;command='windows.driver_update';exitCode=-1;attempted=$true;restartRequired=$false;driverUpdateAccepted=$false;deviceHardwareId=$request.deviceHardwareId;driverInfPath=$request.driverInfPath;affectedDevices=@($driver.scope);sourceInfSha256=$driver.sourceInfSha256;sourceArchiveVerified=$driver.sourceArchiveVerified;sourceArchiveSha256=$driver.sourceArchiveSha256;catalogVerified=$driver.catalogVerified;deviceVerified=$false;readbackState='unconfirmed'}
   $script:stepsCompleted+=@($record);Save-Result 'running'
  }
  $child=Start-Process -FilePath $processHost -ArgumentList ('--request-file '+(Quote-Path $launch)) -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru -WindowStyle Hidden
  $null=$child.Handle
  while(-not $child.HasExited) {
   $reason=Stop-Reason
   if($reason){$child.Kill();$child.WaitForExit();Save-Result 'cancelled' $reason;exit 0}
   foreach($log in @($stdout,$stderr)){if(-not (Test-AdministratorOwnedPath $log) -or (Get-Item -LiteralPath $log).Length -gt 8388608){$child.Kill();$child.WaitForExit();throw 'MAINTENANCE_OUTPUT_LIMIT'}}
   Start-Sleep -Milliseconds 250;$child.Refresh()
  }
  $child.WaitForExit();$code=$child.ExitCode
  if($request.plan -eq 'signed_driver_install'){
   # Record the committed command outcome before any potentially lagging PnP
   # readback. A Stop or crash after this point must retain an unknown effect.
   $record.exitCode=$code;$record.restartRequired=($code -eq 3010);$record.driverUpdateAccepted=($code -eq 0 -or $code -eq 3010);$record.readbackState='pending'
   Save-Result 'running'
   $attempts=if($code -in @(0,3010)){15}else{1}
   for($retry=0;$retry -lt $attempts;$retry++){
    $reason=Stop-Reason;if($reason){Save-Result 'cancelled' $reason;exit 0}
    try{
     $readback=Confirm-SignedDriver -Request $request -Scope $driver.scope -SourceInfSha256 $driver.sourceInfSha256
     $record.affectedDevices=@($readback.scope);$record.deviceVerified=$readback.deviceVerified;$record.readbackState=if($readback.deviceVerified){'verified'}else{'unconfirmed'}
     if($readback.deviceVerified){break}
    }catch{$record.readbackState='unconfirmed'}
    Save-Result 'running'
    if($retry -lt $attempts-1){Start-Sleep -Seconds 2}
   }
   if($code -notin @(0,3010) -or -not $record.deviceVerified){Save-Result 'failed' 'MAINTENANCE_DRIVER_NOT_VERIFIED';exit 0}
  }else{
   $script:stepsCompleted+=@([ordered]@{index=$index;command=$step.exe;exitCode=$code;restartRequired=($code -eq 3010)})
   if($null -eq $code -or ($code -ne 0 -and $code -ne 3010)){Save-Result 'failed' 'MAINTENANCE_COMMAND_FAILED';exit 0}
  }
  Save-Result 'running';$index++
 }
 Save-Result 'completed'
} catch {
 $code=if($_.Exception.Message -match '^(MAINTENANCE|PORTABLE_OS|WINDOWS_ADMINISTRATOR)_[A-Z_]+$'){$_.Exception.Message}else{'MAINTENANCE_EXECUTION_FAILED'}
 Save-Result 'failed' $code
 exit 1
} finally {
 if($null -ne $child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}
 if($mutexHeld){try{$mutex.ReleaseMutex()}catch{}};if($null -ne $mutex){$mutex.Dispose()}
}
