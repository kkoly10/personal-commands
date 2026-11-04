$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.Encoding]::UTF8
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$request=[Console]::In.ReadToEnd() | ConvertFrom-Json
$result=switch($request.action){
 'native_launch_diagnostics' {
  # Only this product's three native executors, only recent enforcement events.
  $rows=New-Object Collections.Generic.List[object];$reader=$null
  try{
   $query=New-Object Diagnostics.Eventing.Reader.EventLogQuery 'Microsoft-Windows-CodeIntegrity/Operational',([Diagnostics.Eventing.Reader.PathType]::LogName),'*[System[(EventID=3033 or EventID=3077) and TimeCreated[timediff(@SystemTime) <= 1800000]]]'
   $query.ReverseDirection=$true;$reader=New-Object Diagnostics.Eventing.Reader.EventLogReader $query
   $suffix=([IO.Path]::Combine($env:USERPROFILE,'PersonalCommands')).Substring(2).TrimEnd('\')+'\';$count=0
   while($count -lt 256 -and $rows.Count -lt 16){
    $record=$reader.ReadEvent([TimeSpan]::FromSeconds(1));if(-not $record){break};$count++
    try{
     $xml=[xml]$record.ToXml();$data=@{};foreach($field in $xml.Event.EventData.Data){if($field.Name){$data[[string]$field.Name]=[string]$field.'#text'}}
     $file=[string]$data['FileName'];$name=[IO.Path]::GetFileName($file)
     if($name -notin @('DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe') -or $file.IndexOf($suffix,[StringComparison]::OrdinalIgnoreCase) -lt 0){continue}
     $rows.Add(@{eventId=$record.Id;at=$record.TimeCreated.ToUniversalTime().ToString('o');component=$name;recordId=$record.RecordId})
    }finally{$record.Dispose()}
   }
   @{state='observed';events=@($rows.ToArray());limited=($count -ge 256 -or $rows.Count -ge 16)}
  }catch [UnauthorizedAccessException]{@{state='access_denied'}}catch{@{state='unavailable'}}finally{if($reader){$reader.Dispose()}}
 }
 'connection_crashes' {
  # Fixed first-party diagnostic, not an arbitrary event-log/XPath interface.
  $failures=@($request.failures)
  if($failures.Count -lt 1 -or $failures.Count -gt 4){throw 'CRASH_QUERY_INVALID'}
  $events=New-Object Collections.Generic.List[object]
  $limited=$false;$clock=[Diagnostics.Stopwatch]::StartNew();$scanned=0;$nodeCandidates=0;$pidMismatches=0
  try{
   foreach($failure in $failures){
    if([long]$failure.pid -lt 2 -or [long]$failure.pid -gt [int]::MaxValue){throw 'CRASH_QUERY_INVALID'}
    $when=[DateTimeOffset]::Parse([string]$failure.at).UtcDateTime
    $start=$when.AddMinutes(-2).ToString('yyyy-MM-ddTHH:mm:ss.fffZ');$end=$when.AddMinutes(2).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $xpath="*[System[(EventID=1000 or EventID=1001) and TimeCreated[@SystemTime >= '$start' and @SystemTime <= '$end']]]"
    $query=New-Object Diagnostics.Eventing.Reader.EventLogQuery 'Application',([Diagnostics.Eventing.Reader.PathType]::LogName),$xpath
    $query.ReverseDirection=$true
    $reader=New-Object Diagnostics.Eventing.Reader.EventLogReader $query
    try{
     $count=0
     while($count -lt 128 -and $events.Count -lt 64 -and $clock.Elapsed.TotalSeconds -lt 5){
      $record=$reader.ReadEvent([TimeSpan]::FromSeconds(1));if(-not $record){break};$count++;$scanned++
      try{
       if($record.ProviderName -notin @('Application Error','Windows Error Reporting')){continue}
       $xml=[xml]$record.ToXml();$data=@{};foreach($field in $xml.Event.EventData.Data){if($field.Name){$data[[string]$field.Name]=[string]$field.'#text'}}
       $app=if($record.Id -eq 1000){$data['AppName']}else{$data['P1']}
       if($app -ne 'node.exe'){continue};$nodeCandidates++
       $row=@{eventId=$record.Id;recordId=$record.RecordId;provider=$record.ProviderName;at=$record.TimeCreated.ToUniversalTime().ToString('o');application='node.exe'}
       if($record.Id -eq 1000){
        $raw=[string]$data['ProcessId'];$workerId=if($raw -match '^0x'){[Convert]::ToInt64($raw.Substring(2),16)}else{[long]$raw}
        if($workerId -ne [long]$failure.pid){$pidMismatches++;continue}
        $row.processId=$workerId;$row.applicationVersion=$data['AppVersion'];$row.module=[IO.Path]::GetFileName($data['ModuleName']);$row.moduleVersion=$data['ModuleVersion'];$row.exceptionCode=$data['ExceptionCode'];$row.faultOffset=$data['FaultingOffset'];$row.reportId=$data['IntegratorReportId']
       }else{
        $row.applicationVersion=$data['P2'];$row.module=[IO.Path]::GetFileName($data['P4']);$row.moduleVersion=$data['P5'];$row.exceptionCode=$data['P7'];$row.faultOffset=$data['P8'];$row.reportId=$data['ReportId']
       }
       $events.Add($row)
      }finally{$record.Dispose()}
     }
     if($count -ge 128 -or $events.Count -ge 64 -or $clock.Elapsed.TotalSeconds -ge 5){$limited=$true}
    }finally{$reader.Dispose()}
    if($clock.Elapsed.TotalSeconds -ge 5){$limited=$true;break}
   }
   @{state='observed';events=@($events.ToArray());limited=$limited;scannedEvents=$scanned;nodeCandidates=$nodeCandidates;pidMismatches=$pidMismatches}
  }catch [UnauthorizedAccessException]{@{state='access_denied'}}catch [Security.SecurityException]{@{state='access_denied'}}catch{@{state='unavailable'}}
 }
 'process_identity' { $workerId=[uint32]$request.pid;$process=Get-CimInstance Win32_Process -Filter "ProcessId=$workerId";if($process){@{pid=$process.ProcessId;executable=$process.ExecutablePath;commandLine=$process.CommandLine}}else{@{pid=$null}} }
 'browser_profile_occupants' {
  $browser=[string]$request.browser
  if($browser -notin @('chrome','edge')){throw 'BROWSER_OCCUPANCY_QUERY_INVALID'}
  $profile=[string]$request.profile
  if($profile.Length -lt 10 -or $profile.Length -gt 1024 -or -not [IO.Path]::IsPathRooted($profile)){throw 'BROWSER_OCCUPANCY_QUERY_INVALID'}
  $profile=[IO.Path]::GetFullPath($profile)
  if(-not $profile.EndsWith(('\browsers\'+$browser+'\profile'),[StringComparison]::OrdinalIgnoreCase)){throw 'BROWSER_OCCUPANCY_QUERY_INVALID'}
  $name=if($browser -eq 'chrome'){'chrome.exe'}else{'msedge.exe'}
  # Match a complete command-line argument, not a prefix such as profile-foreign.
  $escaped=[regex]::Escape($profile)
  $pattern='(?:^|\s)(?:"--user-data-dir='+$escaped+'"|--user-data-dir="'+$escaped+'"|--user-data-dir='+$escaped+')(?=\s|$)'
  $pids=New-Object Collections.Generic.List[int];$complete=$true
  foreach($process in @(Get-CimInstance Win32_Process -Filter "Name='$name'" -ErrorAction Stop)){
   $line=[string]$process.CommandLine
   if(-not $line){$complete=$false;continue}
   if([regex]::IsMatch($line,$pattern,[Text.RegularExpressions.RegexOptions]::IgnoreCase)){$pids.Add([int]$process.ProcessId)}
  }
  @{complete=$complete;pids=@($pids.ToArray())}
 }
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
