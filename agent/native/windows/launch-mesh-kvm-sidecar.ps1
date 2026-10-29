param([Parameter(Mandatory=$true)][string]$NodePath,[Parameter(Mandatory=$true)][string]$WorkerPath,[string]$StateDir)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'device-lifecycle.ps1')
if(-not $StateDir){$StateDir=Get-PcDeviceStateDir}
$StateDir=[IO.Path]::GetFullPath($StateDir)
$env:PC_DEVICE_STATE=$StateDir
$env:PATH=(Split-Path $NodePath -Parent)+';'+$env:PATH
$identity=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$hasher=[Security.Cryptography.SHA256]::Create()
try{$stateHash=([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($StateDir.ToLowerInvariant())))).Replace('-','')}finally{$hasher.Dispose()}
$mutex=New-Object Threading.Mutex($false,('Global\PersonalCommands.MeshKvm.'+$identity+'.'+$stateHash))
$owned=$false
try{
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(-not $owned){exit 0}
 . (Join-Path $PSScriptRoot 'process-job.ps1')
 $delay=1
 while($true){
  if(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')){exit 0}
  if(Test-Path -LiteralPath (Join-Path $StateDir 'MESH_KVM_SUSPENDED')){exit 0}
  if((Read-PcConnectionStatus $StateDir).status -in @('revoked_or_invalid','replaced')){exit 0}
  $job=[IntPtr]::Zero;$child=$null
  try{
   $job=[PcWorkerJob]::CreateJobObject([IntPtr]::Zero,$null)
   if($job -eq [IntPtr]::Zero){throw 'MESH_KVM_JOB_UNAVAILABLE'}
   $limits=New-Object PcWorkerJob+ExtendedLimits
   $basic=New-Object PcWorkerJob+BasicLimits
   $basic.Flags=0x2000;$limits.Basic=$basic
   if(-not [PcWorkerJob]::SetInformationJobObject($job,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))){throw 'MESH_KVM_JOB_CONFIG_FAILED'}
   $child=[PcWorkerJob]::Launch($job,$NodePath,$WorkerPath)
   $child.WaitForExit()
   $exitCode=$child.ExitCode
   if($exitCode -eq 0){exit 0}
  }catch{
   # The task scheduler repeats this launcher, and the current cloud worker
   # remains independent. Do not mutate its task or connection state here.
  }finally{
   if($job -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($job)}
   if($null -ne $child){$child.Dispose()}
  }
  Start-Sleep -Seconds $delay
  $delay=[Math]::Min(30,$delay*2)
 }
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
