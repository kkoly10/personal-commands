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
 if(-not $task){@{ok=$true;state='absent'}|ConvertTo-Json -Compress;return}
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $powershell="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
 if($task.Actions.Count -ne 1 -or $task.Actions[0].Execute -ine $powershell -or
  $task.Principal.UserId -ine $sid -or $task.Principal.RunLevel -ne 'Limited'){throw 'MESH_KVM_FOREIGN_TASK'}
 $arguments=$task.Actions[0].Arguments
 $launcher=[regex]::Match($arguments,'-File "([^"]+\\native\\windows\\launch-mesh-kvm-sidecar\.ps1)"').Groups[1].Value
 $state=[regex]::Match($arguments,'-StateDir "([^"]+)"').Groups[1].Value
 $prefix=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\releases')).TrimEnd('\')+'\'
 $initial=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\agent')).TrimEnd('\')
 $root=if($launcher){[IO.Path]::GetFullPath((Split-Path (Split-Path (Split-Path $launcher -Parent) -Parent) -Parent))}else{''}
 if(-not $launcher -or -not $state -or ([IO.Path]::GetFullPath($state) -ine $StateDir) -or
  (-not $root.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase) -and $root.TrimEnd('\') -ine $initial)){throw 'MESH_KVM_FOREIGN_TASK'}
 $before=Export-ScheduledTask -TaskName $taskName
 [IO.File]::WriteAllText((Join-Path $StateDir 'mesh-kvm-task-before-uninstall.xml'),$before)
 Disable-ScheduledTask -TaskName $taskName|Out-Null
 Stop-PcDeviceTaskAndWait -TaskName $taskName
 Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
 @{ok=$true;state='removed';primaryTaskPreserved=$true}|ConvertTo-Json -Compress
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
