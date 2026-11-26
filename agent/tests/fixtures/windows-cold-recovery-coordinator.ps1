param([Parameter(Mandatory=$true)][string]$Source)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($Source,[ref]$tokens,[ref]$errors)
if($errors.Count){throw ('COORDINATOR_SYNTAX: '+$errors[0].Message)}
$names=@('Deny','Digest-Bytes','Full','Canonical','Same','Task-Root','Mesh-Root','Classify-Commit','Check-Snapshot','Check-Disabled-Snapshot','Check-Original-Or-Disabled','Restore-Precommit','Capture-Proof','Property-Value','Target-Ready','Assert-Coordinator-Security','Disarm-Unstarted','Wait-Quiet','Owner-ProcessHost-Active')
foreach($name in $names){
 $node=@($ast.FindAll({param($value) $value -is [Management.Automation.Language.FunctionDefinitionAst] -and $value.Name -ceq $name},$true))
 if($node.Count -ne 1){throw ('COORDINATOR_FUNCTION_MISSING: '+$name)}
 Invoke-Expression $node[0].Extent.Text
}
$base=Join-Path ([IO.Path]::GetTempPath()) ('pc-cold-coordinator-test-'+[Guid]::NewGuid().ToString('N'))
try{
 $old=Join-Path $base 'old';$new=Join-Path $base 'new';$state=Join-Path $base 'state'
 $runtime=Join-Path $state 'runtime'
 $launch=Join-Path $old 'native\windows\launch-device.ps1'
 $mesh=Join-Path $old 'native\windows\launch-mesh-kvm-sidecar.ps1'
 New-Item -ItemType Directory -Path (Split-Path $launch -Parent) -Force|Out-Null
 New-Item -ItemType Directory -Path $new,$runtime -Force|Out-Null
 [IO.File]::WriteAllText($launch,'fixture');[IO.File]::WriteAllText($mesh,'fixture')
 $ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

 # Exercise the actual Prepare construction with the script's original validated
 # parameters in the same scope. The older function-only tests never ran this
 # boundary. NewTask and Actions.Create are real COM calls; no task is registered.
 $prepareBlocks=@($ast.EndBlock.Statements|Where-Object {
  $_ -is [Management.Automation.Language.IfStatementAst] -and $_.Clauses.Count -eq 1 -and
  $_.Clauses[0].Item1.Extent.Text -ceq '$Action -eq ''Prepare'''
 })
 if($prepareBlocks.Count -ne 1 -or $null -eq $ast.ParamBlock){throw 'PREPARE_CONSTRUCTION_BOUNDARY_MISSING'}
 $prepareStatements=@($prepareBlocks[0].Clauses[0].Item2.Statements)
 $constructionStarts=@();$registrationStarts=@()
 for($index=0;$index -lt $prepareStatements.Count;$index++){
  $statement=$prepareStatements[$index]
  $newTask=@($statement.FindAll({param($value)
   $value -is [Management.Automation.Language.InvokeMemberExpressionAst] -and
   $value.Member.Extent.Text -ceq 'NewTask'
  },$true))
  $register=@($statement.FindAll({param($value)
   $value -is [Management.Automation.Language.InvokeMemberExpressionAst] -and
   $value.Member.Extent.Text -ceq 'RegisterTaskDefinition'
  },$true))
  if($newTask.Count){$constructionStarts+=@($index)}
  if($register.Count){$registrationStarts+=@($index)}
 }
 if($constructionStarts.Count -ne 1 -or $registrationStarts.Count -ne 1 -or
    $constructionStarts[0] -ge $registrationStarts[0]){throw 'PREPARE_CONSTRUCTION_BOUNDARY_CHANGED'}
 $constructionText=(@($prepareStatements[$constructionStarts[0]..($registrationStarts[0]-1)]|ForEach-Object {$_.Extent.Text}) -join [Environment]::NewLine)
 $constructionPrelude=@'
$ErrorActionPreference='Stop'
$service=New-Object -ComObject 'Schedule.Service'
$service.Connect()
$plan=$constructionPlan
$powerShell=$constructionPowerShell
$args=$constructionArguments
$root=$constructionRoot
'@
 $constructionReadback=@'
$execAction=$definition.Actions.Item(1)
[pscustomobject]@{
 action=[string]$Action
 count=[int]$definition.Actions.Count
 path=[string]$execAction.Path
 arguments=[string]$execAction.Arguments
 workingDirectory=[string]$execAction.WorkingDirectory
}
'@
 $constructionScript=[scriptblock]::Create(($ast.ParamBlock.Extent.Text,$constructionPrelude,$constructionText,$constructionReadback -join [Environment]::NewLine))
 # Fail closed if source movement would bring any registration into this fixture.
 $registrations=@($constructionScript.Ast.FindAll({param($value)
  $value -is [Management.Automation.Language.InvokeMemberExpressionAst] -and
  $value.Member.Extent.Text -ceq 'RegisterTaskDefinition'
 },$true))
 if($registrations.Count){throw 'PREPARE_FIXTURE_WOULD_REGISTER_TASK'}
 $constructionPlan=[pscustomobject]@{ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value}
 $constructionPowerShell=$ps
 $constructionRoot=$new
 $constructionRequest=Join-Path $base 'request.json'
 $constructionArguments='-NoLogo -NoProfile -NonInteractive -File "'+(Join-Path $new 'coordinator.ps1')+'" -Action Run -RequestPath "'+$constructionRequest+'" -RequestSha256 '+('a'*64)+' -CoordinatorSha256 '+('b'*64)
 $constructed=& $constructionScript -Action Prepare -RequestPath $constructionRequest -RequestSha256 ('a'*64) -CoordinatorSha256 ('b'*64)
 if($constructed.action -cne 'Prepare'){throw 'PREPARE_ACTION_PARAMETER_CHANGED'}
 if($constructed.count -ne 1 -or $constructed.path -cne $constructionPowerShell -or
    $constructed.arguments -cne $constructionArguments -or
    $constructed.workingDirectory -cne $constructionRoot){throw 'PREPARE_TASK_ACTION_WRONG'}

 $node=Join-Path $old 'runtime\node.exe';$worker=Join-Path $old 'scripts\start-device.mjs'
 $primaryArgs='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$launch+'" -NodePath "'+$node+'" -WorkerPath "'+$worker+'" -StateDir "'+$state+'"'
 $ns=' xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"'
 $primaryXml='<Task'+$ns+'><Settings><Enabled>true</Enabled></Settings><Actions><Exec><Command>'+$ps+'</Command><Arguments>'+$primaryArgs+'</Arguments></Exec></Actions></Task>'
 if((Task-Root @{xml=$primaryXml} 'launch-device.ps1' $state) -ine $old){throw 'PRIMARY_ROOT_WRONG'}
 try{$null=Task-Root @{xml=$primaryXml} 'launch-device.ps1' (Join-Path $base 'foreign');throw 'PRIMARY_FOREIGN_ACCEPTED'}catch{if($_.Exception.Message -ne 'COLD_COORDINATOR_TASK_CHANGED'){throw}}
 $hostExe=Join-Path $old 'bin\windows\MeshKvmHost.exe';$meshWorker=Join-Path $old 'scripts\start-mesh-kvm-sidecar.mjs'
 $meshArgs='--mesh-kvm-task "'+$mesh+'" "'+$node+'" "'+$meshWorker+'" "'+$state+'"'
 $meshXml='<Task'+$ns+'><Settings><Enabled>true</Enabled></Settings><Actions><Exec><Command>'+$hostExe+'</Command><Arguments>'+$meshArgs+'</Arguments></Exec></Actions></Task>'
 if((Mesh-Root @{xml=$meshXml} $state) -ine $old){throw 'MESH_ROOT_WRONG'}
 try{$null=Mesh-Root @{xml=$meshXml} (Join-Path $base 'foreign');throw 'MESH_FOREIGN_ACCEPTED'}catch{if($_.Exception.Message -ne 'COLD_COORDINATOR_MESH_FOREIGN'){throw}}

 $manifest=[pscustomobject]@{sequence=12;sourceCommit=('b'*40)}
 $payload=[Text.Encoding]::UTF8.GetBytes(($manifest|ConvertTo-Json -Compress))
 $digest=Digest-Bytes $payload
 $script:offer=[pscustomobject]@{keyId='fleet';payload=[Convert]::ToBase64String($payload);signature='fixture-signature'}
 function Stage-Root($Plan){return $base}
 function Read-Json([string]$Value,[int]$Limit=65536){
  if($Value.EndsWith('offer.json')){return $script:offer}
  if($Value.EndsWith('tasks.json')){return $script:unarmedSaved}
  return [pscustomobject]@{repairId=$plan.repairId;previousChannelSha256=$plan.expectedChannelSha256;target=[pscustomobject]@{input=[pscustomobject]@{root=$new}}}
 }
 $plan=[pscustomobject]@{schemaVersion=1;expectedChannelSha256=('a'*64);targetRoot=$new;repairId='11111111-1111-4111-8111-111111111111';ownerSid='S-1-5-21-1-2-3-1001';oldRoot=$old;stateDir=$runtime;connectionStateDir=$state}
 $safeSddl='O:BAG:BAD:PAI(A;;FA;;;SY)(A;;FA;;;BA)(A;;0x1200a9;;;'+$plan.ownerSid+')'
 Assert-Coordinator-Security $safeSddl $plan.ownerSid
 try{Assert-Coordinator-Security $safeSddl.Replace('D:PAI','D:AI') $plan.ownerSid;throw 'UNPROTECTED_TASK_ACCEPTED'}catch{if($_.Exception.Message -ne 'COLD_COORDINATOR_TASK_ACL_INVALID'){throw}}
 try{Assert-Coordinator-Security $safeSddl.Replace('(A;;FA;;;SY)','(A;;0x1200a9;;;'+$plan.ownerSid+')') $plan.ownerSid;throw 'DUPLICATE_OWNER_ACE_ACCEPTED'}catch{if($_.Exception.Message -ne 'COLD_COORDINATOR_TASK_ACL_INVALID'){throw}}
 $before=@{sha256=('a'*64);state=[pscustomobject]@{selected=[pscustomobject]@{input=[pscustomobject]@{root=$old};operatorRepairId=$null}}}
 $selection=[pscustomobject]@{input=[pscustomobject]@{root=$new;envelope=$script:offer};digest=$digest;operatorRepairId=$plan.repairId}
 $after=@{sha256=('b'*64);state=[pscustomobject]@{selected=$selection;highestSequence=12;highestDigest=$digest}}
 if((Classify-Commit $plan $before) -cne 'precommit' -or (Classify-Commit $plan $after) -cne 'committed'){throw 'COMMIT_CLASSIFICATION_WRONG'}
 $after.state.highestDigest=('0'*64)
 if((Classify-Commit $plan $after) -cne 'ambiguous'){throw 'ALTERED_DIGEST_ACCEPTED'}
 $after.state.highestDigest=$digest;$after.state.highestSequence=13
 if((Classify-Commit $plan $after) -cne 'ambiguous'){throw 'ALTERED_SEQUENCE_ACCEPTED'}
 $after.state.highestSequence=12;$selection.input.envelope=[pscustomobject]@{keyId='fleet';payload=$script:offer.payload;signature='wrong'}
 if((Classify-Commit $plan $after) -cne 'ambiguous'){throw 'ALTERED_ENVELOPE_ACCEPTED'}
 $selection.input.envelope=$script:offer
 $other=@{sha256=('b'*64);state=[pscustomobject]@{selected=[pscustomobject]@{input=[pscustomobject]@{root=$old};operatorRepairId=$null}}}
 if((Classify-Commit $plan $other) -cne 'ambiguous'){throw 'AMBIGUOUS_CHANNEL_ACCEPTED'}
 $selection.PSObject.Properties.Remove('operatorRepairId')
 $recordPath=Join-Path (Join-Path $state 'operator-cold-repairs-windows') ($plan.repairId+'.json')
 New-Item -ItemType Directory -Path (Split-Path $recordPath -Parent) -Force|Out-Null
 [IO.File]::WriteAllText($recordPath,'{}')
 if((Classify-Commit $plan $after) -cne 'committed'){throw 'CONSUMED_MARKER_RECORD_REJECTED'}
 $selection|Add-Member -MemberType NoteProperty -Name operatorRepairId -Value $plan.repairId

 $script:observed=$before;$script:started=@();$script:controlActive=$false
 $disabledXml=$primaryXml.Replace('<Enabled>true</Enabled>','<Enabled>false</Enabled>')
 $disabledMeshXml=$meshXml.Replace('<Enabled>true</Enabled>','<Enabled>false</Enabled>')
 $saved=@{primary=@{name='Personal Commands Device';xml=$primaryXml;sddl='O:BAG:BAD:P(A;;FA;;;SY)';enabled=$true;state='Running'};mesh=@{name='Personal Commands Mesh KVM';xml=$meshXml;sddl='O:BAG:BAD:P(A;;FA;;;SY)';enabled=$true;state='Running'};broker=@{name='PersonalCommands-Maintenance-owner';xml=$primaryXml;sddl='O:BAG:BAD:P(A;;FA;;;SY)';enabled=$true;state='Running'}}
 $script:taskStates=@{
  'Personal Commands Device'=@{name='Personal Commands Device';xml=$disabledXml;sddl=$saved.primary.sddl;enabled=$false;state='Disabled'}
  'Personal Commands Mesh KVM'=@{name='Personal Commands Mesh KVM';xml=$disabledMeshXml;sddl=$saved.mesh.sddl;enabled=$false;state='Disabled'}
  'PersonalCommands-Maintenance-owner'=@{name='PersonalCommands-Maintenance-owner';xml=$disabledXml;sddl=$saved.broker.sddl;enabled=$false;state='Disabled'}
 }
 function Channel($Plan){return $script:observed}
 function Snapshot([string]$Name){return $script:taskStates[$Name]}
 function Controls($Plan){if($script:controlActive){throw 'OWNER_STOPPED'}}
 function Enable-ScheduledTask([string]$TaskName,[string]$ErrorAction){
  $item=$script:taskStates[$TaskName];$item.enabled=$true;$item.xml=$item.xml.Replace('<Enabled>false</Enabled>','<Enabled>true</Enabled>');$item.state='Ready'
 }
 function Start-ScheduledTask([string]$TaskName,[string]$ErrorAction){$script:started+=@($TaskName);$script:taskStates[$TaskName].state='Running'}
 if((Restore-Precommit $plan $saved) -cne 'old_tasks_restart_dispatched_unverified' -or $script:started.Count -ne 3){throw 'PRECOMMIT_RESTART_WRONG'}
 $script:started=@();$script:taskStates[$saved.primary.name].enabled=$false;$script:taskStates[$saved.primary.name].xml=$disabledXml;$script:taskStates[$saved.primary.name].state='Disabled'
 if((Restore-Precommit $plan $saved) -cne 'old_tasks_restart_dispatched_unverified' -or $script:started.Count -ne 1){throw 'MIXED_DISABLE_RECOVERY_WRONG'}
 $script:started=@();$script:observed=$after
 try{$null=Restore-Precommit $plan $saved;throw 'POSTCOMMIT_ROLLBACK_ACCEPTED'}catch{if($_.Exception.Message -ne 'COLD_COORDINATOR_NO_POSTCOMMIT_ROLLBACK'){throw}}
 if($script:started.Count){throw 'POSTCOMMIT_TASK_RESTARTED'}
 $script:observed=$before;$script:controlActive=$true
 if((Restore-Precommit $plan $saved) -cne 'owner_control_active' -or $script:started.Count){throw 'STOP_CONTROL_IGNORED'}
 $script:controlActive=$false
 $script:taskStates[$saved.broker.name].sddl='CHANGED'
 try{$null=Restore-Precommit $plan $saved;throw 'BROKER_SDDL_CHANGE_ACCEPTED'}catch{if($_.Exception.Message -ne 'COLD_COORDINATOR_TASK_CHANGED'){throw}}
 $script:taskStates[$saved.broker.name].sddl=$saved.broker.sddl
 $script:unarmedSaved=$saved;$script:disabledWatchdogs=@();$script:unarmedReceipt=$null
 $coordinatorName='PC-QA-Coordinator';$watchdogName='PC-QA-Watchdog'
 $coordinatorXml='<Task'+$ns+'><Settings><Enabled>true</Enabled></Settings></Task>'
 $coordinatorDisabled=$coordinatorXml.Replace('<Enabled>true</Enabled>','<Enabled>false</Enabled>')
 $script:taskStates[$coordinatorName]=@{name=$coordinatorName;xml=$coordinatorXml;sddl='fixture';enabled=$true;state='Ready'}
 $prepared=@{taskXml=$coordinatorXml;taskSddl='fixture';taskXmlSha256=(Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($coordinatorXml)))}
 function Put-Json([string]$Value,$Body,[string]$ReaderSid){$script:unarmedReceipt=$Body}
 function Disable-ScheduledTask([string]$TaskName,[string]$ErrorAction){$script:disabledWatchdogs+=@($TaskName)}
 Disarm-Unstarted $plan $base $prepared $coordinatorName $watchdogName $false
 if($script:unarmedReceipt.phase -cne 'unarmed_disarmed' -or $script:disabledWatchdogs.Count -ne 1){throw 'UNARMED_WATCHDOG_NOT_DISARMED'}
 Disarm-Unstarted $plan $base $prepared $coordinatorName $watchdogName $true
 if($script:unarmedReceipt.phase -cne 'no_run_disarmed' -or $script:disabledWatchdogs.Count -ne 2){throw 'NO_RUN_WATCHDOG_NOT_DISARMED'}
 $script:taskStates[$coordinatorName].xml=$coordinatorDisabled;$script:taskStates[$coordinatorName].enabled=$false;$script:taskStates[$coordinatorName].state='Disabled'
 Disarm-Unstarted $plan $base $prepared $coordinatorName $watchdogName $true
 if($script:unarmedReceipt.phase -cne 'no_run_disarmed' -or $script:disabledWatchdogs.Count -ne 3){throw 'PRELOCK_FAILURE_NOT_DISARMED'}
 $script:taskStates[$coordinatorName].xml=$coordinatorXml;$script:taskStates[$coordinatorName].enabled=$true;$script:taskStates[$coordinatorName].state='Ready'
 $script:taskStates[$saved.primary.name].xml=$disabledXml;$script:taskStates[$saved.primary.name].enabled=$false
 try{Disarm-Unstarted $plan $base $prepared $coordinatorName $watchdogName $true;throw 'PARTIAL_RETIREMENT_DISARMED'}catch{if($_.Exception.Message -ne 'COLD_COORDINATOR_TASK_CHANGED'){throw}}
 $script:taskStates[$saved.primary.name].xml=$primaryXml;$script:taskStates[$saved.primary.name].enabled=$true

 if(Target-Ready $null @{state=[pscustomobject]@{selected=[pscustomobject]@{}}} 'device' $manifest.sourceCommit){throw 'ABSENT_STATUS_ACCEPTED'}
 $view=[pscustomobject]@{status='connected';deviceId='device';supervisor=[pscustomobject]@{sourceCommit=$manifest.sourceCommit};control=[pscustomobject]@{sourceCommit=$manifest.sourceCommit}}
 if(-not (Target-Ready $view @{state=[pscustomobject]@{selected=[pscustomobject]@{}}} 'device' $manifest.sourceCommit)){throw 'LIVE_STATUS_REJECTED'}
 $stamp=[DateTime]::UtcNow;$script:processRows=@(
  [pscustomobject]@{Name='node.exe';ExecutablePath=$node;CommandLine=('"'+$node+'" "'+$worker+'"');ProcessId=8101;ParentProcessId=1;CreationDate=$stamp},
  [pscustomobject]@{Name='node.exe';ExecutablePath=$node;CommandLine=('"'+$node+'" "'+(Join-Path $old 'src\companion\supervisor-entry.mjs')+'"');ProcessId=8102;ParentProcessId=8101;CreationDate=$stamp},
  [pscustomobject]@{Name='MeshKvmHost.exe';ExecutablePath=$hostExe;CommandLine=('"'+$hostExe+'" '+$meshArgs);ProcessId=8103;ParentProcessId=1;CreationDate=$stamp}
 )
 function Get-CimInstance([string]$ClassName,[string]$ErrorAction){return $script:processRows}
 function Invoke-CimMethod($InputObject,[string]$MethodName,[string]$ErrorAction){
  $sid=if($null -ne $InputObject.PSObject.Properties['OwnerSid']){$InputObject.OwnerSid}else{$plan.ownerSid}
  return @{ReturnValue=0;Sid=$sid}
 }
 $proof=Capture-Proof $plan @{trampolineRoot=$old}
 if($proof.retiredProcesses.Count -ne 3 -or @($proof.retiredProcesses|Where-Object {$_.role -eq 'opaque_owner_actor'}).Count -ne 1){throw 'MESH_ACTOR_PROOF_WRONG'}
 $script:processRows=@([pscustomobject]@{Name='ProcessHost.exe';OwnerSid='S-1-5-21-9-9-9-1002'})
 Wait-Quiet $plan.ownerSid
 Write-Output '{"syntax":true,"prepareTaskConstruction":true,"prepareActionPreserved":true,"taskNamespace":true,"primaryBinding":true,"meshBinding":true,"exactCommit":true,"mixedRollback":true,"postcommitNoRollback":true,"stopPreserved":true,"sddlPreserved":true,"coordinatorAcl":true,"absentStatus":true,"orphanWatchdog":true,"prelockFailure":true,"foreignUserProcessHost":true,"meshProof":true}'
}finally{
 if(Test-Path -LiteralPath $base){Remove-Item -LiteralPath $base -Recurse -Force}
}
