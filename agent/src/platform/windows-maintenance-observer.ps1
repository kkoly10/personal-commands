param([Parameter(Mandatory=$true)][string]$StateDirectory)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')

function Read-ObservationProtectedJson([string]$Path,[int]$Maximum) {
 Assert-MaintenanceCanonicalPath $Path
 if(-not (Test-AdministratorOwnedPath $Path)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 return Read-MaintenanceJson $Path $Maximum
}
function Read-CompletedMaintenanceLifetime([string]$State,[string]$Storage,[string]$Owner,$Binding) {
 if([string]$Binding.id -cnotmatch '^[a-f0-9]{64}$' -or [string]$Binding.requestSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $id=[string]$Binding.id;$localRoot=Join-Path $State ('maintenance\'+$id);$localBytes=Read-MaintenanceBytes (Join-Path $localRoot 'request.json') 131072
 if((Get-MaintenanceBytesHash $localBytes) -cne $Binding.requestSha256){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $local=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($localBytes))
 if($local.id -cne $id -or $local.version -notin @(1,2) -or $local.executorBasis -cne 'existing_enrolled_executor' -or [string]$local.ownerHash -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $job=Join-Path $Storage ('runs\'+$id);$resultPath=Join-Path $job 'result.json';$protectedRequestPath=Join-Path $job 'request.json'
 $absent=[ordered]@{id=$id;requestSha256=[string]$Binding.requestSha256;state='absent';completed=$false;executionEnded=$false}
 if(-not (Test-Path -LiteralPath $job)){return $absent}
 Assert-MaintenanceCanonicalPath $job
 if(-not (Test-AdministratorOwnedPath $job)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 if(-not (Test-Path -LiteralPath $protectedRequestPath)){return $absent}
 $request=Read-ObservationProtectedJson $protectedRequestPath 131072
 if($request.id -cne $id -or $request.version -ne $local.version -or $request.resultOwnerSid -cne $Owner -or [IO.Path]::GetFullPath([string]$request.authorityRoot) -ine [IO.Path]::GetFullPath($localRoot)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 # The broker copies the original request, then replaces only these fields
 # with enrolled values. Compare every other original property inside this
 # helper; never return command arguments, tickets, or credentials to callers.
 foreach($property in $local.PSObject.Properties){
  if($property.Name -in @('stopPaths','processHostSha256','portableLibrarySha256')){continue}
  if($local.version -eq 2 -and $property.Name -ceq 'adminTicket'){
   if($property.Value -isnot [string] -or $property.Value.Length -gt 8192 -or $property.Value -cnotmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' -or $null -ne $request.adminTicket -or $request.ticketSha256 -cne (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($property.Value)))){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
   continue
  }
  $other=$request.PSObject.Properties[$property.Name]
  if($null -eq $other -or (ConvertTo-Json -InputObject $property.Value -Depth 20 -Compress) -cne (ConvertTo-Json -InputObject $other.Value -Depth 20 -Compress)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 }
 if(-not (Test-Path -LiteralPath $resultPath)){return $absent}
 $result=Read-ObservationProtectedJson $resultPath 32768
 if($result.version -ne $request.version -or $result.id -cne $id -or $result.elevatedObserved -isnot [bool] -or $result.elevatedObserved -ne $true -or $result.state -cnotin @('submitted','running','completed','failed','cancelled','unknown','reconciliation_required')){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 if($result.updatedAt -isnot [string] -or $result.updatedAt.Length -gt 40){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 try{$null=[DateTimeOffset]::Parse($result.updatedAt,[Globalization.CultureInfo]::InvariantCulture)}catch{throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $executionEnded=($result.state -ceq 'completed')
 if($request.version -eq 2){
  if($request.tool -cne 'system.admin.exec' -or [string]$local.adminTicket -cnotmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' -or [string]$request.cloudRequestId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or [string]$request.cloudFingerprint -cnotmatch '^[a-f0-9]{64}$' -or $result.cloudRequestId -cne $request.cloudRequestId -or $result.fingerprint -cne $request.cloudFingerprint){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  # Historical protocol pin: this exact helper emits ADMIN_COMMAND_FAILED only
  # after WaitForExit. The exact ProcessHost contract2 binary can return125 for
  # its own uncertain cleanup, so that code and NTSTATUS failures stay blocked.
  # Preserve these historical pins when newer executor implementations ship.
  $knownFailedExit=$result.state -ceq 'failed' -and $result.reasonCode -ceq 'ADMIN_COMMAND_FAILED' -and
   $request.helperSha256 -ceq '41b25b0981f1762bacdadf5d535b2ab920bea3693226bd081e410a051df0376c' -and
   $request.processHostSha256 -ceq 'ffcb8f2a138300c17acf976e8b24cdebabd8d6b839e098487d835799b9683bef' -and
   ($result.exitCode -is [int] -or $result.exitCode -is [long]) -and $result.exitCode -gt 0 -and $result.exitCode -le 2147483647 -and $result.exitCode -notin @(125,3010)
  if($result.state -ceq 'completed' -and (($result.exitCode -isnot [int] -and $result.exitCode -isnot [long]) -or $result.exitCode -notin @(0,3010))){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  if(($executionEnded -or $knownFailedExit) -and ($result.payloadBytesVerified -isnot [bool] -or $result.payloadBytesVerified -ne $true -or [string]$result.stdoutSha256 -cnotmatch '^[a-f0-9]{64}$' -or [string]$result.stderrSha256 -cnotmatch '^[a-f0-9]{64}$' -or $result.completionScope -cne 'ADMIN_PROCESS_EXIT')){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  if($knownFailedExit){$executionEnded=$true}
 }else{
  $commands=@{probe=@();image_check=@('dism.exe');image_scan=@('dism.exe');image_repair=@('dism.exe');system_verify=@('sfc.exe');system_repair=@('dism.exe','sfc.exe');portable_os_reset=@('registry.portable_os_reset');signed_driver_install=@('windows.driver_update');upgrade_diagnostics=@('windows.upgrade_diagnostics');admin_operation=@('windows.admin_operation')}
  if(-not $commands.ContainsKey([string]$request.plan) -or [string]$request.fingerprint -cnotmatch '^[a-f0-9]{64}$' -or $result.plan -cne $request.plan -or $result.fingerprint -cne $request.fingerprint -or $result.steps -isnot [array] -or $result.steps.Count -gt $commands[$request.plan].Count){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  if($result.state -ceq 'completed'){
   $scope=if($request.plan -ceq 'signed_driver_install'){'DEVICE_AND_DRIVER_ASSOCIATION_READBACK'}elseif($request.plan -ceq 'upgrade_diagnostics'){'WINDOWS_UPGRADE_DIAGNOSTIC_SNAPSHOT'}elseif($request.plan -ceq 'admin_operation'){'EXACT_ADMIN_TARGET_READBACK'}else{'OS_COMMAND_EXIT'}
   if($result.steps.Count -ne $commands[$request.plan].Count -or $result.completionScope -cne $scope){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
   for($i=0;$i -lt $result.steps.Count;$i++){$step=$result.steps[$i];if($step.index -ne $i -or $step.command -cne $commands[$request.plan][$i] -or ($step.exitCode -isnot [int] -and $step.exitCode -isnot [long]) -or $step.exitCode -notin @(0,3010)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}}
  }
 }
 # Generic failed/unknown receipts can precede helper finally-cleanup. Ended
 # invocation lifetime never upgrades a failed or uncertain effect to success.
 return [ordered]@{id=$id;requestSha256=[string]$Binding.requestSha256;state=[string]$result.state;completed=($result.state -ceq 'completed');executionEnded=[bool]$executionEnded}
}

try{
 $buffer=New-Object char[] 4096;$inputText=New-Object Text.StringBuilder
 while(($n=[Console]::In.Read($buffer,0,$buffer.Length)) -gt 0){if($inputText.Length+$n -gt 2097152){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'};[void]$inputText.Append($buffer,0,$n)}
 $inputValue=ConvertFrom-Json -InputObject $inputText.ToString()
 if($inputValue.version -ne 1 -or $inputValue.requests -isnot [array] -or $inputValue.requests.Count -lt 1 -or $inputValue.requests.Count -gt 10000){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $observed=Get-MaintenanceBrokerReadiness -StateDirectory $StateDirectory
 if($observed.storageVerified -ne $true){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $storage=[IO.Path]::GetFullPath([string]$observed.installRoot);$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 Assert-MaintenanceCanonicalPath (Join-Path $storage 'runs')
 if(-not (Test-AdministratorOwnedPath (Join-Path $storage 'runs'))){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $seen=@{};$jobs=@(foreach($binding in $inputValue.requests){if($seen.ContainsKey([string]$binding.id)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'};$seen[[string]$binding.id]=$true;Read-CompletedMaintenanceLifetime $StateDirectory $storage $owner $binding})
 [ordered]@{version=1;storageVerified=$true;jobs=$jobs}|ConvertTo-Json -Depth 5 -Compress
}catch{[Console]::Error.WriteLine('MAINTENANCE_LIFETIME_UNAVAILABLE');exit 1}
