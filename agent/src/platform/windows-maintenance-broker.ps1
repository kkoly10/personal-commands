param([Parameter(Mandatory=$true)][string]$InstallRoot)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
if(-not (Get-ProcessElevation $PID)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
if(-not (Test-AdministratorOwnedPath $InstallRoot)){throw 'MAINTENANCE_INSTALLATION_UNPROTECTED'}
$manifest=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $InstallRoot 'broker-manifest.json')))
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if($manifest.version -ne 1 -or $manifest.ownerSid -cne $owner){throw 'MAINTENANCE_OWNER_MISMATCH'}
$state=[IO.Path]::GetFullPath($manifest.stateDirectory)
$queue=Join-Path $state 'maintenance'
$helper=Join-Path $PSScriptRoot 'windows-maintenance.ps1'
if((Get-FileHash -LiteralPath $helper -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.'windows-maintenance.ps1'){throw 'MAINTENANCE_HELPER_CHANGED'}
$mutex=New-Object Threading.Mutex($false,('Global\PCMaintenanceBroker-'+$owner))
$held=$false;$child=$null;$utf8=New-Object Text.UTF8Encoding($false)
function Publish-Heartbeat {
  $self=[Diagnostics.Process]::GetCurrentProcess()
  $status=[ordered]@{version=1;ownerSid=$owner;pid=$PID;startTicks=$self.StartTime.ToUniversalTime().Ticks.ToString();observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
  $temporary=Join-Path $InstallRoot ('status-'+[Guid]::NewGuid().ToString('N')+'.tmp')
  [IO.File]::WriteAllText($temporary,($status|ConvertTo-Json -Compress),$utf8)
  $acl=Get-Acl -LiteralPath $temporary;$acl.SetOwner([Security.Principal.SecurityIdentifier]'S-1-5-32-544');Set-Acl -LiteralPath $temporary -AclObject $acl
  Move-Item -LiteralPath $temporary -Destination (Join-Path $InstallRoot 'status.json') -Force
}
try {
  try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
  if(-not $held){exit 0}
  while($true) {
    Publish-Heartbeat
    if($null -ne $child){$child.Refresh();if(-not $child.HasExited){Start-Sleep -Milliseconds 500;continue};$child.Dispose();$child=$null}
    if(Test-Path -LiteralPath $queue){
      $queueItem=Get-Item -LiteralPath $queue -Force
      if(($queueItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'MAINTENANCE_QUEUE_INVALID'}
      foreach($directory in @(Get-ChildItem -LiteralPath $queue -Directory -Force | Select-Object -First 1000)) {
        if($directory.Name -notmatch '^[a-f0-9]{64}$' -or ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){continue}
        $root=$directory.FullName
        if(-not (Test-Path -LiteralPath (Join-Path $root 'dispatch.json')) -or (Test-Path -LiteralPath (Join-Path $root 'broker.claim')) -or (Test-Path -LiteralPath (Join-Path $root 'execution.claim'))){continue}
        $requestFile=Join-Path $root 'request.json';$leaseFile=Join-Path $root 'lease.json'
        try {
          foreach($file in @($requestFile,$leaseFile)){$item=Get-Item -LiteralPath $file -Force;if($item.Length -gt 32768 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'INVALID_REQUEST'}}
          $request=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($requestFile))
          $lease=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($leaseFile))
          if($request.id -cne $directory.Name -or $request.helperSha256 -cne $manifest.hashes.'windows-maintenance.ps1' -or $lease.id -cne $request.id -or [long]$lease.expiresAt -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()){continue}
          $claim=[IO.File]::Open((Join-Path $root 'broker.claim'),[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$claim.Dispose()
          $hash=(Get-FileHash -LiteralPath $requestFile -Algorithm SHA256).Hash.ToLowerInvariant()
          $system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
          if($helper -match '["\r\n]' -or $root -match '["\r\n]'){throw 'INVALID_PATH'}
          $arguments='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$helper+'" -Mode Execute -TaskRoot "'+$root+'" -RequestSha256 '+$hash
          $child=Start-Process -FilePath (Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe') -ArgumentList $arguments -PassThru -WindowStyle Hidden
          $null=$child.Handle
          break
        } catch { continue }
      }
    }
    Start-Sleep -Milliseconds 500
  }
} finally {
  if($null -ne $child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}
  if($held){$mutex.ReleaseMutex()};$mutex.Dispose()
}
