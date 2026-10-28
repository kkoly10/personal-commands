param([string]$StateDir)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '..\native\windows\device-lifecycle.ps1')
if(-not $StateDir){$StateDir=Get-PcDeviceStateDir}
$StateDir=[IO.Path]::GetFullPath($StateDir)
$taskName='Personal Commands Mesh KVM'
$mutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$owned=$false
try{
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(-not $owned){throw 'INSTALL_BUSY'}
 $primary=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop
 $powershell="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
 if($primary.Actions.Count -ne 1 -or $primary.Actions[0].Execute -ine $powershell -or
  -not (Test-PcTaskOwnedByCurrentUser $primary.Principal.UserId) -or $primary.Principal.RunLevel -ne 'Limited'){throw 'MESH_KVM_PRIMARY_TASK_UNRECOGNIZED'}
 $arguments=$primary.Actions[0].Arguments
 $worker=[regex]::Match($arguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"').Groups[1].Value
 $node=[regex]::Match($arguments,'-NodePath "([^"]+)"').Groups[1].Value
 $state=[regex]::Match($arguments,'-StateDir "([^"]+)"').Groups[1].Value
 if(-not $worker -or -not $node -or -not $state -or ([IO.Path]::GetFullPath($state) -ine $StateDir)){throw 'MESH_KVM_PRIMARY_TASK_UNRECOGNIZED'}
 $root=[IO.Path]::GetFullPath((Split-Path (Split-Path $worker -Parent) -Parent))
 $prefix=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\releases')).TrimEnd('\')+'\'
 $initial=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\agent')).TrimEnd('\')
 if(-not $root.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase) -and $root.TrimEnd('\') -ine $initial){throw 'MESH_KVM_RELEASE_OUTSIDE_MANAGED_ROOT'}
 $sidecar=Join-Path $root 'scripts\start-mesh-kvm-sidecar.mjs'
 $launcher=Join-Path $root 'native\windows\launch-mesh-kvm-sidecar.ps1'
 & $node (Join-Path $root 'scripts\verify-mesh-kvm-release.mjs') $root
 if($LASTEXITCODE -ne 0){throw 'MESH_KVM_RELEASE_UNVERIFIED'}
 $previous=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if($previous){
  if($previous.Actions.Count -ne 1 -or $previous.Actions[0].Execute -ine $powershell -or
   -not (Test-PcTaskOwnedByCurrentUser $previous.Principal.UserId) -or $previous.Principal.RunLevel -ne 'Limited'){throw 'MESH_KVM_FOREIGN_TASK'}
  $oldArg=$previous.Actions[0].Arguments
  $oldLauncher=[regex]::Match($oldArg,'-File "([^"]+\\native\\windows\\launch-mesh-kvm-sidecar\.ps1)"').Groups[1].Value
  $oldState=[regex]::Match($oldArg,'-StateDir "([^"]+)"').Groups[1].Value
  $oldRoot=if($oldLauncher){[IO.Path]::GetFullPath((Split-Path (Split-Path (Split-Path $oldLauncher -Parent) -Parent) -Parent))}else{''}
  if(-not $oldLauncher -or -not $oldState -or ([IO.Path]::GetFullPath($oldState) -ine $StateDir) -or
   (-not $oldRoot.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase) -and $oldRoot.TrimEnd('\') -ine $initial)){throw 'MESH_KVM_FOREIGN_TASK'}
 }
 $previousXml=if($previous){Export-ScheduledTask -TaskName $taskName}else{$null}
 if($previousXml){[IO.File]::WriteAllText((Join-Path $StateDir 'mesh-kvm-task-before-install.xml'),$previousXml)}
 $xml=New-PcMeshKvmTaskXml -InstallRoot $root -NodePath $node -StateDir $StateDir
 $paused=(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')) -or -not $primary.Settings.Enabled
 $suspendedBefore=Get-PcMeshKvmSuspended $StateDir
 $start=$previous -eq $null -or $previous.Settings.Enabled -or $suspendedBefore
 if($paused -or -not $start){$document=[xml]$xml;$document.Task.Settings.Enabled='false';$xml=$document.OuterXml}
 $started=[DateTime]::UtcNow
 $status=@{code='NOT_STARTED'}
 try{
  if($paused -and $start){Set-PcMeshKvmSuspended $StateDir}
  elseif($start -and $suspendedBefore){Clear-PcMeshKvmSuspended $StateDir}
  if($previous){Disable-ScheduledTask -TaskName $taskName|Out-Null;Stop-PcDeviceTaskAndWait -TaskName $taskName}
  Register-ScheduledTask -TaskName $taskName -Xml $xml -Force|Out-Null
  if($start -and -not $paused){Start-ScheduledTask -TaskName $taskName}
  if($start -and -not $paused){
   $ready=$false;$deadline=[DateTime]::UtcNow.AddSeconds(30)
   do{
    Start-Sleep -Milliseconds 250
    try{
     $status=Get-Content -LiteralPath (Join-Path $StateDir 'mesh-kvm-sidecar-status.json') -Raw|ConvertFrom-Json
     if($status.code -eq 'LISTENING' -and $status.processId -gt 0 -and
      ([DateTime]$status.at).ToUniversalTime() -gt $started -and $status.installRoot -ieq $root){
      $process=Get-CimInstance Win32_Process -Filter "ProcessId=$($status.processId)"
      $ready=$process.CommandLine -and $process.CommandLine.IndexOf($sidecar,[StringComparison]::OrdinalIgnoreCase) -ge 0 -and
       (Test-PcMeshKvmListenerOwnedByProcess $status.processId)
     }
    }catch{}
   }while(-not $ready -and [DateTime]::UtcNow -lt $deadline)
   if(-not $ready){throw 'MESH_KVM_START_NOT_VERIFIED'}
  }
 }catch{
  $failure=$_.Exception.Message
  try{if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){Stop-PcDeviceTaskAndWait -TaskName $taskName}}
  catch{throw ('MESH_KVM_ROLLBACK_NEEDS_ATTENTION: '+$failure)}
  if($suspendedBefore){Set-PcMeshKvmSuspended $StateDir}elseif(-not $paused){Clear-PcMeshKvmSuspended $StateDir}
  if($previousXml){
   $restoreXml=$previousXml
   if($paused -and $previous.Settings.Enabled){$restoreDocument=[xml]$restoreXml;$restoreDocument.Task.Settings.Enabled='false';$restoreXml=$restoreDocument.OuterXml}
   Register-ScheduledTask -TaskName $taskName -Xml $restoreXml -Force|Out-Null
   if($previous.Settings.Enabled -and -not $paused){Start-ScheduledTask -TaskName $taskName}
  }
  else{Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue}
  throw ('MESH_KVM_PREVIOUS_TASK_RESTORED: '+$failure)
 }
 $finalState=if($paused){'paused'}elseif(-not $start){'disabled'}else{$status.code}
 @{ok=$true;task=$taskName;installRoot=$root;state=$finalState}|ConvertTo-Json -Compress
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
