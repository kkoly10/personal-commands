# External operation only. This library never registers tasks or changes controls.
function Invoke-PcActivationMonitor($Plan,[string]$PlanFile,[string]$PlanSha256) {
 $ErrorActionPreference='Stop'
 $directory=[IO.Path]::GetDirectoryName($PlanFile);$statusPath=Join-Path $directory 'operation-status.json'
 $job=[IntPtr]::Zero;$child=$null;$claim=$null;$claimed=$false;$script:pcRemoteSeen=$false;$script:pcFullSeen=$false
 function BoundFile([string]$File,[string]$Hash) {
  if(-not [IO.Path]::IsPathRooted($File) -or $Hash -cnotmatch '^[a-f0-9]{64}$'){throw 'OPERATION_BINDING_INVALID'}
  $item=Get-Item -LiteralPath $File -Force
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Hash){throw 'OPERATION_BOUND_BYTES_CHANGED'}
 }
 function Held {
  try {
   if((Test-Path -LiteralPath $Plan.killSwitchFile) -or (Test-Path -LiteralPath (Join-Path $Plan.controlStateDir 'PRIVATE_HUMAN')) -or (Test-Path -LiteralPath (Join-Path $Plan.deviceStateDir 'CONNECTION_PAUSED'))){return $true}
   $remote=Join-Path $Plan.controlStateDir 'PRIVATE_REMOTE.json'
   if(-not (Test-Path -LiteralPath $remote)){return $script:pcRemoteSeen}
   $info=Get-Item -LiteralPath $remote -Force
   if($info.PSIsContainer -or $info.Length -gt 4096 -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $true}
   $privacy=Get-Content -LiteralPath $remote -Raw -Encoding UTF8|ConvertFrom-Json
   if($privacy.version -ne 1 -or $privacy.active -isnot [bool] -or ($privacy.epoch -isnot [long] -and $privacy.epoch -isnot [int]) -or $privacy.epoch -lt 0){return $true}
   if($privacy.epoch -gt 0){$script:pcRemoteSeen=$true}
   return $privacy.active
  }catch{return $true}
 }
 function SilentModeAllowed {
  $file=Join-Path $Plan.controlStateDir 'full-control.json'
  try {
   if(-not (Test-Path -LiteralPath $file)){return $false}
   $item=Get-Item -LiteralPath $file -Force
   if($item.PSIsContainer -or $item.Length -gt 2048 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $false}
   $value=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json
   $keys=@($value.PSObject.Properties.Name)
   if($keys.Count -ne 5 -or @($keys|Where-Object {$_ -notin @('version','mode','noticeVersion','confirmedOnDevice','updatedAt')}).Count){return $false}
   if($value.version -isnot [int] -and $value.version -isnot [long] -and $value.version -isnot [double]){return $false}
   if($value.noticeVersion -isnot [int] -and $value.noticeVersion -isnot [long] -and $value.noticeVersion -isnot [double]){return $false}
   if($value.updatedAt -isnot [string] -or $value.updatedAt -notmatch '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$'){return $false}
   [void][DateTimeOffset]::Parse($value.updatedAt,[Globalization.CultureInfo]::InvariantCulture)
   return ($value.version -eq 1 -and $value.noticeVersion -eq 1 -and $value.confirmedOnDevice -is [bool] -and $value.confirmedOnDevice -eq $true -and $value.mode -ceq 'full')
  }catch{return $false}
 }
 function Allowed {
  try {
   foreach($path in @($Plan.controlStateDir,$Plan.deviceStateDir)){$item=Get-Item -LiteralPath $path -Force;if(-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $false}}
   return (-not (Held)) -and (SilentModeAllowed)
  }catch{return $false}
 }
 function Save([string]$Phase,[string]$Reason,$ExitCode=$null) {
  $record=[ordered]@{schemaVersion=1;kind='external-password-activation';operationId=$Plan.operationId;sourceCommit=$Plan.sourceCommit;phase=$Phase;reason=$Reason;childProcessId=if($child){$child.Id}else{$null};exitCode=$ExitCode;installationVerified=$false;automaticRetry=$false;stateMarkersModified=$false;previousRoot=$Plan.previousRoot;candidateRoot=$Plan.candidateRoot;receiptDirectory=$Plan.receiptDirectory;at=[DateTime]::UtcNow.ToString('o')}
  $temp=$statusPath+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
  [IO.File]::WriteAllText($temp,($record|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  if(Test-Path -LiteralPath $statusPath){[IO.File]::Replace($temp,$statusPath,[NullString]::Value)}else{[IO.File]::Move($temp,$statusPath)}
 }
 try {
  $claim=[IO.File]::Open((Join-Path $directory 'operation-claimed'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$claimed=$true
  if(-not (Allowed)){Save 'blocked' 'CONTROL_STATE_HOLD_ACTIVE';return}
  BoundFile $PlanFile $PlanSha256;BoundFile $Plan.jobScript $Plan.jobSha256;BoundFile $Plan.bridgeScript $Plan.bridgeSha256;BoundFile $Plan.nodePath $Plan.nodeSha256;BoundFile $Plan.activatorPath $Plan.activatorSha256;BoundFile $Plan.powershellPath $Plan.powershellSha256
  . $Plan.jobScript
  $job=[PcWorkerJob]::CreateJobObject([IntPtr]::Zero,$null)
  if($job -eq [IntPtr]::Zero){throw 'OPERATION_JOB_FAILED'}
  $limits=New-Object PcWorkerJob+ExtendedLimits;$basic=New-Object PcWorkerJob+BasicLimits;$basic.Flags=0x2000;$limits.Basic=$basic
  if(-not [PcWorkerJob]::SetInformationJobObject($job,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))){throw 'OPERATION_JOB_FAILED'}
  if(-not (Allowed)){Save 'blocked' 'CONTROL_STATE_HOLD_ACTIVE';return}
  $env:PC_PASSWORD_OPERATION_PLAN=$PlanFile;$env:PC_PASSWORD_OPERATION_PLAN_SHA256=$PlanSha256
  $env:PC_DEVICE_STATE=$Plan.deviceStateDir
  $child=[PcWorkerJob]::Launch($job,$Plan.nodePath,$Plan.bridgeScript)
  Save 'running' 'ACTIVATION_CHILD_OWNED'
  $deadline=[DateTime]::UtcNow.AddSeconds([int]$Plan.timeoutSeconds)
  while($true) {
   if(-not (Allowed)){[void][PcWorkerJob]::CloseHandle($job);$job=[IntPtr]::Zero;[void]$child.WaitForExit(5000);Save 'blocked' 'CONTROL_STATE_CHANGED_OUTCOME_UNCERTAIN';return}
   if([DateTime]::UtcNow -ge $deadline){[void][PcWorkerJob]::CloseHandle($job);$job=[IntPtr]::Zero;[void]$child.WaitForExit(5000);Save 'uncertain' 'ACTIVATION_DEADLINE_EXCEEDED';return}
   if($child.WaitForExit(100)){break}
  }
  if(-not (Allowed)){Save 'blocked' 'CONTROL_STATE_CHANGED_OUTCOME_UNCERTAIN';return}
  $resultFile=Join-Path $directory 'child-result.json'
  if(-not (Test-Path -LiteralPath $resultFile)){Save 'uncertain' 'ACTIVATION_CHILD_RESULT_MISSING' $child.ExitCode;return}
  $result=Get-Content -LiteralPath $resultFile -Raw -Encoding UTF8|ConvertFrom-Json
  if($result.schemaVersion -ne 1 -or $result.planSha256 -cne $PlanSha256 -or $result.normalCompletion -ne $true -or $result.exitCode -ne $child.ExitCode){Save 'uncertain' 'ACTIVATION_CHILD_RESULT_INVALID' $child.ExitCode;return}
  if($child.ExitCode -eq 0){Save 'exited' 'ACTIVATOR_EXITED_REQUIRES_INDEPENDENT_VERIFICATION' $child.ExitCode}else{Save 'uncertain' 'ACTIVATOR_FAILED_NO_AUTOMATIC_RETRY' $child.ExitCode}
 }catch {
  if($job -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($job);$job=[IntPtr]::Zero}
  if($claimed){Save 'uncertain' 'EXTERNAL_ACTIVATION_OPERATION_FAILED'}else{throw 'OPERATION_ALREADY_CLAIMED'}
 }finally {
  if($job -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($job)}
  if($child){[void]$child.WaitForExit(5000);$child.Dispose()};if($claim){$claim.Dispose()}
 }
}
