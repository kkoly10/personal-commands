param(
 [Parameter(Mandatory=$true)][string]$Lifecycle,
 [Parameter(Mandatory=$true)][ValidatePattern('^PC Owned Cold Definition Fixture [a-f0-9]{7}$')][string]$TaskName
)
# Native task-definition serializer check. Creates a unique inert task owned by
# the current user, never starts it, and unregisters only that created fixture.
$ErrorActionPreference='Stop'
$created=$false
if(Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue){throw 'FIXTURE_TASK_ALREADY_EXISTS'}
. $Lifecycle
try{
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $principal=New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Limited
 $action=New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\cmd.exe') -Argument '/c exit 0'
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::FromMinutes(1)) -MultipleInstances IgnoreNew
 Register-ScheduledTask -TaskName $TaskName -Action $action -Principal $principal -Settings $settings -ErrorAction Stop|Out-Null
 $created=$true
 $before=Get-PcDeviceTaskSnapshot $TaskName
 if(-not $before.enabled){throw 'FIXTURE_INITIAL_NOT_ENABLED'}
 Disable-ScheduledTask -TaskName $TaskName -ErrorAction Stop|Out-Null
 $disabled=Get-PcDeviceTaskSnapshot $TaskName
 if($disabled.enabled -or $disabled.definition -cne $before.definition){throw 'FIXTURE_DISABLE_CHANGED_DEFINITION'}
 Enable-ScheduledTask -TaskName $TaskName -ErrorAction Stop|Out-Null
 $after=Get-PcDeviceTaskSnapshot $TaskName
 if(-not $after.enabled -or $after.definition -cne $before.definition){throw 'FIXTURE_ENABLE_CHANGED_DEFINITION'}
 [pscustomobject]@{status='PASS';taskName=$TaskName;definitionStable=$true;beforeEnabled=$before.enabled;disabledEnabled=$disabled.enabled;afterEnabled=$after.enabled;taskState=(Get-ScheduledTask -TaskName $TaskName).State}|ConvertTo-Json -Compress
}finally{
 if($created){
  $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if($task){
   $principalId=[string]$task.Principal.UserId
   $principalSid=if($principalId -match '^S-1-'){$principalId}else{(New-Object Security.Principal.NTAccount($principalId)).Translate([Security.Principal.SecurityIdentifier]).Value}
   if($principalSid -ne $sid -or @($task.Actions).Count -ne 1 -or $task.Actions[0].Execute -ine (Join-Path $env:SystemRoot 'System32\cmd.exe') -or $task.Actions[0].Arguments -cne '/c exit 0'){throw 'FIXTURE_CLEANUP_IDENTITY_CHANGED'}
   Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop
  }
 }
}
