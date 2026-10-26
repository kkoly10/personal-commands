param([ValidateSet('Launch','Run')][string]$Action='Launch')
$ErrorActionPreference='Stop'
$pcRoot=$PSScriptRoot
$pcManifestHash='07fb0b1e9e9ed9892267583f15c5abdb1db344c00beccd6f0dcfe3cf342d8659'
$pcManifestFile=Join-Path $pcRoot 'SOURCE.json'
function Read-RegularJson([string]$Path,[int]$MaximumBytes=262144){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -gt $MaximumBytes){throw 'UPDATE_METADATA_INVALID'}
 return [IO.File]::ReadAllText($Path)|ConvertFrom-Json -ErrorAction Stop
}
if((Get-FileHash -LiteralPath $pcManifestFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $pcManifestHash){throw 'FROZEN_SOURCE_MANIFEST_CHANGED'}
$pcManifest=Read-RegularJson $pcManifestFile 2097152
$pcCommit=[string]$pcManifest.sourceCommit
$pcPrevious=[string]$pcManifest.expectedInstalledSource
if($pcCommit -notmatch '^[a-f0-9]{40}$' -or $pcPrevious -cne '1c4e7cebdd3ad5bfea8f2e9240d499fdde1063b4' -or $pcManifest.expectedInstalledTreeDigest -cne '92473429a9a78ec2e613a6121756a3640190a69a697c561c6cabed7359d427a1'){throw 'UPDATE_SOURCE_INVALID'}
$pcState=[string]$pcManifest.stateDir
$pcPreviousRoot=Join-Path $pcManifest.userProfile ('PersonalCommands\releases\'+$pcPrevious+'\agent')
$pcInstallRoot=Join-Path $pcManifest.userProfile ('PersonalCommands\releases\'+$pcCommit+'\agent')
$pcTaskName='PersonalCommands.FinalControlUpdate.'+$pcCommit.Substring(0,12)
$pcStatusFile=Join-Path $pcRoot 'update-status.json'
$pcGuardFile=Join-Path $pcRoot 'target-baseline.json'
$pcObservationFile=Join-Path $pcRoot 'preflight-observation.json'
$pcDeviceTask=[string]$pcManifest.taskName
$pcRegistered=$false;$pcMutexOwned=$false;$pcApplying=$false;$pcMutex=$null;$script:pcConsolePin=$null
function Write-NewJson([string]$File,$Value){
 $stream=[IO.File]::Open($File,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$data=(New-Object Text.UTF8Encoding($false)).GetBytes(($Value|ConvertTo-Json -Depth 12));$stream.Write($data,0,$data.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Save-Status([string]$Phase,[string]$Reason=''){
 $value=@{sourceCommit=$pcCommit;previousSource=$pcPrevious;computer=$env:COMPUTERNAME;phase=$Phase;reason=$Reason;at=[DateTime]::UtcNow.ToString('o');taskName=$pcTaskName;protectedMaintenanceTouched=$false}
 $temporary=$pcStatusFile+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
 [IO.File]::WriteAllText($temporary,($value|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 for($i=0;$i -lt 6;$i++){
  try{if(Test-Path -LiteralPath $pcStatusFile){[IO.File]::Replace($temporary,$pcStatusFile,[NullString]::Value)}else{[IO.File]::Move($temporary,$pcStatusFile)};return}
  catch{if($i -eq 5 -or (($_.Exception.HResult -band 65535) -notin @(5,32,33))){throw};Start-Sleep -Milliseconds 50}
 }
}
function Hash-Text([string]$Text){$hash=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}}
function Assert-RegularAncestors([string]$Path){
 $cursor=[IO.Path]::GetFullPath($Path)
 while($cursor){if((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'UPDATE_PATH_REPARSE_POINT'};$parent=Split-Path $cursor -Parent;if($parent -eq $cursor){break};$cursor=$parent}
}
function Assert-Identity {
 if($env:COMPUTERNAME -cne $pcManifest.hostname -or [IO.Path]::GetFullPath($env:USERPROFILE) -ine $pcManifest.userProfile -or [IO.Path]::GetFullPath($pcRoot) -ine $pcManifest.remoteRoot){throw 'UPDATE_WRONG_COMPUTER_OR_PATH'}
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 if($identity.User.Value -cne $pcManifest.ownerSid){throw 'UPDATE_OWNER_CHANGED'}
 if((New-Object Security.Principal.WindowsPrincipal($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'UPDATE_MUST_USE_LIMITED_TOKEN'}
 foreach($location in @($pcRoot,$pcState,$pcPreviousRoot,$pcInstallRoot)){Assert-RegularAncestors $location}
}
function Get-OwnerControls {
 $values=@{}
 foreach($name in @('runtime\full-control.json','runtime\KILL_SWITCH','runtime\PRIVATE_HUMAN','runtime\PRIVATE_REMOTE.json','CONNECTION_PAUSED')){
  $file=Join-Path $pcState $name
  if(Test-Path -LiteralPath $file){$item=Get-Item -LiteralPath $file -Force;if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'OWNER_CONTROL_METADATA_INVALID'};$values[$name]=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()}else{$values[$name]=$null}
 }
 return $values
}
function Assert-OwnerAvailable {
 foreach($name in @('runtime\KILL_SWITCH','runtime\PRIVATE_HUMAN','CONNECTION_PAUSED')){if(Test-Path -LiteralPath (Join-Path $pcState $name)){throw 'OWNER_CONTROL_STOPPED'}}
 $remote=Join-Path $pcState 'runtime\PRIVATE_REMOTE.json'
 if(Test-Path -LiteralPath $remote){$value=Read-RegularJson $remote 4096;if($value.version -ne 1 -or $value.active -isnot [bool] -or $value.active){throw 'OWNER_REMOTE_PRIVACY_ACTIVE_OR_INVALID'}}
}
function Get-TaskBinding([string]$ExpectedRoot){
 $task=Get-ScheduledTask -TaskName $pcDeviceTask -ErrorAction Stop
 $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 if(@($task.Actions).Count -ne 1 -or $task.Actions[0].Execute -ine $exe -or -not $task.Settings.Enabled){throw 'INSTALLED_TASK_CHANGED'}
 $fields=@{}
 foreach($name in @('File','WorkerPath','StateDir')){
  $matchesForField=[regex]::Matches($task.Actions[0].Arguments,('(?:^|\s)-'+$name+' "([^"]+)"(?=\s|$)'),[Text.RegularExpressions.RegexOptions]::IgnoreCase)
  if($matchesForField.Count -ne 1){throw 'INSTALLED_TASK_ARGUMENTS_CHANGED'}
  $fields[$name]=[IO.Path]::GetFullPath($matchesForField[0].Groups[1].Value)
 }
 if($fields.File -ine (Join-Path $ExpectedRoot 'native\windows\launch-device.ps1') -or $fields.WorkerPath -ine (Join-Path $ExpectedRoot 'scripts\start-device.mjs') -or $fields.StateDir -ine $pcState){throw 'INSTALLED_SOURCE_CHANGED'}
 $definition=[xml](Export-ScheduledTask -TaskName $pcDeviceTask)
 return @{workerPath=$fields.WorkerPath;definitionHash=(Hash-Text $definition.OuterXml)}
}
function Get-Worker([string]$ExpectedRoot){
 $status=Read-RegularJson (Join-Path $pcState 'connection-status.json') 16384
 if($status.status -ne 'connected' -or $status.control.sourceCommit -cne ([IO.Path]::GetFileName((Split-Path $ExpectedRoot -Parent)))){throw 'CURRENT_WORKER_UNVERIFIED'}
 $at=[DateTimeOffset]::Parse([string]$status.updatedAt).UtcDateTime
 if([Math]::Abs(([DateTime]::UtcNow-$at).TotalSeconds) -gt 60){throw 'CURRENT_WORKER_HEARTBEAT_STALE'}
 $worker=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$status.processId) -ErrorAction Stop
 if(-not $worker -or -not $worker.CommandLine -or $worker.CommandLine.IndexOf(('"'+(Join-Path $ExpectedRoot 'scripts\start-device.mjs')+'"'),[StringComparison]::OrdinalIgnoreCase) -lt 0 -or $worker.CreationDate.ToUniversalTime() -gt $at){throw 'CURRENT_WORKER_IDENTITY_CHANGED'}
 return @{processId=[int]$worker.ProcessId;createdTicks=$worker.CreationDate.ToUniversalTime().Ticks;control=$status.control}
}
function Assert-Observation($Worker,[int]$MaximumAgeSeconds){
 $seen=Read-RegularJson $pcObservationFile 16384
 if($seen.deviceId -cne $pcManifest.deviceId -or $seen.sourceCommit -cne $pcPrevious -or $seen.workerPid -ne $Worker.processId -or $seen.runningManagedProcesses -ne 0 -or $seen.activeBrowserSessions -ne 0 -or $seen.at -isnot [string]){throw 'FRESH_FIRST_PARTY_IDLE_OBSERVATION_REQUIRED'}
 $age=([DateTime]::UtcNow-[DateTimeOffset]::Parse([string]$seen.at).UtcDateTime).TotalSeconds
 if($age -lt -10 -or $age -gt $MaximumAgeSeconds){throw 'FIRST_PARTY_IDLE_OBSERVATION_STALE'}
}
function Set-ObservedConsolePin($Worker,$Pin){
 $script:pcConsolePin=$null
 if($null -eq $Pin){return}
 $expectedExe=Join-Path $env:SystemRoot 'System32\conhost.exe'
 $expectedCommand='\??\'+$expectedExe+' 0x4'
 if($Pin.workerPid -ne $Worker.processId -or $Pin.parentProcessId -ne $Worker.processId -or $Pin.processId -le 4 -or $Pin.processId -eq $Worker.processId -or $Pin.createdTicks -isnot [string] -or $Pin.createdTicks -notmatch '^\d{16,20}$' -or $Pin.executablePath -ine $expectedExe -or $Pin.commandLine -ine $expectedCommand){throw 'OBSERVED_CONSOLE_PIN_INVALID'}
 $actual=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$Pin.processId) -ErrorAction Stop
 if(-not $actual -or $actual.ParentProcessId -ne $Worker.processId -or $actual.CreationDate.ToUniversalTime().Ticks.ToString() -cne $Pin.createdTicks -or $actual.ExecutablePath -ine $Pin.executablePath -or $actual.CommandLine -cne $Pin.commandLine){throw 'OBSERVED_CONSOLE_PIN_CHANGED'}
 $script:pcConsolePin=$Pin
}
function Get-UpdateWorkChildren([int]$WorkerPid){
 foreach($child in @(Get-CimInstance Win32_Process -Filter ('ParentProcessId='+$WorkerPid) -ErrorAction Stop)){
  $pin=$script:pcConsolePin
  $knownConsole=$null -ne $pin -and $pin.workerPid -eq $WorkerPid -and $child.ProcessId -eq $pin.processId -and $child.CreationDate.ToUniversalTime().Ticks.ToString() -ceq $pin.createdTicks -and $child.ExecutablePath -ieq $pin.executablePath -and $child.CommandLine -ceq $pin.commandLine
  if(-not $knownConsole){$child}
 }
}
function Assert-NoWorkerChildren([int]$WorkerPid){
 # Actual managed process/session metadata is supplied by the parent's fresh
 # first-party observation. CIM catches new processes after that observation.
 for($attempt=0;$attempt -lt 8;$attempt++){
  $children=@(Get-UpdateWorkChildren $WorkerPid)
  if(-not $children.Count){Start-Sleep -Milliseconds 250;$children=@(Get-UpdateWorkChildren $WorkerPid);if(-not $children.Count){return}}
  Start-Sleep -Milliseconds 500
 }
 throw 'CURRENT_WORKER_HAS_ACTIVE_CHILD_PROCESSES'
}
Assert-Identity
if($Action -eq 'Launch'){
 if(Test-Path -LiteralPath $pcStatusFile){Read-RegularJson $pcStatusFile|ConvertTo-Json -Compress;return}
 try{
  Assert-OwnerAvailable
  $binding=Get-TaskBinding $pcPreviousRoot;$worker=Get-Worker $pcPreviousRoot
  Assert-Observation $worker 120
  $observation=Read-RegularJson $pcObservationFile 16384
  Set-ObservedConsolePin $worker $observation.consolePin
  if(Get-ScheduledTask -TaskName $pcTaskName -ErrorAction SilentlyContinue){throw 'UPDATE_TASK_ALREADY_EXISTS'}
  Write-NewJson $pcGuardFile @{sourceCommit=$pcPrevious;worker=$worker;task=$binding;consolePin=$script:pcConsolePin;controls=(Get-OwnerControls);at=[DateTime]::UtcNow.ToString('o')}
  $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $arguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Action Run'
  $principal=New-ScheduledTaskPrincipal -UserId $pcManifest.ownerSid -LogonType Interactive -RunLevel Limited
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Save-Status 'queued'
  Register-ScheduledTask -TaskName $pcTaskName -Action (New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $pcRoot) -Principal $principal -Settings $settings|Out-Null
  $pcRegistered=$true
  Start-ScheduledTask -TaskName $pcTaskName
  Read-RegularJson $pcStatusFile|ConvertTo-Json -Compress
  return
 }catch{if($pcRegistered){Unregister-ScheduledTask -TaskName $pcTaskName -Confirm:$false -ErrorAction SilentlyContinue};throw}
}
try{
 Start-Sleep -Seconds 5
 $baseline=Read-RegularJson $pcGuardFile 16384
 Assert-OwnerAvailable
 $binding=Get-TaskBinding $pcPreviousRoot;$worker=Get-Worker $pcPreviousRoot
 if($binding.definitionHash -cne $baseline.task.definitionHash -or $worker.processId -ne $baseline.worker.processId -or $worker.createdTicks -ne $baseline.worker.createdTicks){throw 'CONCURRENT_WORKER_OR_TASK_CHANGE'}
 Assert-Observation $worker 600
 if(Test-Path -LiteralPath $pcInstallRoot){throw 'CANDIDATE_RELEASE_PATH_ALREADY_EXISTS'}
 $builder=Join-Path $pcRoot 'build-package.mjs'
 if((Get-FileHash -LiteralPath $builder -Algorithm SHA256).Hash.ToLowerInvariant() -cne $pcManifest.builderSha256){throw 'FROZEN_BUILDER_CHANGED'}
 $allow=[Environment]::GetEnvironmentVariable('ALLOWED_EXECUTABLES','User');if($null -ne $allow){$env:ALLOWED_EXECUTABLES=$allow}
 Save-Status 'building'
 $node=Join-Path $pcPreviousRoot 'runtime\node.exe'
 $savedPreference=$ErrorActionPreference
 try{$ErrorActionPreference='Continue';& $node $builder $pcManifestHash 1> (Join-Path $pcRoot 'build.stdout.log') 2> (Join-Path $pcRoot 'build.stderr.log');$buildExit=$LASTEXITCODE}finally{$ErrorActionPreference=$savedPreference}
 if($buildExit -ne 0){throw 'FROZEN_PACKAGE_BUILD_FAILED'}
 $result=Read-RegularJson (Join-Path $pcRoot 'package-result.json') 32768
 if($result.sourceCommit -cne $pcCommit -or -not $result.nativePreflight.ok){throw 'BUILT_PACKAGE_NOT_VERIFIED'}
 # This is the existing install mutex. The standard installer reacquires it
 # on this same PowerShell thread, so its own guard and rollback stay intact.
 $pcMutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+$pcManifest.ownerSid))
 try{$pcMutexOwned=$pcMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$pcMutexOwned=$true}
 if(-not $pcMutexOwned){throw 'ANOTHER_INSTALL_OR_RECONNECT_IS_ACTIVE'}
 Assert-OwnerAvailable
 $binding=Get-TaskBinding $pcPreviousRoot;$worker=Get-Worker $pcPreviousRoot
 if($binding.definitionHash -cne $baseline.task.definitionHash -or $worker.processId -ne $baseline.worker.processId -or $worker.createdTicks -ne $baseline.worker.createdTicks){throw 'CONCURRENT_WORKER_OR_TASK_CHANGE'}
 Assert-Observation $worker 600
 Set-ObservedConsolePin $worker $baseline.consolePin
 Assert-NoWorkerChildren $worker.processId
 $beforeControls=Get-OwnerControls
 foreach($name in $beforeControls.Keys){if($beforeControls[$name] -cne $baseline.controls.$name){throw 'OWNER_CONTROLS_CHANGED_DURING_BUILD'}}
 Save-Status 'applying';$pcApplying=$true
 & (Join-Path $pcRoot 'companion\scripts\install-windows-device.ps1') -InstallRoot $pcInstallRoot -StateDir $pcState -TaskName $pcDeviceTask -NoShortcut 1> (Join-Path $pcRoot 'install.stdout.log') 2> (Join-Path $pcRoot 'install.stderr.log')
 $selected=Get-TaskBinding $pcInstallRoot;$installedWorker=Get-Worker $pcInstallRoot
 $afterControls=Get-OwnerControls
 foreach($name in $afterControls.Keys){if($afterControls[$name] -cne $beforeControls[$name]){throw 'OWNER_CONTROLS_CHANGED_DURING_ACTIVATION'}}
 Write-NewJson (Join-Path $pcRoot 'activation-result.json') @{sourceCommit=$pcCommit;previousSource=$pcPrevious;worker=$installedWorker;task=$selected;controlsUnchanged=$true;protectedMaintenanceTouched=$false;at=[DateTime]::UtcNow.ToString('o');independentFirstPartyAcceptancePending=$true;remainingConcurrencyLimit='Metadata and two idle process observations cannot lock out a new remote request arriving immediately before worker retirement.'}
 Save-Status 'verified'
}catch{
 $reason=if($_.Exception.Message -match '^[A-Z][A-Z0-9_]{2,150}$'){$_.Exception.Message}else{'AUTHORIZED_CONTROL_UPDATE_FAILED'}
 Save-Status $(if($pcApplying){'reconciliation_required'}else{'failed_before_activation'}) $reason
 [IO.File]::WriteAllText((Join-Path $pcRoot 'failure.txt'),($_|Out-String))
 exit 1
}finally{
 if($pcMutexOwned){$pcMutex.ReleaseMutex()};if($pcMutex){$pcMutex.Dispose()}
 Unregister-ScheduledTask -TaskName $pcTaskName -Confirm:$false -ErrorAction SilentlyContinue
}
