param(
 [Parameter(Mandatory=$true)][string]$Offer,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedOfferSha256,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$AccountId,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$OperationKey,
 [Parameter(Mandatory=$true)][string]$StateDir
)
# The connected worker only queues this fixed, same-user scheduled task. The
# adoption process is owned by Task Scheduler, not by the worker it retires.
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$root=Split-Path $PSScriptRoot -Parent
$primary='Personal Commands Device'
$taskName='PersonalCommands.FleetAdopt.'+$OperationKey
$watchName='PersonalCommands.FleetWatch.'+$OperationKey
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.FleetAdopt.'+$sid))
$owned=$false
$adoptionStartAttempted=$false
$stageOwned=$false
function Fail([string]$Code){throw $Code}
function Write-DurableText([string]$Path,[string]$Value){
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$bytes=[Text.Encoding]::UTF8.GetBytes($Value);$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Hash-Text([string]$Value){
 $bytes=[Text.Encoding]::UTF8.GetBytes($Value);$hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Assert-PlainPath([string]$Value){
 if(-not [IO.Path]::IsPathRooted($Value) -or $Value -match '["\r\n]'){Fail 'FLEET_COLD_PATH_INVALID'}
 $cursor=[IO.Path]::GetFullPath($Value)
 while($cursor){
  if(Test-Path -LiteralPath $cursor){$item=Get-Item -LiteralPath $cursor -Force;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){Fail 'FLEET_COLD_PATH_ALIAS'}}
  $parent=Split-Path $cursor -Parent;if(-not $parent -or $parent -eq $cursor){break};$cursor=$parent
 }
}
function Read-Result([string]$Directory,[string]$ExpectedKey){
 $file=Join-Path $Directory 'result.json'
 if(-not (Test-Path -LiteralPath $file)){return $null}
 $item=Get-Item -LiteralPath $file -Force
 if($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Length -gt 4096){Fail 'FLEET_COLD_RESULT_INVALID'}
 $result=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($result.schemaVersion -ne 1 -or $result.operationKey -cne $ExpectedKey -or $result.phase -notin @('verified_supervised','rolled_back','recovery_required','not_started') -or $result.taskName -cne $primary){Fail 'FLEET_COLD_RESULT_INVALID'}
 return $result
}
function Read-WatchResult([string]$Directory,[string]$ExpectedKey){
 $file=Join-Path $Directory 'watchdog-result.json'
 if(-not (Test-Path -LiteralPath $file)){return $null}
 $item=Get-Item -LiteralPath $file -Force
 if($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Length -gt 4096){Fail 'FLEET_COLD_RESULT_INVALID'}
 $value=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($value.schemaVersion -ne 1 -or $value.operationKey -cne $ExpectedKey -or $value.phase -notin @('restored_legacy','already_connected','transaction_finished','supervised_verified','recovery_required')){Fail 'FLEET_COLD_RESULT_INVALID'}
 return $value
}
try{
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(-not $owned){Fail 'FLEET_COLD_LAUNCH_BUSY'}
 foreach($value in @($Offer,$StateDir,$root)){Assert-PlainPath $value}
 $Offer=[IO.Path]::GetFullPath($Offer);$StateDir=[IO.Path]::GetFullPath($StateDir).TrimEnd('\');$root=[IO.Path]::GetFullPath($root).TrimEnd('\')
 if($Offer -ieq $StateDir -or $Offer.StartsWith($StateDir+'\',[StringComparison]::OrdinalIgnoreCase)){Fail 'FLEET_COLD_OFFER_PROTECTED'}
 if(-not (Test-Path -LiteralPath $Offer -PathType Leaf)){Fail 'FLEET_COLD_OFFER_MISSING'}
 $offerInfo=Get-Item -LiteralPath $Offer -Force
 if($offerInfo.Length -gt 65536 -or $offerInfo.Length -lt 100 -or $offerInfo.Attributes -band [IO.FileAttributes]::ReparsePoint){Fail 'FLEET_COLD_OFFER_INVALID'}
 if((Get-FileHash -LiteralPath $Offer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ExpectedOfferSha256){Fail 'FLEET_COLD_OFFER_CHANGED'}
 $base=Join-Path $StateDir 'fleet-cold-adoptions'
 $directory=Join-Path $base $OperationKey
 if(Test-Path -LiteralPath $directory){
  $existing=Get-Content -LiteralPath (Join-Path $directory 'request.json') -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  if($existing.operationKey -cne $OperationKey -or $existing.sourceOffer -cne $Offer -or $existing.offerSha256 -cne $ExpectedOfferSha256 -or $existing.accountId -cne $AccountId -or $existing.stateDir -cne $StateDir -or -not [IO.Path]::IsPathRooted([string]$existing.installRoot)){Fail 'FLEET_COLD_OPERATION_CHANGED'}
  $result=Read-Result $directory $OperationKey
  $watch=Read-WatchResult $directory $OperationKey
  $phase=if($watch -and $watch.phase -eq 'restored_legacy'){'restored_legacy'}elseif($watch -and $watch.phase -eq 'supervised_verified'){'verified_supervised'}elseif($watch -and $watch.phase -eq 'recovery_required'){'recovery_required'}elseif($result){$result.phase}else{'queued'}
  @{schemaVersion=1;operationKey=$OperationKey;phase=$phase;taskName=$taskName;result=$result;watchdog=$watch}|ConvertTo-Json -Compress -Depth 5
  return
 }
 . (Join-Path $root 'native\windows\device-lifecycle.ps1')
 $worker=Get-PcControlWorkerPath -StateDir $StateDir -TaskName $primary
 if(-not $worker -or $worker -ine (Join-Path $root 'scripts\start-device.mjs')){Fail 'FLEET_COLD_TASK_CHANGED'}
 $task=Get-ScheduledTask -TaskName $primary -ErrorAction Stop
 if(-not $task.Settings.Enabled){Fail 'FLEET_COLD_TASK_DISABLED'}
 $principal=[string]$task.Principal.UserId
 try{$principalSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{Fail 'FLEET_COLD_TASK_OWNER_UNVERIFIED'}
 if($principalSid -ne $sid){Fail 'FLEET_COLD_TASK_OWNER_MISMATCH'}
 $view=Get-PcConnectionView -StateDir $StateDir -WorkerPath $worker
 $status=Read-PcConnectionStatus -StateDir $StateDir
 if($view.status -ne 'connected' -or $view.control.effectiveMode -ne 'full' -or $status.supervisor){Fail 'FLEET_COLD_LEGACY_CONNECTION_UNVERIFIED'}
 foreach($control in @('STOP','KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED')){
  if((Test-Path -LiteralPath (Join-Path $StateDir $control)) -or (Test-Path -LiteralPath (Join-Path (Join-Path $StateDir 'runtime') $control))){Fail 'FLEET_COLD_OWNER_CONTROL_ACTIVE'}
 }
 New-Item -ItemType Directory -Path $base -Force|Out-Null
 $active=Join-Path $base 'active.json'
 if(Test-Path -LiteralPath $active){
  $prior=Get-Content -LiteralPath $active -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  if($prior.schemaVersion -ne 1 -or $prior.operationKey -cnotmatch '^[a-f0-9]{64}$'){Fail 'FLEET_COLD_ACTIVE_INVALID'}
  if($prior.operationKey -cne $OperationKey){
   $priorDirectory=Join-Path $base $prior.operationKey
   $priorResult=Read-Result $priorDirectory $prior.operationKey
   $priorWatch=Read-WatchResult $priorDirectory $prior.operationKey
   if(($priorResult -and $priorResult.phase -eq 'recovery_required') -or ($priorWatch -and $priorWatch.phase -eq 'recovery_required') -or (-not $priorResult -and -not $priorWatch)){Fail 'FLEET_COLD_ALREADY_ACTIVE'}
  }
 }
 New-Item -ItemType Directory -Path $directory -ErrorAction Stop|Out-Null
 $stageOwned=$true
 $stagedOffer=Join-Path $directory 'offer.json'
 $runner=Join-Path $directory 'adopt.ps1'
 Copy-Item -LiteralPath $Offer -Destination $stagedOffer -ErrorAction Stop
 Copy-Item -LiteralPath (Join-Path $root 'scripts\adopt-windows-existing-fleet.ps1') -Destination $runner -ErrorAction Stop
 if((Get-FileHash -LiteralPath $stagedOffer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ExpectedOfferSha256){Fail 'FLEET_COLD_OFFER_CHANGED'}
 $runnerSha=(Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant()
 $request=@{schemaVersion=1;operationKey=$OperationKey;sourceOffer=$Offer;offer=$stagedOffer;offerSha256=$ExpectedOfferSha256;accountId=$AccountId;installRoot=$root;stateDir=$StateDir;runnerSha256=$runnerSha;at=[DateTime]::UtcNow.ToString('o')}
 Write-DurableText (Join-Path $directory 'request.json') ($request|ConvertTo-Json -Compress)
 $activeText=@{schemaVersion=1;operationKey=$OperationKey}|ConvertTo-Json -Compress
 if(Test-Path -LiteralPath $active){[IO.File]::WriteAllText($active,$activeText,(New-Object Text.UTF8Encoding($false)))}else{Write-DurableText $active $activeText}
 $xml=Export-ScheduledTask -TaskName $primary
 $xmlFile=Join-Path $directory 'task-before.xml'
 Write-DurableText $xmlFile $xml
 $snapshot=Get-PcDeviceTaskSnapshot -TaskName $primary
 $watch=@{schemaVersion=1;operationKey=$OperationKey;taskName=$primary;ownerSid=$sid;originalEnabled=$true;taskDefinitionSha256=(Hash-Text $snapshot.definition);taskXmlSha256=(Get-FileHash -LiteralPath $xmlFile -Algorithm SHA256).Hash.ToLowerInvariant()}
 Write-DurableText (Join-Path $directory 'watchdog.json') ($watch|ConvertTo-Json -Compress)
 $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 $arguments='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$runner+'" -Offer "'+$stagedOffer+'" -AccountId '+$AccountId+' -InstallRoot "'+$root+'" -OperationKey '+$OperationKey+' -ExpectedOfferSha256 '+$ExpectedOfferSha256+' -StateDir "'+$StateDir+'"'
 $principal=New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::FromMinutes(3)) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 if((Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) -or (Get-ScheduledTask -TaskName $watchName -ErrorAction SilentlyContinue)){Fail 'FLEET_COLD_TASK_ALREADY_EXISTS'}
 $watchScript=Join-Path $root 'scripts\watch-windows-existing-fleet.ps1'
 if(-not (Test-Path -LiteralPath $watchScript -PathType Leaf)){Fail 'FLEET_COLD_WATCH_MISSING'}
 $watchArgs='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$watchScript+'" -OperationKey '+$OperationKey+' -StateDir "'+$StateDir+'"'
 $watchTrigger=New-ScheduledTaskTrigger -Once -At ([DateTime]::Now.AddMinutes(5))
 $watchSettings=New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::FromMinutes(5)) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 Register-ScheduledTask -TaskName $watchName -Action (New-ScheduledTaskAction -Execute $exe -Argument $watchArgs -WorkingDirectory $directory) -Principal $principal -Trigger $watchTrigger -Settings $watchSettings -ErrorAction Stop|Out-Null
 Register-ScheduledTask -TaskName $taskName -Action (New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $directory) -Principal $principal -Settings $settings -ErrorAction Stop|Out-Null
 $adoptionStartAttempted=$true
 Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
 @{schemaVersion=1;operationKey=$OperationKey;phase='queued';taskName=$taskName;result=$null}|ConvertTo-Json -Compress -Depth 5
}catch{
 $code=if($adoptionStartAttempted){'FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN'}elseif($_.Exception.Message -match '^[A-Z][A-Z0-9_]{0,95}$'){$_.Exception.Message}else{'FLEET_COLD_LAUNCH_FAILED'}
 if(-not $adoptionStartAttempted -and $stageOwned -and $directory -and (Test-Path -LiteralPath $directory) -and -not (Test-Path -LiteralPath (Join-Path $directory 'result.json'))){
  $failure=@{schemaVersion=1;operationKey=$OperationKey;phase='not_started';reasonCode=$code;taskName=$primary;at=[DateTime]::UtcNow.ToString('o')}
  [IO.File]::WriteAllText((Join-Path $directory 'result.json'),($failure|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 }
 @{error=@{code=$code}}|ConvertTo-Json -Compress
 exit 1
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
