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
foreach($name in @('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1')){
 $file=Join-Path $PSScriptRoot $name
 if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'MAINTENANCE_SOURCE_CHANGED'}
}
if(-not (Test-AdministratorOwnedPath $hostFile) -or (Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.processHostSha256){throw 'MAINTENANCE_PROCESS_HOST_CHANGED'}
$adminReady=$manifest.adminTicketVersion -eq 1
if($adminReady){
 foreach($name in @('windows-admin-ticket.ps1','windows-admin-exec.ps1')){
  $file=Join-Path $PSScriptRoot $name
  if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'ADMIN_SOURCE_CHANGED'}
 }
 $nonceRoot=Join-Path $InstallRoot 'admin-nonces'
 if(-not (Test-AdministratorOwnedPath $nonceRoot)){throw 'ADMIN_NONCE_LEDGER_UNPROTECTED'}
 . (Join-Path $PSScriptRoot 'windows-admin-ticket.ps1')
}
$mutex=New-Object Threading.Mutex($false,('Global\PCMaintenanceBroker-'+$owner))
$held=$false;$child=$null;$activeJob=$null;$activeRequest=$null;$cursor=$null
function Publish-Heartbeat {
 $self=[Diagnostics.Process]::GetCurrentProcess()
 $status=[ordered]@{version=1;ownerSid=$owner;pid=$PID;startTicks=$self.StartTime.ToUniversalTime().Ticks.ToString();observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
 Write-MaintenanceProtectedJson -Path (Join-Path $InstallRoot 'status.json') -Value $status -ReaderSid $owner -Replace
}
function Publish-MissingReceipt {
 if($null -eq $activeJob -or (Test-Path -LiteralPath (Join-Path $activeJob 'result.json'))){return}
 $value=if($activeRequest.version -eq 2){[ordered]@{version=2;id=$activeRequest.id;cloudRequestId=$activeRequest.cloudRequestId;fingerprint=$activeRequest.cloudFingerprint;state='unknown';reasonCode='ADMIN_WORKER_EXIT_UNCONFIRMED';elevatedObserved=$true;updatedAt=[DateTime]::UtcNow.ToString('o');requestedOutcomeVerified=$false}}else{[ordered]@{version=1;id=$activeRequest.id;fingerprint=$activeRequest.fingerprint;plan=$activeRequest.plan;state='failed';reasonCode='MAINTENANCE_WORKER_EXIT_UNCONFIRMED';elevatedObserved=$true;steps=@();updatedAt=[DateTime]::UtcNow.ToString('o');requestedOutcomeVerified=$false}}
 Write-MaintenanceProtectedJson -Path (Join-Path $activeJob 'result.json') -Value $value -ReaderSid $owner
}
try {
 try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(-not $held){exit 0}
 while($true) {
  Publish-Heartbeat
  if($null -ne $child){$child.Refresh();if(-not $child.HasExited){Start-Sleep -Milliseconds 500;continue};$child.Dispose();$child=$null;Publish-MissingReceipt;$activeJob=$null;$activeRequest=$null}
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
     $launchHelper=$helper
     if($request.version -eq 2){
      if(-not $adminReady -or $request.helperSha256 -cne $manifest.hashes.'windows-admin-exec.ps1' -or [long]$request.deadline -gt $now+1815000){continue}
      $verified=Assert-AdminTicket -Request $request -Manifest $manifest -Now $now
      # Derive owner controls only from the administrator-pinned state path.
      # The request's stopPaths, if present, are deliberately ignored.
      Assert-AdminControlActive $state
      $nonceName=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$verified.claims.nonce))
      Write-MaintenanceProtectedBytes -Path (Join-Path $nonceRoot ($nonceName+'.json')) -Bytes ([Text.Encoding]::UTF8.GetBytes(($verified.claims | ConvertTo-Json -Compress))) -ReaderSid $owner
      $request.adminTicket=$null
      $request | Add-Member -NotePropertyName ticketSha256 -NotePropertyValue $verified.ticketSha256 -Force
      $launchHelper=$adminHelper
     }else{
      if($request.version -ne 1 -or $request.helperSha256 -cne $manifest.hashes.'windows-maintenance.ps1' -or $request.plan -notin @('probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset') -or [long]$request.deadline -gt $now+7260000){continue}
      if($request.fingerprint -cne (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($request.plan)))){continue}
     }
     # Claim and all privileged outputs are in administrator-owned storage.
     # Never create/overwrite a result, claim, or log under a user-controlled queue.
     New-MaintenanceProtectedDirectory -Path $job -ReaderSid $owner
     $request | Add-Member -NotePropertyName authorityRoot -NotePropertyValue $root -Force
     $request | Add-Member -NotePropertyName resultOwnerSid -NotePropertyValue $owner -Force
     $request | Add-Member -NotePropertyName brokerPid -NotePropertyValue $PID -Force
     $request | Add-Member -NotePropertyName brokerStartTicks -NotePropertyValue ([Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString()) -Force
     $request.stopPaths=@((Join-Path $state 'KILL_SWITCH'),(Join-Path $state 'PRIVATE_HUMAN'))
     $request.processHostSha256=$manifest.processHostSha256
     $request.portableLibrarySha256=$manifest.hashes.'windows-portable-os.ps1'
     Write-MaintenanceProtectedJson -Path (Join-Path $job 'request.json') -Value $request -ReaderSid $owner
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
