param([Parameter(Mandatory=$true)][string]$InstallRoot)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
if(-not (Get-ProcessElevation $PID)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
Assert-MaintenanceCanonicalPath $InstallRoot
if(-not (Test-AdministratorOwnedPath $InstallRoot)){throw 'MAINTENANCE_INSTALLATION_UNPROTECTED'}
$manifest=Read-MaintenanceJson (Join-Path $InstallRoot 'broker-manifest.json')
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if($manifest.version -ne 2 -or $manifest.processHostContractVersion -ne 2 -or $manifest.ownerSid -cne $owner){throw 'MAINTENANCE_OWNER_MISMATCH'}
$state=[IO.Path]::GetFullPath($manifest.stateDirectory)
Assert-MaintenanceCanonicalPath $state
$queue=Join-Path $state 'maintenance'
$jobs=Join-Path $InstallRoot 'runs'
if(-not (Test-AdministratorOwnedPath $jobs)){throw 'MAINTENANCE_SPOOL_UNPROTECTED'}
$helper=Join-Path $PSScriptRoot 'windows-maintenance.ps1'
$adminHelper=Join-Path $PSScriptRoot 'windows-admin-exec.ps1'
$hostFile=Join-Path $InstallRoot 'bin\windows\ProcessHost.exe'
foreach($name in @('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1')){
 $file=Join-Path $PSScriptRoot $name
 if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'MAINTENANCE_SOURCE_CHANGED'}
}
if(-not (Test-AdministratorOwnedPath $hostFile) -or (Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.processHostSha256){throw 'MAINTENANCE_PROCESS_HOST_CHANGED'}
$adminVersion=$manifest.PSObject.Properties['adminTicketVersion'];$adminReady=($null -ne $adminVersion -and $adminVersion.Value -eq 1)
if($adminReady){
 foreach($name in @('windows-admin-ticket.ps1','windows-admin-exec.ps1')){
  $file=Join-Path $PSScriptRoot $name
  if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'ADMIN_SOURCE_CHANGED'}
 }
 $nonceRoot=Join-Path $InstallRoot 'admin-nonces'
 if(-not (Test-AdministratorOwnedPath $nonceRoot)){throw 'ADMIN_NONCE_LEDGER_UNPROTECTED'}
 . (Join-Path $PSScriptRoot 'windows-admin-ticket.ps1')
}
. (Join-Path $PSScriptRoot 'windows-admin-operations.ps1')
$mutex=New-Object Threading.Mutex($false,('Global\PCMaintenanceBroker-'+$owner))
$held=$false;$child=$null;$activeJob=$null;$activeRequest=$null;$cursor=$null;$orphansReconciled=$false
function Publish-Heartbeat {
 $self=[Diagnostics.Process]::GetCurrentProcess()
 $status=[ordered]@{version=1;ownerSid=$owner;pid=$PID;startTicks=$self.StartTime.ToUniversalTime().Ticks.ToString();observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
 Write-MaintenanceProtectedJson -Path (Join-Path $InstallRoot 'status.json') -Value $status -ReaderSid $owner -Replace
}
function Publish-MissingReceipt {
 if($null -eq $activeJob){return}
 Publish-OrphanReceipt -Job $activeJob -Request $activeRequest
}
function Publish-OrphanReceipt([string]$Job,[object]$Request) {
 $resultPath=Join-Path $Job 'result.json'
 $prior=$null
 if(Test-Path -LiteralPath $resultPath){
  if(-not (Test-AdministratorOwnedPath $resultPath)){throw 'MAINTENANCE_RECEIPT_UNPROTECTED'}
  $prior=Read-MaintenanceJson $resultPath
  if($prior.state -in @('completed','failed','cancelled','unknown')){return}
  $original=Join-Path $Job 'orphan-before.json'
  if(-not (Test-Path -LiteralPath $original)){Write-MaintenanceProtectedBytes -Path $original -Bytes (Read-MaintenanceBytes $resultPath) -ReaderSid $owner}
 }
 if($Request.version -eq 2){
  $value=[ordered]@{version=2;id=$Request.id;cloudRequestId=$Request.cloudRequestId;fingerprint=$Request.cloudFingerprint;state='unknown';reasonCode='ADMIN_WORKER_EXIT_UNCONFIRMED';exitCode=$null;elevatedObserved=$true;stdoutSha256=$null;stderrSha256=$null;updatedAt=[DateTime]::UtcNow.ToString('o');completionScope='ADMIN_PROCESS_EXIT';requestedOutcomeVerified=$false;effectOutcome='unconfirmed'}
  Write-MaintenanceProtectedJson -Path $resultPath -Value $value -ReaderSid $owner -Replace
  return
 }
 $readback=@()
 if($Request.plan -eq 'signed_driver_install'){
  try{
   . (Join-Path $PSScriptRoot 'windows-signed-driver.ps1')
   foreach($hardwareId in @($Request.deviceHardwareId)){
    try{
     $device=Get-TargetDriverDevice -HardwareId $hardwareId
     $association=Get-DriverAssociation $device.PNPDeviceID
     $infName=if($null -eq $association){''}else{$association.infName}
     $readback+=,[ordered]@{hardwareId=$hardwareId;instanceId=$device.PNPDeviceID;problemCode=[int]$device.ConfigManagerErrorCode;infName=$infName;infSha256=(Get-InstalledInfHash $infName)}
    }catch{$readback+=,[ordered]@{hardwareId=$hardwareId;state='readback_unavailable'}}
   }
  }catch{$readback+=,[ordered]@{state='readback_unavailable'}}
 }
 $orphanSteps=@()
 if($null -ne $prior){$orphanSteps=@($prior.steps)}
 $value=[ordered]@{version=1;id=$Request.id;fingerprint=$Request.fingerprint;plan=$Request.plan;state='failed';reasonCode='MAINTENANCE_WORKER_EXIT_UNCONFIRMED';elevatedObserved=$true;steps=$orphanSteps;updatedAt=[DateTime]::UtcNow.ToString('o');effectOutcome='unconfirmed';orphanReadback=$readback;requestedOutcomeVerified=$false}
 Write-MaintenanceProtectedJson -Path $resultPath -Value $value -ReaderSid $owner -Replace
}
function Reconcile-OrphanJobs {
 foreach($job in @(Get-ChildItem -LiteralPath $jobs -Directory -Force)){
  if($job.Name -notmatch '^[a-f0-9]{64}$' -or -not (Test-AdministratorOwnedPath $job.FullName)){continue}
  $requestPath=Join-Path $job.FullName 'request.json'
  if(-not (Test-Path -LiteralPath $requestPath)){
   $claim=Join-Path $job.FullName 'orphan-claim.json'
   if(-not (Test-Path -LiteralPath $claim)){Write-MaintenanceProtectedJson -Path $claim -Value ([ordered]@{version=1;id=$job.Name;state='reconciliation_required';reasonCode='MAINTENANCE_BROKER_CLAIM_INCOMPLETE';effectOutcome='unconfirmed';observedAt=[DateTime]::UtcNow.ToString('o')}) -ReaderSid $owner}
   continue
  }
  if(-not (Test-AdministratorOwnedPath $requestPath)){continue}
  try{$orphan=Read-MaintenanceJson $requestPath;if($orphan.id -cne $job.Name){continue};Publish-OrphanReceipt -Job $job.FullName -Request $orphan}catch{}
 }
}
function Test-PendingProtectedUpdate {
 $updates=Join-Path $InstallRoot 'updates'
 if(-not (Test-Path -LiteralPath $updates)){return $false}
 if(-not (Test-AdministratorOwnedPath $updates)){throw 'MAINTENANCE_UPDATE_PATH_UNPROTECTED'}
 foreach($transaction in @(Get-ChildItem -LiteralPath $updates -Directory -Force)){
  if(-not (Test-AdministratorOwnedPath $transaction.FullName)){throw 'MAINTENANCE_UPDATE_PATH_UNPROTECTED'}
  $journal=Join-Path $transaction.FullName 'journal.json'
  if(-not (Test-Path -LiteralPath $journal)){continue}
  if(-not (Test-AdministratorOwnedPath $journal)){throw 'MAINTENANCE_UPDATE_JOURNAL_UNPROTECTED'}
  $record=Read-MaintenanceJson $journal 16384
  if($record.version -ne 1 -or $record.ownerSid -cne $owner -or $record.installRoot -ine $InstallRoot -or $record.state -notin @('pending','committed','recovered')){throw 'MAINTENANCE_UPDATE_JOURNAL_INVALID'}
  if($record.state -eq 'pending'){return $true}
 }
 return $false
}
function Test-UnresolvedDriverEffect {
 foreach($job in @(Get-ChildItem -LiteralPath $jobs -Directory -Force)){
  if($job.Name -notmatch '^[a-f0-9]{64}$' -or -not (Test-AdministratorOwnedPath $job.FullName)){return $true}
  $requestPath=Join-Path $job.FullName 'request.json'
  if(-not (Test-Path -LiteralPath $requestPath) -or -not (Test-AdministratorOwnedPath $requestPath)){return $true}
  try{$historical=Read-MaintenanceJson $requestPath}catch{return $true}
  if($historical.plan -notin @('signed_driver_install','admin_operation')){continue}
  $resultPath=Join-Path $job.FullName 'result.json'
  if(-not (Test-Path -LiteralPath $resultPath) -or -not (Test-AdministratorOwnedPath $resultPath)){return $true}
  try{$result=Read-MaintenanceJson $resultPath}catch{return $true}
  if($result.state -notin @('completed','failed','cancelled') -or $result.effectOutcome -eq 'unconfirmed' -or @($result.steps).Count -gt 0 -and $result.state -ne 'completed'){return $true}
 }
 return $false
}
function Try-ReconcileOrphans {
 $effectMutex=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance')
 $effectHeld=$false
 try{
  try{$effectHeld=$effectMutex.WaitOne(1000)}catch [Threading.AbandonedMutexException]{$effectHeld=$true}
  if(-not $effectHeld){return $false}
  Reconcile-OrphanJobs
  return $true
 }finally{if($effectHeld){$effectMutex.ReleaseMutex()};$effectMutex.Dispose()}
}
try {
 try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(-not $held){exit 0}
 while($true) {
  Publish-Heartbeat
  if($null -ne $child){
   $child.Refresh()
   if(-not $child.HasExited){
    if($activeRequest.version -eq 2 -or $activeRequest.plan -eq 'admin_operation'){
     $why=Get-AdminSupervisionStopReason $activeRequest (Join-Path $state ('maintenance\'+$activeRequest.id)) $state
     if(-not $why -and $activeRequest.version -eq 2){try{Assert-AdminControlActive $state}catch{$why='OWNER_CONTROL_STOPPED'}}
     if($why){
      # Retain the owned process handle; never terminate by name or a reused PID.
      Write-MaintenanceProtectedJson -Path (Join-Path $activeJob 'broker-stop.json') -Value ([ordered]@{version=1;id=$activeRequest.id;reasonCode=$why;at=[DateTime]::UtcNow.ToString('o');effectOutcome='unconfirmed'}) -ReaderSid $owner
      $child.Kill();if(-not $child.WaitForExit(5000)){throw 'MAINTENANCE_ADMIN_WORKER_STOP_UNCONFIRMED'}
     }
    }
    $child.Refresh();if(-not $child.HasExited){Start-Sleep -Milliseconds 500;continue}
   }
   $child.Dispose();$child=$null;Publish-MissingReceipt;$activeJob=$null;$activeRequest=$null
  }
  # The updater keeps this administrator-owned journal pending until the new
  # broker has passed readiness. Do not dispatch a queued effect while its
  # source is still subject to rollback.
  if(Test-PendingProtectedUpdate){Start-Sleep -Milliseconds 500;continue}
  if(-not $orphansReconciled){
   # During a broker update the updater holds the effect mutex through its
   # readiness check. Publish the heartbeat first, then reconcile only after
   # its protected journal commits and the effect mutex becomes available.
   # A worker surviving a broker crash also holds this mutex; do not inspect
   # or replay its job while it can still be changing the target.
   $orphansReconciled=Try-ReconcileOrphans
   if(-not $orphansReconciled){Start-Sleep -Milliseconds 500;continue}
  }
  if(Test-Path -LiteralPath $queue){
   Assert-MaintenanceCanonicalPath $queue
   if($null -eq $cursor){$cursor=[IO.Directory]::EnumerateDirectories($queue).GetEnumerator()}
   for($index=0;$index -lt 64;$index++) {
    if(-not $cursor.MoveNext()){$cursor.Dispose();$cursor=$null;break}
    $root=$cursor.Current;$id=[IO.Path]::GetFileName($root)
    if($id -notmatch '^[a-f0-9]{64}$' -or -not (Test-Path -LiteralPath (Join-Path $root 'dispatch.json'))){continue}
    $job=Join-Path $jobs $id
    if(Test-Path -LiteralPath $job){continue}
    try {
     $request=Read-MaintenanceJson (Join-Path $root 'request.json') 131072
     $lease=Read-MaintenanceJson (Join-Path $root 'lease.json') 8192
     $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
     if($request.id -cne $id -or $request.ownerHash -notmatch '^[a-f0-9]{64}$' -or $lease.id -cne $id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000 -or [long]$request.deadline -le $now){continue}
     $launchHelper=$helper;$driverBlocked=$false;$adminNonceReplayed=$false
     if($request.version -eq 2){
      if(-not $adminReady -or $request.helperSha256 -cne $manifest.hashes.'windows-admin-exec.ps1' -or [long]$request.deadline -gt $now+1815000){continue}
      $verified=Assert-AdminTicket -Request $request -Manifest $manifest -Now $now
      # Derive owner controls only from the administrator-pinned state path.
      # The request's stopPaths, if present, are deliberately ignored.
      Assert-AdminControlActive $state
      $nonceName=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$verified.claims.nonce))
      $noncePath=Join-Path $nonceRoot ($nonceName+'.json')
      if(Test-Path -LiteralPath $noncePath){$adminNonceReplayed=$true}else{Write-MaintenanceProtectedBytes -Path $noncePath -Bytes ([Text.Encoding]::UTF8.GetBytes(($verified.claims | ConvertTo-Json -Compress))) -ReaderSid $owner}
      $request.adminTicket=$null
      $request | Add-Member -NotePropertyName ticketSha256 -NotePropertyValue $verified.ticketSha256 -Force
      $launchHelper=$adminHelper
     }else{
     if($request.version -ne 1 -or $request.id -cne $id -or $request.ownerHash -notmatch '^[a-f0-9]{64}$' -or $request.helperSha256 -cne $manifest.hashes.'windows-maintenance.ps1' -or $request.plan -notin @('probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset','signed_driver_install','upgrade_diagnostics','admin_operation') -or $lease.id -cne $id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000 -or [long]$request.deadline -le $now -or [long]$request.deadline -gt $now+7260000){continue}
     if($request.plan -eq 'upgrade_diagnostics' -and $request.upgradeLibrarySha256 -cne $manifest.hashes.'windows-upgrade-evidence.ps1'){continue}
     if($request.plan -eq 'signed_driver_install'){
      $driverLibrary=Join-Path $PSScriptRoot 'windows-signed-driver.ps1'
      $driverUpdate=Join-Path $PSScriptRoot 'windows-driver-update.ps1'
      if($request.driverLibrarySha256 -cne $manifest.hashes.'windows-signed-driver.ps1' -or $request.driverUpdateSha256 -cne $manifest.hashes.'windows-driver-update.ps1' -or -not (Test-AdministratorOwnedPath $driverLibrary) -or -not (Test-AdministratorOwnedPath $driverUpdate)){continue}
      . $driverLibrary
      try{Assert-SignedDriverRequest $request}catch{continue}
     }elseif($request.plan -eq 'admin_operation'){
      $adminLibrary=Join-Path $PSScriptRoot 'windows-admin-operations.ps1'
      if($request.adminOperationsSha256 -cne $manifest.hashes.'windows-admin-operations.ps1' -or -not (Test-AdministratorOwnedPath $adminLibrary)){continue}
      . $adminLibrary
      try{$null=Assert-AdminOperation $request}catch{continue}
     }elseif($request.fingerprint -cne (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($request.plan)))){continue}
     $driverBlocked=($request.plan -in @('signed_driver_install','admin_operation')) -and (Test-UnresolvedDriverEffect)
     }
     # Claim and all privileged outputs are in administrator-owned storage.
     # Never create/overwrite a result, claim, or log under a user-controlled queue.
     New-MaintenanceProtectedDirectory -Path $job -ReaderSid $owner
     $request | Add-Member -NotePropertyName authorityRoot -NotePropertyValue $root -Force
     $request | Add-Member -NotePropertyName resultOwnerSid -NotePropertyValue $owner -Force
     $request | Add-Member -NotePropertyName brokerPid -NotePropertyValue $PID -Force
     $request | Add-Member -NotePropertyName brokerStartTicks -NotePropertyValue ([Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString()) -Force
     $request.stopPaths=@((Join-Path $state 'KILL_SWITCH'),(Join-Path $state 'PRIVATE_HUMAN'))
     $request | Add-Member -NotePropertyName processHostSha256 -NotePropertyValue $manifest.processHostSha256 -Force
     $request | Add-Member -NotePropertyName portableLibrarySha256 -NotePropertyValue $manifest.hashes.'windows-portable-os.ps1' -Force
     if($request.plan -eq 'admin_operation'){$request.adminOperationsSha256=$manifest.hashes.'windows-admin-operations.ps1'}
     if($request.plan -eq 'upgrade_diagnostics'){$request.upgradeLibrarySha256=$manifest.hashes.'windows-upgrade-evidence.ps1'}
     if($request.plan -eq 'signed_driver_install'){$request.driverLibrarySha256=$manifest.hashes.'windows-signed-driver.ps1';$request.driverUpdateSha256=$manifest.hashes.'windows-driver-update.ps1'}
     Write-MaintenanceProtectedJson -Path (Join-Path $job 'request.json') -Value $request -ReaderSid $owner
     if($adminNonceReplayed){Publish-OrphanReceipt -Job $job -Request $request;continue}
     if($driverBlocked){
      Write-MaintenanceProtectedJson -Path (Join-Path $job 'result.json') -Value ([ordered]@{version=1;id=$id;fingerprint=$request.fingerprint;plan=$request.plan;state='failed';reasonCode='MAINTENANCE_DRIVER_RECONCILIATION_REQUIRED';elevatedObserved=$true;steps=@();effectOutcome='not_dispatched';updatedAt=[DateTime]::UtcNow.ToString('o');requestedOutcomeVerified=$false}) -ReaderSid $owner
      continue
     }
     $hash=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $job 'request.json'))
     $system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
     if($launchHelper -match '["\r\n]' -or $job -match '["\r\n]'){throw 'MAINTENANCE_PATH_INVALID'}
     $arguments='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$launchHelper+'" '+$(if($request.version -eq 1){'-Mode Execute '}else{''})+'-TaskRoot "'+$job+'" -RequestSha256 '+$hash
     $activeJob=$job;$activeRequest=$request
     $child=Start-Process -FilePath (Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe') -ArgumentList $arguments -PassThru -WindowStyle Hidden
     $null=$child.Handle
     break
    } catch {
     if($activeJob -eq $job){Publish-MissingReceipt;$activeJob=$null;$activeRequest=$null}
     continue
    }
   }
  }
  Start-Sleep -Milliseconds 500
 }
} finally {
 if($null -ne $child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}
 if($null -ne $cursor){$cursor.Dispose()}
 if($held){$mutex.ReleaseMutex()};$mutex.Dispose()
}
