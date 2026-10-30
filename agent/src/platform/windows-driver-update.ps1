param(
 [Parameter(Mandatory=$true)][string]$Inf,
 [Parameter(Mandatory=$true)][string]$HardwareId,
 [Parameter(Mandatory=$true)][string]$InstanceId,
 [Parameter(Mandatory=$true)][string]$TaskRoot
)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
. (Join-Path $PSScriptRoot 'windows-signed-driver.ps1')
if($HardwareId -cnotmatch '^[A-Z0-9_-]+\\[A-Z0-9_&.-]{3,192}$' -or $InstanceId -match '["\x00-\x1f]' -or $InstanceId.Length -gt 512){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
Assert-MaintenanceCanonicalPath $TaskRoot
Assert-MaintenanceCanonicalPath $Inf
if(-not (Test-AdministratorOwnedPath $TaskRoot) -or -not (Test-AdministratorOwnedPath $Inf) -or -not $Inf.StartsWith(($TaskRoot.TrimEnd('\')+'\driver-package\'),[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetExtension($Inf) -ine '.inf'){throw 'MAINTENANCE_DRIVER_SOURCE_CHANGED'}
$target=Get-TargetDriverDevice -HardwareId $HardwareId
if($target.PNPDeviceID -ine $InstanceId -or [int]$target.ConfigManagerErrorCode -notin @(0,28)){throw 'MAINTENANCE_DRIVER_TARGET_CHANGED'}
# This fixed OS API targets exactly the requested hardware ID. Unlike
# pnputil /add-driver /install it does not select every model in the INF.
# NONINTERACTIVE refuses UI in this headless worker; a failed call is never
# automatically retried because Windows may have changed a device first.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PcScopedDriverUpdate {
  [DllImport("newdev.dll", EntryPoint="UpdateDriverForPlugAndPlayDevicesW", CharSet=CharSet.Unicode, SetLastError=true)]
  [return: MarshalAs(UnmanagedType.Bool)]
  public static extern bool Apply(IntPtr parent, string hardwareId, string infPath, uint flags, [MarshalAs(UnmanagedType.Bool)] out bool reboot);
  public static int LastError() { return Marshal.GetLastWin32Error(); }
}
'@
$reboot=$false
$accepted=[PcScopedDriverUpdate]::Apply([IntPtr]::Zero,$HardwareId,$Inf,4,[ref]$reboot)
if(-not $accepted){throw ('MAINTENANCE_DRIVER_OS_REJECTED_'+[PcScopedDriverUpdate]::LastError())}
if($reboot){exit 3010}
exit 0
