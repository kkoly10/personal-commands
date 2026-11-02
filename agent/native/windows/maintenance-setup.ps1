# Loaded only by the local Control window. This is a one-time OS setup
# handoff, never a maintenance task or a remote AI elevation capability.
function Test-PcPendingProtectedMaintenanceUpdate([string]$StateDir,[string]$ExpectedRoot,[string]$Sid) {
 try {
  $enrollmentPath=Join-Path $StateDir 'maintenance-executor.json'
  $enrollment=Read-MaintenanceJson $enrollmentPath 16384
  $taskName='PersonalCommands-Maintenance-'+$Sid
  if($enrollment.version -ne 1 -or $enrollment.ownerSid -cne $Sid -or $enrollment.taskName -cne $taskName -or [IO.Path]::GetFullPath($enrollment.installRoot) -ine $ExpectedRoot){return $false}
  $updates=Join-Path $ExpectedRoot 'updates'
  foreach($path in @((Split-Path $ExpectedRoot -Parent),$ExpectedRoot,(Join-Path $ExpectedRoot 'src'),(Join-Path $ExpectedRoot 'src\platform'),(Join-Path $ExpectedRoot 'runs'),(Join-Path $ExpectedRoot 'broker-manifest.json'),$updates)){
   if(-not (Test-AdministratorOwnedPath $path)){return $false}
  }
  foreach($directory in @(Get-ChildItem -LiteralPath $updates -Directory -Force)){
   $journalPath=Join-Path $directory.FullName 'journal.json'
   if(-not (Test-Path -LiteralPath $journalPath)){continue}
   if(-not (Test-AdministratorOwnedPath $directory.FullName) -or -not (Test-AdministratorOwnedPath $journalPath)){continue}
   $journal=Read-MaintenanceJson $journalPath 16384
   if($journal.version -eq 1 -and $journal.state -ceq 'pending' -and $journal.ownerSid -ceq $Sid -and $journal.installRoot -ieq $ExpectedRoot -and $journal.taskName -ceq $taskName){return $true}
  }
 }catch{return $false}
 return $false
}
function Test-PcExistingMaintenanceSetup {
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
 if(Test-Path -LiteralPath $root){return $true}
 try{return [bool](Get-ScheduledTask -TaskName ('PersonalCommands-Maintenance-'+$sid) -ErrorAction Stop)}
 catch{
  if($_.FullyQualifiedErrorId -ceq 'CmdletizationQuery_NotFound_TaskName,Get-ScheduledTask' -and $_.CategoryInfo.Category -eq [Management.Automation.ErrorCategory]::ObjectNotFound){return $false}
  return $true # An unavailable lookup cannot authorize another setup prompt.
 }
}
function Get-PcMaintenanceSetupView([string]$StateDir,[string]$AgentRoot) {
 $helper=Join-Path $AgentRoot 'src\platform\windows-maintenance-readiness.ps1'
 if(-not (Test-Path -LiteralPath $helper)){return @{ready=$false;message='Administrator maintenance is unavailable in this release.'}}
 . $helper
 $observed=Get-MaintenanceBrokerReadiness -StateDirectory $StateDir
 $source=Join-Path $AgentRoot 'src\platform\windows-maintenance.ps1'
 $hash=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash.ToLowerInvariant()
 if($observed.ready -eq $true){
  if($observed.sourceSha256 -ceq $hash){return @{ready=$true;available=$true;action='none';message='Administrator maintenance is ready; no setup prompt is needed.'}}
 }
 if($observed.storageVerified -eq $true -and $observed.reasonCode -ceq 'WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'){
  $installed=Join-Path $observed.installRoot 'src\platform\windows-maintenance.ps1'
  if((Get-FileHash -LiteralPath $installed -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $hash){return @{ready=$false;available=$true;action='wake';message='Administrator maintenance can reconnect without setup.'}}
 }
 if(Test-Path -LiteralPath (Join-Path $StateDir 'maintenance-executor.json')){
  if($observed.storageVerified -ne $true){
   $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
   $root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
   if(-not (Test-PcPendingProtectedMaintenanceUpdate -StateDir $StateDir -ExpectedRoot $root -Sid $sid)){return @{ready=$false;available=$false;message='Maintenance enrollment cannot be verified; local repair is needed.'}}
  }
  if(-not (Test-Path -LiteralPath (Join-Path $AgentRoot 'scripts\update-windows-maintenance.ps1'))){return @{ready=$false;available=$false;message='Maintenance update is unavailable in this release.'}}
  return @{ready=$false;available=$true;action='update';message="Administrator maintenance needs one local update using this Windows account's administrator token."}
 }
 # A missing local enrollment is not proof that this owner's fixed setup is absent.
 if(Test-PcExistingMaintenanceSetup){return @{ready=$false;available=$false;message='Existing administrator setup needs local repair.'}}
 return @{ready=$false;available=$true;action='install';message="Administrator maintenance needs one local setup using this Windows account's administrator token."}
}
function Invoke-PcMaintenanceSetup([string]$StateDir,[string]$AgentRoot) {
 $state=[IO.Path]::GetFullPath($StateDir)
 $root=[IO.Path]::GetFullPath($AgentRoot)
 if($state -match '["\r\n]' -or $root -match '["\r\n]'){throw 'MAINTENANCE_PATH_INVALID'}
 $view=Get-PcMaintenanceSetupView -StateDir $state -AgentRoot $root
 if($view.ready){return @{ready=$true;alreadyReady=$true;message=$view.message}}
 if($view.available -ne $true){throw 'MAINTENANCE_SETUP_UNAVAILABLE_IN_RELEASE'}
 if($view.action -eq 'wake'){
  $wake=Join-Path $root 'src\platform\windows-maintenance-wake.ps1'
  & $wake -StateDirectory $state | Out-Null
  $after=Get-PcMaintenanceSetupView -StateDir $state -AgentRoot $root
  if(-not $after.ready){throw 'MAINTENANCE_WAKE_READBACK_FAILED'}
  return @{ready=$true;alreadyReady=$false;newElevationRequested=$false;message=$after.message}
 }
 $script=Join-Path $root 'scripts\setup-windows-maintenance.ps1'
 if(-not (Test-Path -LiteralPath $script)){throw 'MAINTENANCE_SETUP_UNAVAILABLE_IN_RELEASE'}
 if((Test-Path -LiteralPath (Join-Path $state 'maintenance-executor.json')) -and -not (Test-Path -LiteralPath (Join-Path $root 'scripts\update-windows-maintenance.ps1'))){throw 'MAINTENANCE_UPDATE_UNAVAILABLE_IN_RELEASE'}
 $system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
 $start=New-Object Diagnostics.ProcessStartInfo
 $start.FileName=Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe'
 $start.Arguments='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$script+'" -StateDirectory "'+$state+'"'
 $start.Verb='runas';$start.UseShellExecute=$true
 try{$process=[Diagnostics.Process]::Start($start)}catch [System.ComponentModel.Win32Exception]{
  if($_.Exception.NativeErrorCode -eq 1223){throw 'WINDOWS_ADMINISTRATOR_SETUP_DECLINED'}
  throw 'WINDOWS_ADMINISTRATOR_SETUP_FAILED'
 }
 if($null -eq $process){throw 'WINDOWS_ADMINISTRATOR_SETUP_FAILED'}
 try{$process.WaitForExit();$exitCode=$process.ExitCode}finally{$process.Dispose()}
 if($exitCode -ne 0){throw 'WINDOWS_ADMINISTRATOR_SETUP_FAILED'}
 $after=Get-PcMaintenanceSetupView -StateDir $state -AgentRoot $root
 if(-not $after.ready){throw 'MAINTENANCE_SETUP_READBACK_FAILED'}
 return @{ready=$true;alreadyReady=$false;message=$after.message}
}
