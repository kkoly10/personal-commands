# The stopped-worker recovery proof is valid only in the protected coordinator
# transaction. The caller still takes an independent kernel/history sample.
function Assert-RecoveryStageItem([string]$Path,[bool]$Directory){
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($item.PSIsContainer -ne $Directory -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'COORDINATOR_PROOF'}
 $acl=Get-Acl -LiteralPath $Path -ErrorAction Stop
 if(-not $acl.AreAccessRulesProtected -or $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544')){throw 'COORDINATOR_PROOF'}
 $write=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles
 foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  if($rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band $write) -ne 0 -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544')){throw 'COORDINATOR_PROOF'}
 }
 return $item
}
function Read-RecoveryStage([string]$Root,[string]$Name,[int]$Limit,[string]$Expected='',[bool]$AsJson=$true){
 $file=Assert-RecoveryStageItem (Join-Path $Root $Name) $false
 if($file.Length -gt $Limit){throw 'COORDINATOR_PROOF'}
 $bytes=[IO.File]::ReadAllBytes($file.FullName)
 if($bytes.Length -ne $file.Length){throw 'COORDINATOR_PROOF'}
 if($Expected -and (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Expected){throw 'COORDINATOR_PROOF'}
 if($AsJson){return (ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes)) -ErrorAction Stop)}
 return [Text.Encoding]::UTF8.GetString($bytes)
}
function Get-RecoveryTask([string]$Name){
 $task=Get-ScheduledTask -TaskPath '\' -TaskName $Name -ErrorAction Stop
 if(@($task).Count -ne 1 -or @($task.Actions).Count -ne 1){throw 'COORDINATOR_TASK'}
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
 $sddl=[string]$service.GetFolder('\').GetTask($Name).GetSecurityDescriptor(5)
 return @{name=$Name;task=$task;sddl=$sddl;xml=[xml](Export-ScheduledTask -TaskPath '\' -TaskName $Name -ErrorAction Stop)}
}
function Assert-RecoveryTaskDisabled($Saved,[string]$ExpectedName){
 if($Saved.name -cne $ExpectedName){throw 'COORDINATOR_TASK'}
 $actual=Get-RecoveryTask $ExpectedName
 if($actual.task.Settings.Enabled -or $actual.task.State -ne 'Disabled' -or $actual.sddl -cne $Saved.sddl){throw 'COORDINATOR_TASK'}
 $prior=[xml]$Saved.xml
 foreach($doc in @($prior,$actual.xml)){
  $settings=$doc.SelectSingleNode("//*[local-name()='Settings']")
  if($null -eq $settings){throw 'COORDINATOR_TASK'}
  foreach($enabled in @($settings.SelectNodes("*[local-name()='Enabled']"))){[void]$settings.RemoveChild($enabled)}
 }
 if($prior.OuterXml -cne $actual.xml.OuterXml){throw 'COORDINATOR_TASK'}
}
function Assert-RecoveryPrimary($Xml,[string]$CodeRoot,[string]$ConnectionState,[string]$OwnerSid,[string]$SystemPowerShell){
 $node=Join-Path $CodeRoot 'runtime\node.exe'
 $worker=Join-Path $CodeRoot 'scripts\start-device.mjs'
 $launcher=Join-Path $CodeRoot 'native\windows\launch-device.ps1'
 $expected='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$launcher+'" -NodePath "'+$node+'" -WorkerPath "'+$worker+'" -StateDir "'+$ConnectionState+'"'
 $exec=$Xml.Task.Actions.Exec
 $principal=@($Xml.Task.Principals.Principal)
 if(@($exec).Count -ne 1 -or $exec.Command -ine $SystemPowerShell -or $exec.Arguments -ine $expected -or $principal.Count -ne 1 -or $principal[0].LogonType -cne 'InteractiveToken'){throw 'COORDINATOR_TASK'}
 $level=$principal[0].SelectSingleNode("*[local-name()='RunLevel']")
 if($null -ne $level -and $level.InnerText -cne 'LeastPrivilege'){throw 'COORDINATOR_TASK'}
 $user=[string]$principal[0].UserId
 if($user -notmatch '^S-1-'){$user=([Security.Principal.NTAccount]$user).Translate([Security.Principal.SecurityIdentifier]).Value}
 if($user -cne $OwnerSid){throw 'COORDINATOR_TASK'}
}
function Assert-RecoveryTargetDefinition($Expected,$Current,[string]$OldSddl){
 if($Current.sddl -cne $OldSddl -or $Current.task.Principal.RunLevel -ne 'Limited'){throw 'COORDINATOR_TASK'}
 # Task Scheduler omits default nodes when exporting a registered task and
 # reinserts them when parsing its definition. Normalize both with its
 # in-memory schema before comparing every effective field.
 $actual=[xml]$Current.xml.OuterXml
 foreach($doc in @($Expected,$actual)){
  foreach($user in @($doc.SelectNodes("//*[local-name()='UserId']"))){
   if($user.InnerText -notmatch '^S-1-'){$user.InnerText=([Security.Principal.NTAccount]$user.InnerText).Translate([Security.Principal.SecurityIdentifier]).Value}
  }
 }
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
 $planned=$service.NewTask(0);$planned.XmlText=$Expected.OuterXml
 $observed=$service.NewTask(0);$observed.XmlText=$actual.OuterXml
 if(([xml]$planned.XmlText).Task.OuterXml -cne ([xml]$observed.XmlText).Task.OuterXml){throw 'COORDINATOR_TASK'}
}
function Confirm-OfflineCoordinatorProof($Request,$Identity,$Caller,$Parent){
 $proof=$Request.coordinatorProof;$phase=$Request.coordinatorPhase
 $currentSession=[Diagnostics.Process]::GetCurrentProcess().SessionId
 if($phase -notin @('commit','startup') -or $proof.schemaVersion -ne 2 -or $proof.kind -cne 'windows-already-offline-coordinator-proof-v2' -or $proof.ownerSid -cne $Identity.User.Value -or $proof.repairId -cnotmatch '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$' -or $proof.sessionId -lt 1 -or $currentSession -lt 1 -or $Caller.SessionId -ne $currentSession -or $Parent.SessionId -ne $currentSession -or ($phase -eq 'commit' -and $currentSession -ne $proof.sessionId)){throw 'COORDINATOR_PROOF'}
 $programFiles=[Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)
 $base=(Assert-RecoveryStageItem (Join-Path $programFiles 'PersonalCommandsColdRecovery') $true).FullName
 $sidRoot=(Assert-RecoveryStageItem (Join-Path $base $proof.ownerSid) $true).FullName
 $stage=(Assert-RecoveryStageItem (Join-Path $sidRoot $proof.repairId) $true).FullName
 $retained=Read-RecoveryStage $stage 'cold-process-proof.json' 16384
 $fields=@('schemaVersion','kind','ownerSid','sessionId','repairId','deviceId','accountId','oldRoot','trampolineRoot','targetRoot','channelSha256','offerSha256','requestSha256','coordinatorSha256')
 if(@($retained.PSObject.Properties).Count -ne $fields.Count){throw 'COORDINATOR_PROOF'}
 foreach($field in $fields){if($retained.$field -cne $proof.$field){throw 'COORDINATOR_PROOF'}}
 $plan=Read-RecoveryStage $stage 'request.json' 65536 $proof.requestSha256
 $null=Read-RecoveryStage $stage 'offer.json' 65536 $proof.offerSha256 $false
 $null=Read-RecoveryStage $stage 'coordinator.ps1' 524288 $proof.coordinatorSha256 $false
 $lock=Read-RecoveryStage $stage 'run.lock' 128 '' $false
 $arm=Read-RecoveryStage $stage 'arm.json' 8192
 $receipt=Read-RecoveryStage $stage 'receipt.json' 8192
 $prepared=Read-RecoveryStage $stage 'prepared.json' 32768
 $tasks=Read-RecoveryStage $stage 'tasks.json' 1048576
 $systemPowerShell=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
 if($proof.oldRoot -ine $proof.trampolineRoot -or $Request.additionalCodeRoots.Count -or $Request.retiredPids.Count){throw 'COORDINATOR_PROOF'}
 if($plan.schemaVersion -ne 2 -or $plan.mode -cne 'already-offline' -or $lock -cne $proof.repairId -or $arm.repairId -cne $proof.repairId -or $arm.requestSha256 -cne $proof.requestSha256 -or $prepared.repairId -cne $proof.repairId -or $prepared.requestSha256 -cne $proof.requestSha256 -or $prepared.scriptSha256 -cne $proof.coordinatorSha256){throw 'COORDINATOR_PROOF'}
 foreach($field in @('ownerSid','repairId','deviceId','accountId','oldRoot','targetRoot','offerSha256')){if($plan.$field -cne $proof.$field){throw 'COORDINATOR_PROOF'}}
 if($plan.expectedChannelSha256 -cne $proof.channelSha256 -or $plan.oldRoot -ine $Request.oldRoot -or $plan.targetRoot -ine $Request.targetRoot -or $plan.connectionStateDir -ine $Request.connectionStateDir -or (Join-Path $plan.stateDir 'visible-terminal') -ine $Request.visibleTerminalRoot -or $tasks.trampolineRoot -ine $proof.trampolineRoot){throw 'COORDINATOR_PROOF'}
 Assert-RecoveryPrimary ([xml]$tasks.primary.xml) $proof.trampolineRoot $plan.connectionStateDir $proof.ownerSid $systemPowerShell
 $name='PersonalCommands-ColdRecovery-'+$proof.repairId
 if($prepared.taskName -cne $name){throw 'COORDINATOR_TASK'}
 if($phase -eq 'commit'){
  $principal=[Security.Principal.WindowsPrincipal]::new($Identity)
  $task=Get-RecoveryTask $name
  if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or $receipt.phase -cne 'repairing' -or $task.task.State -ne 'Running' -or $task.sddl -cne $prepared.taskSddl -or $task.xml.OuterXml -cne ([xml]$prepared.taskXml).OuterXml){throw 'COORDINATOR_TASK'}
  $parentOwner=Invoke-CimMethod -InputObject $Parent -MethodName GetOwnerSid -ErrorAction Stop
  $expected=[string]$task.xml.Task.Actions.Exec.Arguments
  if($Parent.ExecutablePath -ine $systemPowerShell -or $Parent.SessionId -ne $proof.sessionId -or $parentOwner.ReturnValue -ne 0 -or $parentOwner.Sid -cne $proof.ownerSid -or
     ($Parent.CommandLine -ine ('"'+$systemPowerShell+'" '+$expected) -and $Parent.CommandLine -ine ($systemPowerShell+' '+$expected))){throw 'COORDINATOR_TASK'}
  Assert-RecoveryTaskDisabled $tasks.primary 'Personal Commands Device'
 }else{
  if($receipt.phase -notin @('committed','committed_unverified','committed_owner_control_held')){throw 'COORDINATOR_TASK'}
  $target=[xml](Read-RecoveryStage $stage 'target-task.xml' 32768 $prepared.targetTaskXmlSha256 $false)
  Assert-RecoveryPrimary $target $proof.targetRoot $plan.connectionStateDir $proof.ownerSid $systemPowerShell
  $current=Get-RecoveryTask 'Personal Commands Device'
  if(-not $current.task.Settings.Enabled -or $current.task.State -ne 'Running'){throw 'COORDINATOR_TASK'}
  Assert-RecoveryPrimary $current.xml $proof.targetRoot $plan.connectionStateDir $proof.ownerSid $systemPowerShell
  Assert-RecoveryTargetDefinition $target $current $tasks.primary.sddl
 }
 Assert-RecoveryTaskDisabled $tasks.broker ('PersonalCommands-Maintenance-'+$proof.ownerSid)
 if($null -ne $tasks.mesh){Assert-RecoveryTaskDisabled $tasks.mesh 'Personal Commands Mesh KVM'}
 elseif(Get-ScheduledTask -TaskPath '\' -TaskName 'Personal Commands Mesh KVM' -ErrorAction SilentlyContinue){throw 'COORDINATOR_TASK'}
 return [ordered]@{repairId=$proof.repairId;requestSha256=$proof.requestSha256;coordinatorSha256=$proof.coordinatorSha256;phase=$phase;sessionId=$currentSession}
}
