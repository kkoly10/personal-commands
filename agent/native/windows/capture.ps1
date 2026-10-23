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
if($inputData.action -eq 'preview'){
 $maximum=[int]$inputData.maximumDimension
 if($maximum -notin @(1800,1200,800,400)){throw 'SCREEN_PREVIEW_DIMENSION_INVALID'}
 $source=[System.Drawing.Image]::FromFile([string]$inputData.source)
 try{
  $ratio=[Math]::Min(1.0,$maximum/[double][Math]::Max($source.Width,$source.Height))
  $width=[Math]::Max(1,[int][Math]::Floor($source.Width*$ratio));$height=[Math]::Max(1,[int][Math]::Floor($source.Height*$ratio))
  $preview=New-Object System.Drawing.Bitmap $width,$height
  $graphics=[System.Drawing.Graphics]::FromImage($preview)
  try{
   $graphics.Clear([System.Drawing.Color]::White)
   $graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
   $graphics.DrawImage($source,0,0,$width,$height)
   $codec=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|Where-Object {$_.MimeType -eq 'image/jpeg'}
   $parameters=New-Object System.Drawing.Imaging.EncoderParameters 1
   try{$parameters.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality),([long]65);$preview.Save([string]$inputData.path,$codec,$parameters)}finally{$parameters.Dispose()}
   @{width=$width;height=$height}|ConvertTo-Json -Compress
  }finally{$graphics.Dispose();$preview.Dispose()}
 }finally{$source.Dispose()}
 return
}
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
    @{ width = $bounds.Width; height = $bounds.Height; x=$bounds.Left; y=$bounds.Top; coordinateSpace='physical_screen_pixels' } | ConvertTo-Json -Compress
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
} finally { [void][PcDesktop]::CloseDesktop($desktopHandle) }
