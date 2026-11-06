# Register only the fixed, hash-bound cold continuation. The caller is the
# existing owner-enrolled High broker; this module never creates an elevation
# path from a standard user process.
function Get-MaintenanceColdTaskDescriptor([string]$OwnerSid) {
 if($OwnerSid -cnotmatch '^S-1-5-21-(?:[0-9]+-){3}[0-9]+$'){throw 'MAINTENANCE_COLD_OWNER_INVALID'}
 return 'O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;'+$OwnerSid+')'
}

function Assert-MaintenanceColdTaskSecurity($Task,[string]$OwnerSid) {
 $expected=New-Object Security.AccessControl.RawSecurityDescriptor((Get-MaintenanceColdTaskDescriptor $OwnerSid))
 $actual=New-Object Security.AccessControl.RawSecurityDescriptor($Task.GetSecurityDescriptor(7))
 if($actual.Owner.Value -cne $expected.Owner.Value -or $actual.Group.Value -cne $expected.Group.Value -or
  -not $actual.ControlFlags.HasFlag([Security.AccessControl.ControlFlags]::DiscretionaryAclPresent) -or
  $actual.DiscretionaryAcl.Count -lt 3 -or $actual.DiscretionaryAcl.Count -gt 4){throw 'MAINTENANCE_COLD_TASK_ACL_CHANGED'}
 # Task Scheduler normalizes GRGX to 0x1200a9 and may add a duplicate
 # read-only FR ACE. Accept only that exact bounded, non-writable expansion.
 $wanted=@{'S-1-5-18'=2032127;'S-1-5-32-544'=2032127}
 $ownerMasks=New-Object 'Collections.Generic.List[int]'
 foreach($ace in $actual.DiscretionaryAcl){
  if($ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed -or
   $ace.AceFlags -ne [Security.AccessControl.AceFlags]::None){throw 'MAINTENANCE_COLD_TASK_ACL_CHANGED'}
  if($ace.SecurityIdentifier.Value -ceq $OwnerSid){
   if($ace.AccessMask -notin @(1179817,1179785)) {throw 'MAINTENANCE_COLD_TASK_ACL_CHANGED'}
   $ownerMasks.Add([int]$ace.AccessMask)
  }elseif($wanted.ContainsKey($ace.SecurityIdentifier.Value)){
   if($wanted[$ace.SecurityIdentifier.Value] -ne $ace.AccessMask){throw 'MAINTENANCE_COLD_TASK_ACL_CHANGED'}
   [void]$wanted.Remove($ace.SecurityIdentifier.Value)
  }else{throw 'MAINTENANCE_COLD_TASK_ACL_CHANGED'}
 }
 if($wanted.Count -ne 0 -or $ownerMasks.Count -lt 1 -or $ownerMasks.Count -gt 2 -or
  -not $ownerMasks.Contains(1179817)){throw 'MAINTENANCE_COLD_TASK_ACL_CHANGED'}
}

function Assert-MaintenanceColdTask([string]$TaskName,[string]$OwnerSid,[string]$SystemPowerShell,[string]$ContinuationPath,[string]$PlanSha256,[string]$GoSha256,[string]$TransactionRoot,[switch]$AllowDisabled) {
 if($TaskName -cnotmatch '^PersonalCommands-ColdUpgrade-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
  $PlanSha256 -cnotmatch '^[a-f0-9]{64}$' -or $GoSha256 -cnotmatch '^[a-f0-9]{64}$') {throw 'MAINTENANCE_COLD_TASK_BINDING_INVALID'}
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\');$task=$folder.GetTask($TaskName)
 $definition=$task.Definition
 $sid=Resolve-MaintenanceAccountSid ([string]$definition.Principal.UserId)
 $expectedArguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$ContinuationPath+'" -PlanSha256 '+$PlanSha256+' -GoSha256 '+$GoSha256
 if($sid -cne $OwnerSid -or $definition.Principal.LogonType -ne 3 -or $definition.Principal.RunLevel -ne 1 -or
  $definition.Actions.Count -ne 1 -or $definition.Triggers.Count -ne 1 -or
  $definition.Actions.Item(1).Type -ne 0 -or $definition.Actions.Item(1).Path -ine $SystemPowerShell -or
  $definition.Actions.Item(1).Arguments -cne $expectedArguments -or
  $definition.Actions.Item(1).WorkingDirectory -ine $TransactionRoot -or
  $definition.Triggers.Item(1).Type -ne 9 -or
  $definition.Triggers.Item(1).Enabled -ne $true -or
  (Resolve-MaintenanceAccountSid ([string]$definition.Triggers.Item(1).UserId)) -cne $OwnerSid -or
  $definition.Settings.ExecutionTimeLimit -cne 'PT30M' -or
  $definition.Settings.MultipleInstances -ne 2 -or $definition.Settings.RestartCount -ne 3 -or
  $definition.Settings.RestartInterval -cne 'PT1M' -or
  $definition.Settings.DisallowStartIfOnBatteries -ne $false -or
  $definition.Settings.StopIfGoingOnBatteries -ne $false){throw 'MAINTENANCE_COLD_TASK_CHANGED'}
 if($definition.Settings.Enabled -ne [bool]$task.Enabled -or
  (-not $AllowDisabled -and $task.Enabled -ne $true)){throw 'MAINTENANCE_COLD_TASK_CHANGED'}
 Assert-MaintenanceColdTaskSecurity $task $OwnerSid
 return $task
}

function Disable-MaintenanceColdTerminalTask([string]$TaskName,[string]$OwnerSid,[string]$SystemPowerShell,[string]$ContinuationPath,[string]$PlanSha256,[string]$GoSha256,[string]$TransactionRoot) {
 # A committed/refused/expired protected receipt is written before this call.
 # Keep the task and its ACL for audit, but prevent its logon trigger from
 # launching after the bounded recovery window or a completed operation.
 $task=Assert-MaintenanceColdTask -TaskName $TaskName -OwnerSid $OwnerSid -SystemPowerShell $SystemPowerShell `
  -ContinuationPath $ContinuationPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $TransactionRoot -AllowDisabled
 if($task.Enabled){$task.Enabled=$false}
 $verified=Assert-MaintenanceColdTask -TaskName $TaskName -OwnerSid $OwnerSid -SystemPowerShell $SystemPowerShell `
  -ContinuationPath $ContinuationPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $TransactionRoot -AllowDisabled
 if($verified.Enabled -ne $false -or $verified.Definition.Settings.Enabled -ne $false){throw 'MAINTENANCE_COLD_TASK_DISABLE_UNCONFIRMED'}
 return $verified
}

function Register-MaintenanceColdTask([string]$TaskName,[string]$OwnerSid,[string]$SystemPowerShell,[string]$ContinuationPath,[string]$ContinuationSha256,[string]$PlanSha256,[string]$GoSha256,[string]$TransactionRoot) {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 if($identity.User.Value -cne $OwnerSid -or
  -not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'MAINTENANCE_COLD_HIGH_REQUIRED'}
 if($TransactionRoot -ine (Split-Path $ContinuationPath -Parent) -or
  $SystemPowerShell -ine (Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe') -or
  $ContinuationSha256 -cnotmatch '^[a-f0-9]{64}$' -or
  $TaskName -cnotmatch '^PersonalCommands-ColdUpgrade-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$') {throw 'MAINTENANCE_COLD_TASK_BINDING_INVALID'}
 foreach($path in @($SystemPowerShell,$ContinuationPath,$TransactionRoot)) {Assert-MaintenanceCanonicalPath $path}
 if(-not (Test-AdministratorOwnedPath $ContinuationPath) -or -not (Test-AdministratorOwnedPath $TransactionRoot) -or
  (Get-FileHash -LiteralPath $ContinuationPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ContinuationSha256){throw 'MAINTENANCE_COLD_TASK_SOURCE_CHANGED'}
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\')
 foreach($prior in @($folder.GetTasks(0))){if($prior.Name -ceq $TaskName){throw 'MAINTENANCE_COLD_TASK_EXISTS'}}
 $definition=$service.NewTask(0)
 $definition.RegistrationInfo.Description='One bounded Personal Commands protected maintenance continuation.'
 $definition.Principal.UserId=$OwnerSid;$definition.Principal.LogonType=3;$definition.Principal.RunLevel=1
 $definition.Settings.Enabled=$true;$definition.Settings.ExecutionTimeLimit='PT30M';$definition.Settings.MultipleInstances=2
 $definition.Settings.RestartCount=3;$definition.Settings.RestartInterval='PT1M'
 $definition.Settings.DisallowStartIfOnBatteries=$false;$definition.Settings.StopIfGoingOnBatteries=$false
 $trigger=$definition.Triggers.Create(9);$trigger.UserId=$OwnerSid;$trigger.Enabled=$true
 $action=$definition.Actions.Create(0);$action.Path=$SystemPowerShell
 $action.Arguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$ContinuationPath+'" -PlanSha256 '+$PlanSha256+' -GoSha256 '+$GoSha256
 $action.WorkingDirectory=$TransactionRoot
 $task=$folder.RegisterTaskDefinition($TaskName,$definition,2,$OwnerSid,$null,3,(Get-MaintenanceColdTaskDescriptor $OwnerSid))
 return Assert-MaintenanceColdTask $TaskName $OwnerSid $SystemPowerShell $ContinuationPath $PlanSha256 $GoSha256 $TransactionRoot
}
