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
 $task=Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
 if($task){
  $expected='-File "'+(Join-Path $InstallRoot 'native\windows\launch-device.ps1')+'"'
  if($task.Actions.Count -ne 1 -or -not $task.Actions[0].Arguments.Contains($expected)){
   Write-Output 'A different installed version owns the task. It has been preserved.'
   return
  }
  Disable-ScheduledTask -TaskName $TaskName | Out-Null
  . (Join-Path $PSScriptRoot '..\native\windows\device-lifecycle.ps1')
  Stop-PcDeviceTaskAndWait -TaskName $TaskName
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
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
 Write-Output 'Version task removed. Connection, privacy, Stop state and other versions were preserved.'
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
