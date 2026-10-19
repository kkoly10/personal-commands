$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.Encoding]::UTF8
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$request=[Console]::In.ReadToEnd() | ConvertFrom-Json
$result=switch($request.action){
 'process_identity' { $workerId=[uint32]$request.pid;$process=Get-CimInstance Win32_Process -Filter "ProcessId=$workerId";if($process){@{pid=$process.ProcessId;executable=$process.ExecutablePath;commandLine=$process.CommandLine}}else{@{pid=$null}} }
 'processes' { @{processes=@(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First ([Math]::Min(1000,[Math]::Max(1,$request.limit))) | ForEach-Object { @{pid=$_.Id;name=$_.ProcessName;workingSetBytes=$_.WorkingSet64;cpuSeconds=$_.CPU} })} }
 'storage' { @{volumes=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { @{path=$_.DeviceID+'\';totalBytes=[long]$_.Size;availableBytes=[long]$_.FreeSpace;usedBytes=[long]$_.Size-[long]$_.FreeSpace} })} }
 'resources' { $memory=Get-CimInstance Win32_OperatingSystem; @{ramTotalMiB=[Math]::Round($memory.TotalVisibleMemorySize/1024);ramUnusedMiB=[Math]::Round($memory.FreePhysicalMemory/1024);processes=@(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 12 | ForEach-Object { @{pid=$_.Id;name=$_.ProcessName;workingSetBytes=$_.WorkingSet64} });accounting='Working set can include shared pages; do not sum it as physical RAM.'} }
 'battery' { @{batteries=@(Get-CimInstance Win32_Battery | ForEach-Object { @{name=$_.Name;percent=$_.EstimatedChargeRemaining;status=$_.BatteryStatus;estimatedMinutes=$_.EstimatedRunTime} })} }
 'inventory' { $keys=@('HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'); @{apps=@(Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object DisplayName | Select-Object -First ([Math]::Min(1000,[Math]::Max(1,$request.limit))) | ForEach-Object { @{name=$_.DisplayName;version=$_.DisplayVersion;publisher=$_.Publisher;installLocation=$_.InstallLocation} })} }
 'signature' { $signature=Get-AuthenticodeSignature -LiteralPath $request.path; @{path=$request.path;status=[string]$signature.Status;publisher=if($signature.SignerCertificate){$signature.SignerCertificate.Subject}else{$null}} }
 'trash' { Add-Type -AssemblyName Microsoft.VisualBasic; if(Test-Path -LiteralPath $request.path -PathType Container){[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($request.path,'OnlyErrorDialogs','SendToRecycleBin')}else{[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($request.path,'OnlyErrorDialogs','SendToRecycleBin')}; @{trashed=$true;path=$request.path;existsAfter=(Test-Path -LiteralPath $request.path)} }
 default {throw 'WINDOWS_SYSTEM_ACTION_UNSUPPORTED'}
}
$result | ConvertTo-Json -Depth 10 -Compress
