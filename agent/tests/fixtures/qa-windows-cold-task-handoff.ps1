param([Parameter(Mandatory=$true)][ValidateSet('Arm','ArmSelfDisable','Disable','Cleanup')][string]$Mode,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$')][string]$Nonce)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
. (Join-Path $PSScriptRoot 'windows-maintenance-cold-task.ps1')
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'QA_HIGH_REQUIRED'}
$ownerSid=$identity.User.Value
$qaRoot=Join-Path $env:ProgramData 'PersonalCommandsColdTaskQA'
$transaction=Join-Path $qaRoot $Nonce
$taskName='PersonalCommands-ColdUpgrade-'+$Nonce
$system=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
if(-not (Test-Path -LiteralPath $qaRoot)){New-MaintenanceProtectedDirectory -Path $qaRoot -ReaderSid $ownerSid}
if(-not (Test-AdministratorOwnedPath $qaRoot)){throw 'QA_ROOT_UNPROTECTED'}
Assert-MaintenanceCanonicalPath $qaRoot
if($Mode -ceq 'Disable'){
 if(-not (Test-AdministratorOwnedPath $transaction)){throw 'QA_TRANSACTION_UNPROTECTED'}
 $arm=(Read-MaintenanceJson (Join-Path $transaction 'arm.json') 8192)
 $done=(Read-MaintenanceJson (Join-Path $transaction 'completed.json') 8192)
 if($arm.ownerSid -cne $ownerSid -or $done.ownerSid -cne $ownerSid -or
  $done.planSha256 -cne $arm.planSha256 -or $done.goSha256 -cne $arm.goSha256 -or
  $done.high -ne $true -or $done.armGenerationExited -ne $true){throw 'QA_TERMINAL_RECEIPT_INVALID'}
 $continuation=Join-Path $transaction 'continue.ps1'
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $ownerSid -SystemPowerShell $system `
  -ContinuationPath $continuation -PlanSha256 $arm.planSha256 -GoSha256 $arm.goSha256 -TransactionRoot $transaction
 $after=Assert-MaintenanceColdTask -TaskName $taskName -OwnerSid $ownerSid -SystemPowerShell $system `
  -ContinuationPath $continuation -PlanSha256 $arm.planSha256 -GoSha256 $arm.goSha256 -TransactionRoot $transaction -AllowDisabled
 [ordered]@{mode='Disable';taskName=$taskName;terminalReceiptVerified=$true;taskDisabled=($after.Enabled -eq $false);
  definitionDisabled=($after.Definition.Settings.Enabled -eq $false);taskState=[int]$after.State}|ConvertTo-Json -Compress
 exit 0
}
if($Mode -ceq 'Cleanup'){
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\')
 $task=$null;$tasks=$folder.GetTasks(0)
 for($i=1;$i -le $tasks.Count;$i++){
  $candidate=$tasks.Item($i)
  if($candidate.Name -ceq $taskName){$task=$candidate;break}
 }
 if($null -ne $task){
  if($task.State -eq 4){throw 'QA_TASK_STILL_RUNNING'}
  # Only this exact test-owned task is eligible for cleanup.
  if($null -eq $task.Definition -or $task.Definition.Actions.Count -ne 1 -or
   $task.Definition.Actions.Item(1).WorkingDirectory -ine $transaction -or
   $task.Definition.Actions.Item(1).Path -ine $system -or
   $task.Definition.Actions.Item(1).Arguments -notlike ('*'+(Join-Path $transaction 'continue.ps1')+'*')){throw 'QA_TASK_CHANGED'}
  $folder.DeleteTask($taskName,0)
 }
 if(Test-Path -LiteralPath $transaction){
  Assert-MaintenanceCanonicalPath $transaction
  if(-not (Test-AdministratorOwnedPath $transaction)){throw 'QA_TRANSACTION_UNPROTECTED'}
  [IO.Directory]::Delete($transaction,$true)
 }
 [ordered]@{mode='Cleanup';taskName=$taskName;taskAbsent=$true;transactionAbsent=(-not (Test-Path -LiteralPath $transaction))}|ConvertTo-Json -Compress
 exit 0
}
if(Test-Path -LiteralPath $transaction){throw 'QA_TRANSACTION_EXISTS'}
New-MaintenanceProtectedDirectory -Path $transaction -ReaderSid $ownerSid
$continuation=Join-Path $transaction 'continue.ps1'
$source=@'
param([Parameter(Mandatory=$true)][string]$PlanSha256,[Parameter(Mandatory=$true)][string]$GoSha256)
$ErrorActionPreference='Stop'
$arm=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'arm.json')))
if($PlanSha256 -cne $arm.planSha256 -or $GoSha256 -cne $arm.goSha256){throw 'QA_BINDING_CHANGED'}
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if($identity.User.Value -cne $arm.ownerSid -or
 -not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'QA_CONTINUATION_NOT_HIGH'}
$until=[DateTime]::UtcNow.AddSeconds(45)
do {
 $generationActive=$false;$actor=$null
 try{$actor=[Diagnostics.Process]::GetProcessById([int]$arm.armPid);$null=$actor.Handle
  $generationActive=($actor.StartTime.ToUniversalTime().Ticks.ToString() -ceq [string]$arm.armStartTicks -and -not $actor.HasExited)
 }catch [ArgumentException]{}finally{if($null -ne $actor){$actor.Dispose()}}
 if(-not $generationActive){break}
 Start-Sleep -Milliseconds 100
}while([DateTime]::UtcNow -lt $until)
if($generationActive){throw 'QA_ARM_STILL_ACTIVE'}
$self=[Diagnostics.Process]::GetCurrentProcess()
$receipt=[ordered]@{version=1;ownerSid=$identity.User.Value;high=$true;armPid=[int]$arm.armPid;armStartTicks=[string]$arm.armStartTicks;armSessionId=[int]$arm.armSessionId;armGenerationExited=$true;continuationPid=$self.Id;continuationStartTicks=$self.StartTime.ToUniversalTime().Ticks.ToString();continuationSessionId=$self.SessionId;sameSession=($self.SessionId -eq [int]$arm.armSessionId);planSha256=$PlanSha256;goSha256=$GoSha256}
$file=Join-Path $PSScriptRoot 'completed.json'
$handle=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try{$bytes=[Text.Encoding]::UTF8.GetBytes(($receipt|ConvertTo-Json -Compress));$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
if($arm.selfDisable -eq $true){
 . (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
 . (Join-Path $PSScriptRoot 'windows-maintenance-cold-task.ps1')
 $system=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
 $taskName='PersonalCommands-ColdUpgrade-'+[IO.Path]::GetFileName($PSScriptRoot)
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $identity.User.Value -SystemPowerShell $system `
  -ContinuationPath $PSCommandPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $PSScriptRoot
}
'@
Write-MaintenanceProtectedBytes -Path $continuation -Bytes ([Text.Encoding]::UTF8.GetBytes($source)) -ReaderSid $ownerSid
if($Mode -ceq 'ArmSelfDisable'){
 foreach($module in @('windows-maintenance-readiness.ps1','windows-maintenance-cold-task.ps1')){
  Write-MaintenanceProtectedBytes -Path (Join-Path $transaction $module) `
   -Bytes ([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot $module))) -ReaderSid $ownerSid
 }
}
$planSha=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes('qa-plan-'+$Nonce))
$goSha=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes('qa-go-'+$Nonce))
$self=[Diagnostics.Process]::GetCurrentProcess()
$arm=[ordered]@{version=1;ownerSid=$ownerSid;armPid=$PID;armStartTicks=$self.StartTime.ToUniversalTime().Ticks.ToString();armSessionId=$self.SessionId;planSha256=$planSha;goSha256=$goSha;selfDisable=($Mode -ceq 'ArmSelfDisable')}
Write-MaintenanceProtectedJson -Path (Join-Path $transaction 'arm.json') -Value $arm -ReaderSid $ownerSid
$task=Register-MaintenanceColdTask -TaskName $taskName -OwnerSid $ownerSid -SystemPowerShell $system -ContinuationPath $continuation -ContinuationSha256 (Get-FileHash -LiteralPath $continuation -Algorithm SHA256).Hash.ToLowerInvariant() -PlanSha256 $planSha -GoSha256 $goSha -TransactionRoot $transaction
$null=$task.Run($null)
[ordered]@{mode='Arm';taskName=$taskName;transaction=$transaction;armPid=$PID;armStartTicks=$arm.armStartTicks;taskRegistered=$true;taskStarted=$true;planSha256=$planSha;goSha256=$goSha}|ConvertTo-Json -Compress
