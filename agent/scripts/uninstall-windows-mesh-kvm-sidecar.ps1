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
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if(-not $task){Clear-PcMeshKvmSuspended $StateDir;@{ok=$true;state='absent'}|ConvertTo-Json -Compress;return}
 $powershell="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
 if($task.Actions.Count -ne 1 -or $task.Actions[0].Execute -ine $powershell -or
  -not (Test-PcTaskOwnedByCurrentUser $task.Principal.UserId) -or $task.Principal.RunLevel -ne 'Limited'){throw 'MESH_KVM_FOREIGN_TASK'}
 $arguments=$task.Actions[0].Arguments
 $launcher=[regex]::Match($arguments,'-File "([^"]+\\native\\windows\\launch-mesh-kvm-sidecar\.ps1)"').Groups[1].Value
 $state=[regex]::Match($arguments,'-StateDir "([^"]+)"').Groups[1].Value
 $prefix=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\releases')).TrimEnd('\')+'\'
 $initial=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\agent')).TrimEnd('\')
 $root=if($launcher){[IO.Path]::GetFullPath((Split-Path (Split-Path (Split-Path $launcher -Parent) -Parent) -Parent))}else{''}
 if(-not $launcher -or -not $state -or ([IO.Path]::GetFullPath($state) -ine $StateDir) -or
  (-not $root.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase) -and $root.TrimEnd('\') -ine $initial)){throw 'MESH_KVM_FOREIGN_TASK'}
 $before=Export-ScheduledTask -TaskName $taskName
 $suspendedBefore=Get-PcMeshKvmSuspended $StateDir
 [IO.File]::WriteAllText((Join-Path $StateDir 'mesh-kvm-task-before-uninstall.xml'),$before)
 try{
  Disable-ScheduledTask -TaskName $taskName|Out-Null
  Stop-PcDeviceTaskAndWait -TaskName $taskName
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Clear-PcMeshKvmSuspended $StateDir
 }catch{
  $failure=$_.Exception.Message
  try{
   Register-ScheduledTask -TaskName $taskName -Xml $before -Force|Out-Null
   if($suspendedBefore){Set-PcMeshKvmSuspended $StateDir}else{Clear-PcMeshKvmSuspended $StateDir}
   if($task.Settings.Enabled -and -not $suspendedBefore -and -not (Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED'))){Start-ScheduledTask -TaskName $taskName}
  }catch{throw ('MESH_KVM_UNINSTALL_RECOVERY_REQUIRED: '+$failure+' Restoration also failed: '+$_.Exception.Message)}
  throw ('MESH_KVM_UNINSTALL_PREVIOUS_TASK_RESTORED: '+$failure)
 }
 @{ok=$true;state='removed';primaryTaskPreserved=$true}|ConvertTo-Json -Compress
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
