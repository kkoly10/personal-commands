param([Parameter(Mandatory=$true)][string]$InstallRoot,[Parameter(Mandatory=$true)][string]$ExpectedSourceCommit,[string]$TaskName='Personal Commands Device',[string]$ShortcutPath)
$ErrorActionPreference='Stop'
$InstallRoot=[IO.Path]::GetFullPath($InstallRoot)
$meta=Get-Content -LiteralPath (Join-Path $InstallRoot 'COMPANION.json') -Raw | ConvertFrom-Json
if($ExpectedSourceCommit -notmatch '^[a-f0-9]{40}$' -or $meta.sourceCommit -ne $ExpectedSourceCommit -or $meta.windowsService -ne $true){throw 'The selected directory is not this installer version. No task was changed.'}
$mutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$owned=$false
try{
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(-not $owned){throw 'Another setup or connection action is running.'}
 . (Join-Path $PSScriptRoot '..\native\windows\device-lifecycle.ps1')
 $powershell="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
 $stateDir=[IO.Path]::GetFullPath((Get-PcDeviceStateDir))
 $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
 $meshName='Personal Commands Mesh KVM'
 $meshTask=Get-ScheduledTask -TaskName $meshName -ErrorAction SilentlyContinue
 $primaryXml=$null;$meshXml=$null;$foreignMesh=$false
 $meshSuspendedBefore=Get-PcMeshKvmSuspended $stateDir
 if($task){
  $expected='-File "'+(Join-Path $InstallRoot 'native\windows\launch-device.ps1')+'"'
  if($task.Actions.Count -ne 1 -or $task.Actions[0].Execute -ine $powershell -or
   -not (Test-PcTaskOwnedByCurrentUser $task.Principal.UserId) -or $task.Principal.RunLevel -ne 'Limited' -or
   -not $task.Actions[0].Arguments.Contains($expected)){
   Write-Output 'A different installed version owns the task. It has been preserved.'
   return
  }
  $primaryXml=Export-ScheduledTask -TaskName $TaskName
 }
 if($meshTask){
  $meshInfo=Get-PcMeshKvmTaskActionInfo $meshTask
  if(-not $meshInfo -or
   -not (Test-PcTaskOwnedByCurrentUser $meshTask.Principal.UserId) -or $meshTask.Principal.RunLevel -ne 'Limited' -or
   $meshInfo.root -ine $InstallRoot -or $meshInfo.state -ine $stateDir){
   if($task){throw 'MESH_KVM_FOREIGN_TASK: This version cannot remove the separate Mesh screen task. Both tasks were preserved.'}
   $foreignMesh=$true
  }else{
   $meshXml=Export-ScheduledTask -TaskName $meshName
  }
 }
 $primaryEnabled=$task -and $task.Settings.Enabled
 $meshEnabled=$meshTask -and $meshTask.Settings.Enabled
 try{
  if($meshTask -and -not $foreignMesh){Disable-ScheduledTask -TaskName $meshName|Out-Null;Stop-PcDeviceTaskAndWait -TaskName $meshName;Unregister-ScheduledTask -TaskName $meshName -Confirm:$false}
  if($task){Disable-ScheduledTask -TaskName $TaskName|Out-Null;Stop-PcDeviceTaskAndWait -TaskName $TaskName;Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false}
  if($meshTask -and -not $foreignMesh){Clear-PcMeshKvmSuspended $stateDir}
 }catch{
  $failure=$_.Exception.Message
  try{
   if($meshSuspendedBefore -and $meshTask -and -not $foreignMesh){Set-PcMeshKvmSuspended $stateDir}
   if($primaryXml){Register-ScheduledTask -TaskName $TaskName -Xml $primaryXml -Force|Out-Null;if($primaryEnabled){Start-ScheduledTask -TaskName $TaskName}}
   if($meshXml){Register-ScheduledTask -TaskName $meshName -Xml $meshXml -Force|Out-Null;if($meshEnabled -and -not $meshSuspendedBefore -and -not (Test-Path -LiteralPath (Join-Path $stateDir 'CONNECTION_PAUSED'))){Start-ScheduledTask -TaskName $meshName}}
  }catch{throw ('UNINSTALL_RECOVERY_REQUIRED: '+$failure+' Restoration also failed: '+$_.Exception.Message)}
  throw ('UNINSTALL_PREVIOUS_TASKS_RESTORED: '+$failure)
 }
 $shortcutPaths=@($ShortcutPath)
 if(-not $ShortcutPath){$desktop=[Environment]::GetFolderPath('Desktop');$shortcutPaths=@((Join-Path $desktop 'Personal Commands.lnk'))+@(Get-ChildItem -LiteralPath $desktop -Filter 'Personal Commands Control*.lnk' -File|ForEach-Object {$_.FullName})}
 foreach($ShortcutPath in $shortcutPaths){
 if(Test-Path -LiteralPath $ShortcutPath){
  $item=Get-Item -LiteralPath $ShortcutPath -Force
  if(-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){
   $shortcut=(New-Object -ComObject WScript.Shell).CreateShortcut($item.FullName)
   $expectedControl='-File "'+(Join-Path $InstallRoot 'scripts\device-control.ps1')+'"'
   $expectedShell="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
   if($shortcut.TargetPath -ieq $expectedShell -and $shortcut.Arguments.IndexOf($expectedControl,[StringComparison]::OrdinalIgnoreCase) -ge 0){Remove-Item -LiteralPath $item.FullName}
  }
 }
 }
 $primaryOutcome=if($task){'removed'}else{'absent'}
 $meshOutcome=if($foreignMesh){'foreign preserved'}elseif($meshTask){'removed'}else{'absent'}
 Write-Output "Version task $primaryOutcome; Mesh screen task $meshOutcome. Connection, privacy, Stop state and other versions were preserved."
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
