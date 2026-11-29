param(
 [ValidateSet('Parent','Child')][string]$Action='Parent',
 [Parameter(Mandatory=$true)][string]$Handoff,
 [Parameter(Mandatory=$true)][string]$Watchdog,
 [string]$OperationKey,
 [string]$ReceiptPath
)
# Disposable, same-owner Task Scheduler acceptance for the exact shipped
# Protect-Watchdog-Task and Disarm-Watchdog functions. It never names or
# changes the installed Personal Commands tasks.
$ErrorActionPreference='Stop'
function Import-Function([string]$Source,[string]$Name){
 $tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseFile($Source,[ref]$tokens,[ref]$errors)
 if(@($errors).Count){throw 'FIXTURE_SOURCE_PARSE_FAILED'}
 $found=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $Name},$true))
 if($found.Count -ne 1){throw 'FIXTURE_FUNCTION_MISSING'}
 return $found[0].Extent.Text
}
if($Action -eq 'Child'){
 $script:OperationKey=$OperationKey
 $phase='failed';$reason='';$diagnostic=$null
 try{
  Invoke-Expression (Import-Function $Watchdog 'Disarm-Watchdog')
  Disarm-Watchdog
  $phase='disarmed'
 }catch{
  $reason=[string]$_.Exception.Message
  if(Test-Path -LiteralPath (Join-Path (Split-Path $ReceiptPath -Parent) 'protected.marker')){
   $name='PersonalCommands.InstallerWatch.'+$OperationKey
   $task=Get-ScheduledTask -TaskName $name -ErrorAction Stop
   $diagnostic=@{actionMatches=$task.Actions[0].Arguments.IndexOf(('"'+$PSCommandPath+'"'),[StringComparison]::OrdinalIgnoreCase) -ge 0;principal=[string]$task.Principal.UserId;enabled=[bool]$task.Settings.Enabled;directCmdlet='not_attempted';directCom='not_attempted';comBefore=$null;comAfter=$null}
   try{Disable-ScheduledTask -TaskName $name -ErrorAction Stop|Out-Null;$diagnostic.directCmdlet='succeeded'}catch{$diagnostic.directCmdlet=$_.Exception.GetType().Name+':0x'+$_.Exception.HResult.ToString('x8')+':'+[string]$_.Exception.Message}
   try{$service=New-Object -ComObject Schedule.Service;$service.Connect();$registered=$service.GetFolder('\').GetTask($name);$diagnostic.comBefore=[bool]$registered.Enabled;$registered.Enabled=$false;$diagnostic.comAfter=[bool]$service.GetFolder('\').GetTask($name).Enabled;$diagnostic.directCom='succeeded'}catch{$diagnostic.directCom=$_.Exception.GetType().Name+':0x'+$_.Exception.HResult.ToString('x8')+':'+[string]$_.Exception.Message}
  }
 }
 $owner=[Security.Principal.WindowsIdentity]::GetCurrent()
 $elevated=([Security.Principal.WindowsPrincipal]::new($owner)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
 $result=@{phase=$phase;reason=$reason;ownerSid=$owner.User.Value;elevated=$elevated;operationKey=$OperationKey;diagnostic=$diagnostic}
 $temp=$ReceiptPath+'.tmp'
 [IO.File]::WriteAllText($temp,($result|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 Move-Item -LiteralPath $temp -Destination $ReceiptPath -Force
 if($phase -ne 'disarmed'){exit 2}
 exit 0
}
$ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$key=([guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')).ToLowerInvariant()
$taskName='PersonalCommands.InstallerWatch.'+$key
$root=Join-Path $env:TEMP ('pc-watchdog-acl-'+$key)
$receipt=Join-Path $root 'child-result.json'
$powershell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$taskCreated=$false
if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'FIXTURE_TASK_COLLISION'}
New-Item -ItemType Directory -Path $root -ErrorAction Stop|Out-Null
try{
 Invoke-Expression (Import-Function $Handoff 'Protect-Watchdog-Task')
 $arguments='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Action Child -Handoff "'+$Handoff+'" -Watchdog "'+$Watchdog+'" -OperationKey '+$key+' -ReceiptPath "'+$receipt+'"'
 $principal=New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
 Register-ScheduledTask -TaskName $taskName -Action (New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $root) -Principal $principal -Settings (New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 2)) -ErrorAction Stop|Out-Null
 $taskCreated=$true
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
 if([string]$task.Principal.RunLevel -cne 'Limited' -or @($task.Actions).Count -ne 1 -or
    $task.Actions[0].Arguments -cne $arguments -or $task.Actions[0].Execute -ine $powershell){throw 'FIXTURE_TASK_CHANGED'}
 $service=New-Object -ComObject Schedule.Service;$service.Connect()
 $defaultSddl=[string]$service.GetFolder('\').GetTask($taskName).GetSecurityDescriptor(5)
 $defaultRaw=New-Object Security.AccessControl.RawSecurityDescriptor($defaultSddl)
 $ownerAce=@($defaultRaw.DiscretionaryAcl|Where-Object {$_.SecurityIdentifier.Value -ceq $ownerSid})
 $defaultMask=if($ownerAce.Count -eq 1){$ownerAce[0].AccessMask}else{0}
 $negativeReproduced=$false
 if(($defaultMask -band 0x40000002) -eq 0){
  # Reproduce the elevated-registrar / Limited-child denial observed on
  # MRO, then prove the exact new ACL fixes it without elevating the child.
  Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
  for($attempt=0;$attempt -lt 120 -and -not (Test-Path -LiteralPath $receipt);$attempt++){Start-Sleep -Milliseconds 250}
  if(-not (Test-Path -LiteralPath $receipt)){throw 'FIXTURE_DENIAL_TIMEOUT'}
  $denied=Get-Content -LiteralPath $receipt -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  if($denied.phase -cne 'failed' -or $denied.reason -cne 'INSTALLER_WATCH_DISARM_UNVERIFIED' -or
     -not (Get-ScheduledTask -TaskName $taskName).Settings.Enabled){throw 'FIXTURE_DENIAL_NOT_REPRODUCED'}
  $negativeReproduced=$true
  Remove-Item -LiteralPath $receipt -Force
  for($attempt=0;$attempt -lt 40 -and (Get-ScheduledTask -TaskName $taskName).State -eq 'Running';$attempt++){Start-Sleep -Milliseconds 250}
 }
 Protect-Watchdog-Task $taskName $ownerSid 'Limited'
 $sddl=[string]$service.GetFolder('\').GetTask($taskName).GetSecurityDescriptor(5)
 [IO.File]::WriteAllText((Join-Path $root 'protected.marker'),'1',(New-Object Text.UTF8Encoding($false)))
 Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
 for($attempt=0;$attempt -lt 120 -and -not (Test-Path -LiteralPath $receipt);$attempt++){Start-Sleep -Milliseconds 250}
 if(-not (Test-Path -LiteralPath $receipt)){throw 'FIXTURE_CHILD_TIMEOUT'}
 $result=Get-Content -LiteralPath $receipt -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 for($attempt=0;$attempt -lt 40 -and (Get-ScheduledTask -TaskName $taskName -ErrorAction Stop).State -eq 'Running';$attempt++){Start-Sleep -Milliseconds 250}
 $timeline=@()
 foreach($delay in @(0,1000,3000)){
  if($delay){Start-Sleep -Milliseconds $delay}
  $observed=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
  $comEnabled=$service.GetFolder('\').GetTask($taskName).Enabled
  $exported=[xml](Export-ScheduledTask -TaskName $taskName -ErrorAction Stop)
  $timeline+=@{state=[string]$observed.State;settingsEnabled=[bool]$observed.Settings.Enabled;comEnabled=[bool]$comEnabled;xmlEnabled=[string]$exported.Task.Settings.Enabled}
 }
 $after=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
 $final=$timeline[-1]
 if($result.phase -cne 'disarmed' -or $result.ownerSid -cne $ownerSid -or $result.elevated -ne $false -or
    $result.operationKey -cne $key -or $after.State -ne 'Disabled' -or $final.settingsEnabled -or $final.comEnabled -or
    $final.xmlEnabled -ine 'false'){
  throw ('FIXTURE_DISARM_FAILED '+($result|ConvertTo-Json -Compress -Depth 5)+' timeline='+($timeline|ConvertTo-Json -Compress -Depth 4)+' SDDL='+$sddl)
 }
 for($attempt=0;$attempt -lt 40 -and (Get-ScheduledTask -TaskName $taskName).State -eq 'Running';$attempt++){Start-Sleep -Milliseconds 250}
 Invoke-Expression (Import-Function $Handoff 'Is-Missing-Scheduler-Task')
 $missing=[pscustomobject]@{Exception=[Runtime.InteropServices.COMException]::new('missing',-2147024894)}
 $denied=[pscustomobject]@{Exception=[Runtime.InteropServices.COMException]::new('denied',-2147024891)}
 if(-not (Is-Missing-Scheduler-Task $missing) -or (Is-Missing-Scheduler-Task $denied)){throw 'FIXTURE_TASK_QUERY_ERROR_CLASSIFICATION_FAILED'}
 Invoke-Expression (Import-Function $Handoff 'Remove-Unstarted-Owned-Task')
 Remove-Unstarted-Owned-Task $taskName $PSCommandPath
 if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'FIXTURE_PREDISPATCH_CLEANUP_FAILED'}
 $taskCreated=$false
 [pscustomobject]@{schemaVersion=1;phase='passed';ownerSid=$ownerSid;childElevated=$result.elevated;taskDisabled= -not $after.Settings.Enabled;taskRemoved=$true;defaultOwnerMask=$defaultMask;negativeReproduced=$negativeReproduced;taskSddl=$sddl;taskName=$taskName}|ConvertTo-Json -Compress
}finally{
 if($taskCreated){
  $task=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if($task){
   if(@($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments -notlike ('*"'+$PSCommandPath+'"*')){throw 'FIXTURE_TASK_CHANGED'}
   Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
  }
 }
 if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'FIXTURE_TASK_REMAINS'}
 Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
