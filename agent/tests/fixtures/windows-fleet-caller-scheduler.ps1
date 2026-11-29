param(
 [string]$Offer,
 [string]$AccountId,
 [string]$InstallRoot,
 [string]$OperationKey,
 [string]$ExpectedOfferSha256,
 [string]$StateDir
)
# Run Parent through the protected broker, then run this same file in a
# uniquely named Limited Task Scheduler child. No Personal Commands task or
# connection file is read or changed.
$ErrorActionPreference='Stop'
$source=Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'scripts\adopt-windows-existing-fleet.ps1'
function Import-Function([string]$Name){
 $tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseFile($source,[ref]$tokens,[ref]$errors)
 if(@($errors).Count){throw 'FIXTURE_SOURCE_PARSE_FAILED'}
 $found=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $Name},$true))
 if($found.Count -ne 1){throw 'FIXTURE_FUNCTION_MISSING'}
 return $found[0].Extent.Text
}
if($OperationKey){
 $script:sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $script:receipt=Join-Path (Join-Path $StateDir 'fleet-cold-adoptions') $OperationKey
 $script:probeMode='missing'
 $script:spoofTask=$false
 $script:probeWorker=2147483646
 $script:taskExe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 function Get-CimInstance {
  [CmdletBinding()]param([string]$ClassName,[string]$Filter)
  $id=[int]([regex]::Match($Filter,'\d+$').Value)
  if($id -eq $PID){return [pscustomobject]@{ProcessId=$id;ParentProcessId=99101;CommandLine='powershell.exe -File owned-scheduler-fixture.ps1'}}
  if($id -eq 99101){return [pscustomobject]@{ProcessId=$id;ParentProcessId=99102;CommandLine='svchost.exe'}}
  if($id -eq 99102){return [pscustomobject]@{ProcessId=$id;ParentProcessId=99103;CommandLine=if($script:probeMode -eq 'marker'){'node.exe start-device.mjs'}else{'services.exe'}}}
  if($id -eq 99103){return [pscustomobject]@{ProcessId=$id;ParentProcessId=99104;CommandLine='wininit.exe'}}
  return $null # the former wininit parent exited
 }
 function Fail([string]$Code){
  $stack=@(Get-PSCallStack)
  $script:failCaller=if($stack.Count -gt 1){[string]$stack[1].Location}else{'unknown'}
  if($script:stage -eq 'scheduled' -and -not $script:atFail){
   try{
    $name='PersonalCommands.FleetAdopt.'+$OperationKey
    $task=ScheduledTasks\Get-ScheduledTask -TaskName $name -ErrorAction Stop
    $principal=[string]$task.Principal.UserId
    $taskSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}
    $expected='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Offer "'+$Offer+'" -AccountId '+$AccountId+' -InstallRoot "'+$InstallRoot+'" -OperationKey '+$OperationKey+' -ExpectedOfferSha256 '+$ExpectedOfferSha256+' -StateDir "'+$StateDir+'"'
    $service=New-Object -ComObject Schedule.Service;$service.Connect()
    $collection=$service.GetRunningTasks(0)
    $rows=@($collection|Where-Object {[string]$_.Path -ieq ('\'+$name)})
    $indexed=@();for($index=1;$index -le $collection.Count;$index++){$instance=$collection.Item($index);if([string]$instance.Path -ieq ('\'+$name)){$indexed+=@{enginePid=[int]$instance.EnginePID}}}
    $script:atFail=@{taskSidMatches=$taskSid -ceq $script:sid;runLevel=[string]$task.Principal.RunLevel;enabled=[bool]$task.Settings.Enabled;actionCount=@($task.Actions).Count;exeMatches=$task.Actions[0].Execute -ieq $script:taskExe;argsMatch=$task.Actions[0].Arguments -ceq $expected;workingDirectoryMatches=$task.Actions[0].WorkingDirectory -ieq $script:receipt;comCount=[int]$collection.Count;pipelineExactRows=$rows.Count;pipelineEnginePid=if($rows.Count -eq 1){[int]$rows[0].EnginePID}else{0};indexedExactRows=$indexed.Count;indexedEnginePid=if($indexed.Count -eq 1){[int]$indexed[0].enginePid}else{0};childPid=$PID}
   }catch{$script:atFail=@{snapshotError=$_.Exception.GetType().Name+':'+[string]$_.Exception.Message}}
  }
  throw $Code
 }
 $checks=@{};$diagnostic=$null;$stage='import';$script:atFail=$null
 try{
  $scheduledDefinition=Import-Function 'Assert-ScheduledCaller'
  # Imported function text has no PSCommandPath. Bind the real fixture file
  # to the exact scheduled action; the production function is unchanged.
  $script:fixtureRunnerPath=$PSCommandPath
  $scheduledDefinition=$scheduledDefinition.Replace('$PSCommandPath','$script:fixtureRunnerPath')
  # Preserve the function body but expose its otherwise collapsed inner COM
  # or SID exception in this disposable diagnostic fixture only.
  $scheduledDefinition=$scheduledDefinition.Replace("}catch{Fail 'FLEET_COLD_CALLER_UNVERIFIED'}","}catch{throw ('FLEET_COLD_CALLER_UNVERIFIED_INNER '+`$_.Exception.GetType().Name+':0x'+`$_.Exception.HResult.ToString('x8')+':'+[string]`$_.Exception.Message)}")
  Invoke-Expression $scheduledDefinition
  Invoke-Expression (Import-Function 'Assert-IndependentCaller')
  $stage='scheduled'
  Assert-ScheduledCaller
  $checks.scheduledProof=$true
  $stage='independent'
  Assert-IndependentCaller $script:probeWorker
  $checks.missingSystemAncestorAccepted=$true
  try{Assert-IndependentCaller 99101;throw 'FIXTURE_WORKER_NOT_REJECTED'}catch{if($_.Exception.Message -cne 'FLEET_COLD_CALLER_ATTACHED'){throw}}
  $checks.workerAncestorRejected=$true
  $script:probeMode='marker'
  try{Assert-IndependentCaller $script:probeWorker;throw 'FIXTURE_MARKER_NOT_REJECTED'}catch{if($_.Exception.Message -cne 'FLEET_COLD_CALLER_ATTACHED'){throw}}
  $checks.workerMarkerRejected=$true
  $script:probeMode='missing'
  function Get-ScheduledTask {
   [CmdletBinding()]param([string]$TaskName)
   return [pscustomobject]@{Principal=[pscustomobject]@{UserId=$script:sid;RunLevel='Limited'};Settings=[pscustomobject]@{Enabled=$true};State='Running';Actions=@([pscustomobject]@{Execute=$script:taskExe;Arguments='spoofed arguments';WorkingDirectory=$script:receipt})}
  }
  try{Assert-IndependentCaller $script:probeWorker;throw 'FIXTURE_SPOOFED_TASK_NOT_REJECTED'}catch{if($_.Exception.Message -cne 'FLEET_COLD_CALLER_UNVERIFIED'){throw}}
  $checks.spoofedTaskRejected=$true
  $phase='passed';$reason=''
 }catch{
  $phase='failed';$reason=[string]$_.Exception.Message
  # All fields below refer only to this disposable dummy task and dummy offer.
  $name='PersonalCommands.FleetAdopt.'+$OperationKey
  $actual=ScheduledTasks\Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  $resolvedSid='unresolved'
  if($actual){try{$p=[string]$actual.Principal.UserId;$resolvedSid=if($p -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($p)).Value}else{(New-Object Security.Principal.NTAccount($p)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{$resolvedSid=$_.Exception.GetType().Name+':'+[string]$_.Exception.Message}}
  $expectedArgs='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Offer "'+$Offer+'" -AccountId '+$AccountId+' -InstallRoot "'+$InstallRoot+'" -OperationKey '+$OperationKey+' -ExpectedOfferSha256 '+$ExpectedOfferSha256+' -StateDir "'+$StateDir+'"'
  $running=@()
  try{$service=New-Object -ComObject Schedule.Service;$service.Connect();$collection=$service.GetRunningTasks(0);for($index=1;$index -le $collection.Count;$index++){$instance=$collection.Item($index);if([string]$instance.Path -like ('*'+$OperationKey)){$running+=@{path=[string]$instance.Path;enginePid=[int]$instance.EnginePID}}}}catch{$running=@(@{error=[string]$_.Exception.Message})}
  $diagnostic=@{stage=$stage;failCaller=$script:failCaller;atFail=$script:atFail;childPid=$PID;principal=if($actual){[string]$actual.Principal.UserId}else{'missing'};resolvedSid=$resolvedSid;sidMatches=$resolvedSid -ceq $script:sid;runLevel=if($actual){[string]$actual.Principal.RunLevel}else{'missing'};state=if($actual){[string]$actual.State}else{'missing'};enabled=if($actual){[bool]$actual.Settings.Enabled}else{$false};actionCount=if($actual){@($actual.Actions).Count}else{0};exeMatches=if($actual){$actual.Actions[0].Execute -ieq $script:taskExe}else{$false};argsMatch=if($actual){$actual.Actions[0].Arguments -ceq $expectedArgs}else{$false};workingDirectoryMatches=if($actual){$actual.Actions[0].WorkingDirectory -ieq $script:receipt}else{$false};actualArguments=if($actual){[string]$actual.Actions[0].Arguments}else{''};expectedArguments=$expectedArgs;running=$running;exactRunningRows=@($running|Where-Object {$_.path -ieq ('\'+$name)}).Count}
 }
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 $elevated=([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
 $body=@{schemaVersion=1;phase=$phase;reason=$reason;checks=$checks;childSid=$script:sid;childElevated=$elevated;diagnostic=$diagnostic}
 $file=Join-Path $script:receipt 'caller-result.json'
 [IO.File]::WriteAllText(($file+'.tmp'),($body|ConvertTo-Json -Compress -Depth 4),(New-Object Text.UTF8Encoding($false)))
 Move-Item -LiteralPath ($file+'.tmp') -Destination $file -Force
 if($phase -ne 'passed'){exit 2}
 exit 0
}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$key=([guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')).ToLowerInvariant()
$taskName='PersonalCommands.FleetAdopt.'+$key
$root=Join-Path $env:TEMP ('pc-caller-scheduler-'+$key)
$state=Join-Path $root 'state'
$receipt=Join-Path (Join-Path $state 'fleet-cold-adoptions') $key
$offer=Join-Path $root 'offer.json'
$install=Join-Path $root 'agent'
$account='a'*64;$hash='b'*64
$exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Offer "'+$offer+'" -AccountId '+$account+' -InstallRoot "'+$install+'" -OperationKey '+$key+' -ExpectedOfferSha256 '+$hash+' -StateDir "'+$state+'"'
if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'FIXTURE_TASK_COLLISION'}
New-Item -ItemType Directory -Path $receipt,$install -Force|Out-Null
[IO.File]::WriteAllText($offer,'{"fixture":true}',(New-Object Text.UTF8Encoding($false)))
$taskCreated=$false
try{
 $principal=New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Limited
 Register-ScheduledTask -TaskName $taskName -Action (New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $receipt) -Principal $principal -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 2)) -ErrorAction Stop|Out-Null
 $taskCreated=$true
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
 if([string]$task.Principal.RunLevel -cne 'Limited' -or $task.Actions[0].Arguments -cne $arguments){throw 'FIXTURE_TASK_CHANGED'}
 $service=New-Object -ComObject Schedule.Service;$service.Connect()
 $sddl=[string]$service.GetFolder('\').GetTask($taskName).GetSecurityDescriptor(5)
 Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
 $file=Join-Path $receipt 'caller-result.json'
 for($attempt=0;$attempt -lt 120 -and -not (Test-Path -LiteralPath $file);$attempt++){Start-Sleep -Milliseconds 250}
 if(-not (Test-Path -LiteralPath $file)){throw 'FIXTURE_CHILD_TIMEOUT'}
 $result=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($result.phase -cne 'passed' -or $result.childSid -cne $sid -or $result.childElevated -ne $false -or
    $result.checks.scheduledProof -ne $true -or
    $result.checks.missingSystemAncestorAccepted -ne $true -or $result.checks.workerAncestorRejected -ne $true -or
    $result.checks.workerMarkerRejected -ne $true -or $result.checks.spoofedTaskRejected -ne $true){throw ('FIXTURE_CALLER_FAILED '+($result|ConvertTo-Json -Compress -Depth 4))}
 [pscustomobject]@{schemaVersion=1;phase='passed';childSid=$sid;childElevated=$result.childElevated;checks=$result.checks;taskSddl=$sddl;taskName=$taskName}|ConvertTo-Json -Compress -Depth 5
}finally{
 if($taskCreated){
  $task=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if($task){
   if(@($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments -notlike ('*"'+$PSCommandPath+'"*')){throw 'FIXTURE_TASK_CHANGED'}
   Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
   Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
  }
 }
 if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'FIXTURE_TASK_REMAINS'}
 Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
