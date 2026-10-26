param([Parameter(Mandatory=$true)][string]$StateDirectory)
$ErrorActionPreference='Stop'
# This entry point is launched only by the first-party local Control window.
# It has no agent/MCP route and never elevates itself. Windows must grant an
# administrator token to this process before any installation changes occur.
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
$state=[IO.Path]::GetFullPath($StateDirectory)
$profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)).TrimEnd('\')+'\'
if(-not $state.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase)){throw 'MAINTENANCE_OWNER_STATE_REQUIRED'}
$enrollment=Join-Path $state 'maintenance-executor.json'
if(Test-Path -LiteralPath $enrollment){
 $updater=Join-Path $PSScriptRoot 'update-windows-maintenance.ps1'
 if(-not (Test-Path -LiteralPath $updater)){throw 'MAINTENANCE_UPDATE_UNAVAILABLE_IN_RELEASE'}
 & $updater -StateDirectory $state
}else{
 & (Join-Path $PSScriptRoot 'install-windows-maintenance.ps1') -StateDirectory $state
}
