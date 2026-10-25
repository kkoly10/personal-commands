param([Parameter(Mandatory=$true)][string]$Library,[Parameter(Mandatory=$true)][string]$OutputRoot)
$ErrorActionPreference='Stop'
. $Library
$fixtureRoot=[IO.Path]::GetFullPath($OutputRoot).TrimEnd('\')+'\'
# Only the administrator ACL creation/check is substituted. The production
# JSON/temporary-file/atomic-replacement function below is executed unchanged
# against a real Windows filesystem. This is not privileged acceptance.
function Test-AdministratorOwnedPath([string]$Path) {
  return [IO.Path]::GetFullPath($Path).StartsWith($fixtureRoot,[StringComparison]::OrdinalIgnoreCase)
}
function Write-MaintenanceProtectedBytes([string]$Path,[byte[]]$Bytes,[string]$ReaderSid) {
  if(-not (Test-AdministratorOwnedPath $Path)){throw 'FIXTURE_PATH_OUTSIDE_ROOT'}
  $handle=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$handle.Write($Bytes,0,$Bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
}
$target=Join-Path $OutputRoot 'status.json'
Write-MaintenanceProtectedJson -Path $target -Value @{sequence=0} -ReaderSid 'fixture'
for($sequence=1;$sequence -le 20;$sequence++) {
  Write-MaintenanceProtectedJson -Path $target -Value @{sequence=$sequence} -ReaderSid 'fixture' -Replace
  if((Read-MaintenanceJson $target).sequence -ne $sequence){throw 'HEARTBEAT_NOT_REPLACED'}
}
if(@(Get-ChildItem -LiteralPath $OutputRoot -Filter '*.tmp').Count -ne 0){throw 'TEMPORARY_FILE_LEAKED'}
[ordered]@{updates=20;finalSequence=(Read-MaintenanceJson $target).sequence;temporaryFiles=0;productionReplacementExecuted=$true;administratorInstallationTested=$false} | ConvertTo-Json -Compress
