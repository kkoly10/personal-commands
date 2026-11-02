param([Parameter(Mandatory=$true)][string]$StateDirectory)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')

. (Join-Path $PSScriptRoot 'windows-maintenance-lifetime.ps1')

try{
 $buffer=New-Object char[] 4096;$inputText=New-Object Text.StringBuilder
 while(($n=[Console]::In.Read($buffer,0,$buffer.Length)) -gt 0){if($inputText.Length+$n -gt 2097152){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'};[void]$inputText.Append($buffer,0,$n)}
 $inputValue=ConvertFrom-Json -InputObject $inputText.ToString()
 if(@($inputValue.PSObject.Properties).Count -ne 2 -or $inputValue.version -ne 1 -or $inputValue.requests -isnot [array] -or $inputValue.requests.Count -lt 1 -or $inputValue.requests.Count -gt 10000){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $observed=Get-MaintenanceBrokerReadiness -StateDirectory $StateDirectory
 if($observed.storageVerified -ne $true){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $storage=[IO.Path]::GetFullPath([string]$observed.installRoot);$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 Assert-MaintenanceCanonicalPath (Join-Path $storage 'runs')
 if(-not (Test-AdministratorOwnedPath (Join-Path $storage 'runs'))){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 Reset-MaintenanceColdReadCache
 $seen=@{};$jobs=@(foreach($binding in $inputValue.requests){if(@($binding.PSObject.Properties).Count -ne 2 -or $seen.ContainsKey([string]$binding.id)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'};$seen[[string]$binding.id]=$true;Read-CompletedMaintenanceLifetime $StateDirectory $storage $owner $binding})
 Assert-MaintenanceColdReadCacheUnchanged
 [ordered]@{version=1;storageVerified=$true;jobs=$jobs}|ConvertTo-Json -Depth 5 -Compress
}catch{[Console]::Error.WriteLine('MAINTENANCE_LIFETIME_UNAVAILABLE');exit 1}
