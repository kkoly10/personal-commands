param([Parameter(Mandatory=$true)][string]$TaskRoot,[Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$RequestSha256)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
. (Join-Path $PSScriptRoot 'windows-admin-ticket.ps1')
Assert-MaintenanceCanonicalPath $TaskRoot
if(-not (Test-AdministratorOwnedPath $TaskRoot)){throw 'ADMIN_SPOOL_UNPROTECTED'}
$bytes=Read-MaintenanceBytes (Join-Path $TaskRoot 'request.json') 131072
if((Get-MaintenanceBytesHash $bytes) -cne $RequestSha256){throw 'ADMIN_REQUEST_CHANGED'}
$request=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes))
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$installRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$manifest=Read-MaintenanceJson (Join-Path $installRoot 'broker-manifest.json') 16384
if($manifest.version -ne 2 -or $manifest.ownerSid -cne $owner -or $manifest.adminTicketVersion -ne 1 -or
 $request.version -ne 2 -or $request.tool -cne 'system.admin.exec' -or $request.resultOwnerSid -cne $owner -or
 $request.executorBasis -cne 'existing_enrolled_executor' -or $request.id -notmatch '^[a-f0-9]{64}$' -or
 [IO.Path]::GetFullPath($TaskRoot) -ine (Join-Path $installRoot ('runs\'+$request.id)) -or
 [IO.Path]::GetFullPath($request.authorityRoot) -ine (Join-Path $manifest.stateDirectory ('maintenance\'+$request.id)) -or
 $request.helperSha256 -cne $manifest.hashes.'windows-admin-exec.ps1' -or
 (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.helperSha256 -or
 $request.ticketSha256 -notmatch '^[a-f0-9]{64}$'){throw 'ADMIN_EXECUTOR_BINDING_INVALID'}
$state=[IO.Path]::GetFullPath($manifest.stateDirectory)
$authorityRoot=[IO.Path]::GetFullPath($request.authorityRoot)
$args=ConvertFrom-Json -InputObject ([string]$request.adminArgsCanonical)
$child=$null;$mutex=$null;$mutexHeld=$false;$started=$false;$payloadLocks=$null
function Save-AdminResult([string]$State,[string]$Reason,[object]$Code=$null) {
 $out=Join-Path $TaskRoot 'stdout.txt';$err=Join-Path $TaskRoot 'stderr.txt'
 $value=[ordered]@{version=2;id=$request.id;cloudRequestId=$request.cloudRequestId;fingerprint=$request.cloudFingerprint;
  state=$State;reasonCode=$Reason;exitCode=$Code;elevatedObserved=[bool](Get-ProcessElevation $PID);
  stdoutSha256=$(if(Test-Path -LiteralPath $out){(Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null});
  stderrSha256=$(if(Test-Path -LiteralPath $err){(Get-FileHash -LiteralPath $err -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null});
  payloadBytesVerified=($null -ne $payloadLocks -and $payloadLocks.verified);restartRequired=($Code -eq 3010);updatedAt=[DateTime]::UtcNow.ToString('o');completionScope='ADMIN_PROCESS_EXIT';requestedOutcomeVerified=$false}
 Write-MaintenanceProtectedJson -Path (Join-Path $TaskRoot 'result.json') -Value $value -ReaderSid $owner -Replace
}
function Stop-Reason {
 try{Assert-AdminControlActive $state}catch{return 'OWNER_CONTROL_STOPPED'}
 try{
  $lease=Read-MaintenanceJson (Join-Path $authorityRoot 'lease.json') 8192
  $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if($request.leaseRequired -ne $true -or $lease.id -cne $request.id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000){return 'ADMIN_AUTHORITY_LEASE_EXPIRED'}
 }catch{return 'ADMIN_AUTHORITY_LEASE_UNAVAILABLE'}
 if(Test-Path -LiteralPath (Join-Path $authorityRoot 'cancel')){return 'TASK_CANCELLED'}
 if([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$request.deadline){return 'ADMIN_DEADLINE_EXCEEDED'}
 try{$parent=[Diagnostics.Process]::GetProcessById([int]$request.parentPid);if($parent.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$request.parentStartTicks){return 'RUNTIME_OWNER_CHANGED'}}catch{return 'RUNTIME_OWNER_GONE'}
 try{$broker=[Diagnostics.Process]::GetProcessById([int]$request.brokerPid);if($broker.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$request.brokerStartTicks){return 'ADMIN_EXECUTOR_CHANGED'}}catch{return 'ADMIN_EXECUTOR_GONE'}
 return ''
}
try {
 $reason=Stop-Reason;if($reason){Save-AdminResult 'cancelled' $reason;exit 0}
 if(-not (Get-ProcessElevation $PID)){Save-AdminResult 'failed' 'WINDOWS_ADMINISTRATOR_TOKEN_REQUIRED';exit 0}
 try{Write-MaintenanceProtectedBytes -Path (Join-Path $TaskRoot 'execution.claim') -Bytes ([Text.Encoding]::UTF8.GetBytes($request.id)) -ReaderSid $owner}catch{exit 0}
 $mutex=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance')
 try{$mutexHeld=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$mutexHeld=$true}
 if(-not $mutexHeld){Save-AdminResult 'failed' 'ADMIN_EXECUTOR_BUSY';exit 0}
 $reason=Stop-Reason;if($reason){Save-AdminResult 'cancelled' $reason;exit 0}
 $processHost=Join-Path $installRoot 'bin\windows\ProcessHost.exe'
 if(-not (Test-AdministratorOwnedPath $processHost) -or (Get-FileHash -LiteralPath $processHost -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.processHostSha256){throw 'ADMIN_PROCESS_HOST_CHANGED'}
 $exe=[IO.Path]::GetFullPath([string]$args.executable)
 Assert-MaintenanceCanonicalPath $exe
 if((Get-Item -LiteralPath $exe -Force).PSIsContainer){throw 'ADMIN_EXECUTABLE_INVALID'}
 $cwd=if($null -ne $args.cwd){[IO.Path]::GetFullPath([string]$args.cwd)}else{$null}
 $payloadLocks=Open-AdminPayloadLocks $args
 if($null -ne $cwd){Assert-MaintenanceCanonicalPath $cwd;if(-not (Get-Item -LiteralPath $cwd -Force).PSIsContainer){throw 'ADMIN_WORKING_DIRECTORY_INVALID'}}
 $self=[Diagnostics.Process]::GetCurrentProcess()
 $input=[ordered]@{executable=$exe;args=@($args.arguments);workingDirectory=$cwd;memoryLimitMb=0;visible=$false;ownerPid=$PID;ownerStartTimeUtcTicks=$self.StartTime.ToUniversalTime().Ticks.ToString()}
 $launch=Join-Path $TaskRoot 'process.request.json';$out=Join-Path $TaskRoot 'stdout.txt';$err=Join-Path $TaskRoot 'stderr.txt'
 Write-MaintenanceProtectedJson -Path $launch -Value $input -ReaderSid $owner
 Write-MaintenanceProtectedBytes -Path $out -Bytes ([byte[]]@()) -ReaderSid $owner
 Write-MaintenanceProtectedBytes -Path $err -Bytes ([byte[]]@()) -ReaderSid $owner
 $reason=Stop-Reason;if($reason){Save-AdminResult 'cancelled' $reason;exit 0}
 Save-AdminResult 'running' ''
 if($processHost -match '["\r\n]' -or $launch -match '["\r\n]'){throw 'ADMIN_PATH_INVALID'}
 $started=$true # Dispatch may occur even when the launch acknowledgement is lost.
 $child=Start-Process -FilePath $processHost -ArgumentList ('--request-file "'+$launch+'"') -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -WindowStyle Hidden
 $null=$child.Handle;$started=$true
 while(-not $child.HasExited){
  $reason=Stop-Reason
  if($reason){$child.Kill();$child.WaitForExit();Save-AdminResult 'unknown' $reason;exit 0}
  foreach($log in @($out,$err)){if(-not (Test-AdministratorOwnedPath $log) -or (Get-Item -LiteralPath $log).Length -gt 8388608){$child.Kill();$child.WaitForExit();throw 'ADMIN_OUTPUT_LIMIT'}}
  Start-Sleep -Milliseconds 250;$child.Refresh()
 }
 $child.WaitForExit();$code=$child.ExitCode
 if($code -eq 0 -or $code -eq 3010){Save-AdminResult 'completed' '' $code}else{Save-AdminResult 'failed' 'ADMIN_COMMAND_FAILED' $code}
}catch{
 $reason=if($_.Exception.Message -match '^(ADMIN|OWNER|WINDOWS)_[A-Z_]+$'){$_.Exception.Message}else{'ADMIN_EXECUTION_FAILED'}
 Save-AdminResult $(if($started){'unknown'}else{'failed'}) $reason
 exit 1
}finally{
 if($null -ne $child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}
 Close-AdminPayloadLocks $payloadLocks
 if($mutexHeld){try{$mutex.ReleaseMutex()}catch{}};if($null -ne $mutex){$mutex.Dispose()}
}
