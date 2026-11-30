param(
 [Parameter(Mandatory=$true)][string]$RuntimeRoot,
 [Parameter(Mandatory=$true)][string]$ConnectionStateDir,
 [string]$BootstrapTrampolineRoot
)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
try{
 $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $session=[Diagnostics.Process]::GetCurrentProcess().SessionId
 if($session -le 0){throw 'SESSION'}
 $ownerState=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)) '.personal-commands-device'
 if([IO.Path]::GetFullPath($ConnectionStateDir) -ine [IO.Path]::GetFullPath($ownerState)){throw 'STATE_ROOT'}
 $trusted=@($owner,'S-1-5-18','S-1-5-32-544')
 $writeMask=[int]([Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete -bor
  [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership)
 foreach($directory in @($ConnectionStateDir,(Join-Path $ConnectionStateDir 'runtime-restart-evidence'))){
  if(!(Test-Path -LiteralPath $directory)){continue}
  $item=Get-Item -LiteralPath $directory -Force
  if(!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'STATE_ROOT'}
  $acl=Get-Acl -LiteralPath $directory
  if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $trusted){throw 'STATE_OWNER'}
  foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
   if($rule.AccessControlType -eq 'Allow' -and (([int]$rule.FileSystemRights -band $writeMask) -ne 0) -and $rule.IdentityReference.Value -notin $trusted){throw 'STATE_ACCESS'}
  }
 }
 $task=Get-ScheduledTask -TaskPath '\' -TaskName 'Personal Commands Device' -ErrorAction Stop
 $definition=[string](Export-ScheduledTask -TaskPath '\' -TaskName 'Personal Commands Device' -ErrorAction Stop)
 if($definition.Length -gt 32768 -or $task.State -ne 'Running' -or $task.Settings.Enabled -ne $true){throw 'TASK'}
 $xml=[xml]$definition
 $actions=@($xml.SelectNodes("/*[local-name()='Task']/*[local-name()='Actions']/*"))
 $principals=@($xml.SelectNodes("/*[local-name()='Task']/*[local-name()='Principals']/*"))
 $exe=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
 if($actions.Length -ne 1 -or $actions[0].LocalName -cne 'Exec' -or [string]$actions[0].Command -ine $exe -or $actions[0].WorkingDirectory -or
    $principals.Length -ne 1 -or [string]$principals[0].UserId -cne $owner -or [string]$principals[0].LogonType -cne 'InteractiveToken' -or
    [string]$principals[0].RunLevel -cnotin @('','LeastPrivilege') -or [string]$xml.Task.Settings.MultipleInstancesPolicy -cne 'IgnoreNew'){throw 'TASK_BINDING'}
 $roots=@($RuntimeRoot)
 if($BootstrapTrampolineRoot -and $BootstrapTrampolineRoot -ine $RuntimeRoot){$roots+=@($BootstrapTrampolineRoot)}
 $matched=@(foreach($candidate in $roots){
  $launcher=Join-Path $candidate 'native\windows\launch-device.ps1'
  $node=Join-Path $candidate 'runtime\node.exe'
  $worker=Join-Path $candidate 'scripts\start-device.mjs'
  $args='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$launcher+'" -NodePath "'+$node+'" -WorkerPath "'+$worker+'" -StateDir "'+$ConnectionStateDir+'"'
  if([string]$actions[0].Arguments -ieq $args){$candidate}
 })
 if($matched.Length -ne 1){throw 'TASK_BINDING'}

 # Bind the OS boot time to the live LocalSystem scheduler generation.
 # A same-boot scheduler change is not a restart proof; a later boot is
 # independently validated by the retained birth proof and native process scan.
 $os=Get-CimInstance -ClassName Win32_OperatingSystem -Property LastBootUpTime
 $service=Get-CimInstance -ClassName Win32_Service -Filter "Name='Schedule'" -Property ProcessId,StartName,State
 if($os.LastBootUpTime -isnot [DateTime] -or [string]$service.State -cne 'Running' -or [string]$service.StartName -ine 'LocalSystem' -or $service.ProcessId -le 0){throw 'BOOT'}
 $hostProcess=Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId='+[int]$service.ProcessId) -Property Name,CreationDate,ProcessId,SessionId
 if($hostProcess.SessionId -ne 0 -or [string]$hostProcess.Name -ine 'svchost.exe' -or $hostProcess.CreationDate -isnot [DateTime] -or
    $hostProcess.CreationDate.ToUniversalTime() -lt $os.LastBootUpTime.ToUniversalTime()){throw 'BOOT_HOST'}
 $hash=[Security.Cryptography.SHA256]::Create()
 try{$taskHash=([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($definition)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
 [ordered]@{version=1;ownerSid=$owner;sessionId=$session;taskSha256=$taskHash;trampolineRoot=[string]$matched[0];bootTimeTicks=$os.LastBootUpTime.ToUniversalTime().Ticks.ToString([Globalization.CultureInfo]::InvariantCulture);schedulerPid=[int]$hostProcess.ProcessId;schedulerStartTicks=$hostProcess.CreationDate.ToUniversalTime().Ticks.ToString([Globalization.CultureInfo]::InvariantCulture)}|ConvertTo-Json -Compress
}catch{[Console]::Error.WriteLine('WINDOWS_RESTART_SCOPE_UNAVAILABLE');exit 1}
