$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class PcDesktop {
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseDesktop(IntPtr handle);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool GetUserObjectInformation(IntPtr handle, int index, System.Text.StringBuilder name, int length, out int needed);
}
'@
$inputData = [Console]::In.ReadToEnd() | ConvertFrom-Json
$desktopHandle = [PcDesktop]::OpenInputDesktop(0, $false, 1)
if ($desktopHandle -eq [IntPtr]::Zero) { throw 'WINDOWS_DESKTOP_LOCKED_OR_UNAVAILABLE' }
try {
  $desktopName = New-Object System.Text.StringBuilder 256
  $requiredLength = 0
  if (-not [PcDesktop]::GetUserObjectInformation($desktopHandle, 2, $desktopName, 512, [ref]$requiredLength) -or $desktopName.ToString() -ne 'Default') { throw 'WINDOWS_SECURE_DESKTOP_UNAVAILABLE' }
  $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bounds.Size)
    $bitmap.Save([string]$inputData.path, [System.Drawing.Imaging.ImageFormat]::Png)
    @{ width = $bounds.Width; height = $bounds.Height } | ConvertTo-Json -Compress
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
} finally { [void][PcDesktop]::CloseDesktop($desktopHandle) }
