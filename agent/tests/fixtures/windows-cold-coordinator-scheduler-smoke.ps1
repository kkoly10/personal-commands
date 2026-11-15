param([Parameter(Mandatory=$true)][string]$RepairId)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
if($RepairId -notmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$'){throw 'QA_ID_INVALID'}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'QA_ADMIN_REQUIRED'}
$sid=$identity.User.Value
$taskName='PC-QA-ColdCoordinator-'+$RepairId
$root=Join-Path $env:ProgramFiles ('PC-ColdCoordinator-QA-'+$RepairId)
$probe=Join-Path $root 'probe.ps1'
$marker=Join-Path $root 'probe-result.txt'
$powerShell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if(Test-Path -LiteralPath $root){throw 'QA_STAGE_EXISTS'}
if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){throw 'QA_TASK_EXISTS'}
$registered=$false
try{
 New-Item -ItemType Directory -Path $root -ErrorAction Stop|Out-Null
 $acl=New-Object Security.AccessControl.DirectorySecurity
 $acl.SetAccessRuleProtection($true,$false)
 $acl.SetOwner([Security.Principal.SecurityIdentifier]'S-1-5-32-544')
 foreach($entry in @(@('S-1-5-32-544','FullControl'),@('S-1-5-18','FullControl'),@($sid,'ReadAndExecute'))){
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule(([Security.Principal.SecurityIdentifier]$entry[0]),$entry[1],[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit',[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)))
 }
 Set-Acl -LiteralPath $root -AclObject $acl
 [IO.File]::WriteAllText($probe,'[IO.File]::WriteAllText("'+$marker+'","READY")',[Text.Encoding]::UTF8)
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\')
 $definition=$service.NewTask(0)
 $definition.Principal.UserId=$sid;$definition.Principal.LogonType=3;$definition.Principal.RunLevel=1
 $definition.Settings.Enabled=$true;$definition.Settings.ExecutionTimeLimit='PT1M';$definition.Settings.MultipleInstances=2
 $definition.Settings.DisallowStartIfOnBatteries=$false;$definition.Settings.StopIfGoingOnBatteries=$false
 $action=$definition.Actions.Create(0);$action.Path=$powerShell
 $action.Arguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$probe+'"'
 $action.WorkingDirectory=$root
 $descriptor='O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;'+$sid+')'
 # TASK_DONT_ADD_PRINCIPAL_ACE keeps the owner principal read-only.
 $null=$folder.RegisterTaskDefinition($taskName,$definition,18,$sid,$null,3,$descriptor)
 $registered=$true
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
 $xml=[xml](Export-ScheduledTask -TaskName $taskName -ErrorAction Stop)
 $security=[string]$folder.GetTask($taskName).GetSecurityDescriptor(5)
 $raw=[Security.AccessControl.RawSecurityDescriptor]::new($security)
 $ownerReadOnly=$raw.Owner.Value -eq 'S-1-5-32-544' -and $null -ne $raw.DiscretionaryAcl
 foreach($ace in $raw.DiscretionaryAcl){
  if($ace.SecurityIdentifier.Value -notin @('S-1-5-18','S-1-5-32-544',$sid)){$ownerReadOnly=$false}
  if($ace.SecurityIdentifier.Value -eq $sid -and ($ace.AccessMask -band (-bnot 0x1200a9)) -ne 0){$ownerReadOnly=$false}
 }
 $checks=[ordered]@{
  ready=$task.State -eq 'Ready'
  owner=[string]$xml.Task.Principals.Principal.UserId -ceq $sid
  highest=[string]$xml.Task.Principals.Principal.RunLevel -ceq 'HighestAvailable'
  executable=[string]$xml.Task.Actions.Exec.Command -ieq $powerShell
  workingDirectory=[string]$xml.Task.Actions.Exec.WorkingDirectory -ieq $root
  noTriggers=(-not $xml.Task.Triggers -or -not $xml.Task.Triggers.HasChildNodes)
  adminOwner=($security -match 'O:BA' -or $security -match 'O:S-1-5-32-544')
  ownerReadOnly=$ownerReadOnly
  ownerRead=$security -match [regex]::Escape($sid)
 }
 Write-Output ($checks|ConvertTo-Json -Compress)
 Write-Output ('QA_SDDL '+$security)
 if(@($checks.Values|Where-Object {$_ -eq $false}).Count){throw 'QA_TASK_READBACK_FAILED'}
 Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
 $until=[DateTime]::UtcNow.AddSeconds(30)
 while(-not (Test-Path -LiteralPath $marker) -and [DateTime]::UtcNow -lt $until){Start-Sleep -Milliseconds 200}
 if(-not (Test-Path -LiteralPath $marker) -or [IO.File]::ReadAllText($marker) -cne 'READY'){throw 'QA_TASK_RUN_FAILED'}
 $settled=[DateTime]::UtcNow.AddSeconds(10)
 while((Get-ScheduledTask -TaskName $taskName -ErrorAction Stop).State -eq 'Running' -and [DateTime]::UtcNow -lt $settled){Start-Sleep -Milliseconds 200}
 $lastResult=(Get-ScheduledTaskInfo -TaskName $taskName -ErrorAction Stop).LastTaskResult
 if($lastResult -ne 0){throw ('QA_TASK_RESULT_'+$lastResult)}
 Disable-ScheduledTask -TaskName $taskName -ErrorAction Stop|Out-Null
 Write-Output '{"schedulerRegistration":true,"highestInteractiveToken":true,"protectedSddl":true,"fileActionRun":true,"lastTaskResult":0,"cleanupPending":true}'
}finally{
 if($registered){Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue}
 if(Test-Path -LiteralPath $root){Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue}
}
