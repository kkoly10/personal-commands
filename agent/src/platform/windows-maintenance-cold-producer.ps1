# Produces owner-writable, hash-bound inputs for the already enrolled Windows
# administrator executor. This file does not register a task, stop the broker,
# or write below Program Files. The High arm and continuation reverify every
# frozen input independently before any protected change.
function Get-NativeUpgradeLocalId([string]$Principal,[string]$OperationId) {
 if($Principal -cnotmatch '^[a-f0-9]{64}$' -or $OperationId -cnotmatch '^[A-Za-z0-9][A-Za-z0-9:._-]{7,127}$'){throw 'NATIVE_UPGRADE_IDENTITY_INVALID'}
 $text='hub-'+$Principal+[char]0+$OperationId
 return Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($text))
}
function Get-NativeUpgradePackageNames {
 return @(
  'payload/src/platform/windows-maintenance.ps1',
  'payload/src/platform/windows-maintenance-broker.ps1',
  'payload/src/platform/windows-maintenance-readiness.ps1',
  'payload/src/platform/windows-portable-os.ps1',
  'payload/src/platform/windows-signed-driver.ps1',
  'payload/src/platform/windows-driver-update.ps1',
  'payload/src/platform/windows-upgrade-evidence.ps1',
  'payload/src/platform/windows-admin-operations.ps1',
  'payload/src/platform/windows-admin-ticket.ps1',
  'payload/src/platform/windows-admin-exec.ps1',
  'payload/bin/windows/ProcessHost.exe',
  'payload/src/platform/windows-maintenance-cold-writer.ps1',
  'payload/src/platform/windows-maintenance-cold-kernel.ps1',
  'payload/src/platform/windows-maintenance-lifetime.ps1',
  'payload/src/platform/windows-maintenance-cold-task.ps1',
  'payload/scripts/arm-native-upgrade.ps1',
  'payload/scripts/continue-native-upgrade.ps1',
  'payload/scripts/update-windows-maintenance.ps1',
  'payload/scripts/read-windows-protected-upgrade.ps1'
 )
}
function Read-NativeUpgradeStableFile([string]$Path,[int]$Maximum) {
 Assert-MaintenanceCanonicalPath $Path
 $before=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($before.PSIsContainer -or $before.Length -gt $Maximum -or ($before.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'NATIVE_UPGRADE_SOURCE_INVALID'}
 $bytes=Read-MaintenanceBytes $Path $Maximum
 $after=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($before.Length -ne $after.Length -or $before.CreationTimeUtc.Ticks -ne $after.CreationTimeUtc.Ticks -or $before.LastWriteTimeUtc.Ticks -ne $after.LastWriteTimeUtc.Ticks -or (Get-MaintenanceBytesHash $bytes) -cne (Get-MaintenanceBytesHash (Read-MaintenanceBytes $Path $Maximum))){throw 'NATIVE_UPGRADE_SOURCE_CHANGED'}
 return ,$bytes
}
function Get-NativeUpgradePackageSources([string]$CandidateRoot) {
 $root=[IO.Path]::GetFullPath($CandidateRoot)
 Assert-MaintenanceCanonicalPath $root
 $bytesByName=@{};$rows=New-Object Collections.ArrayList
 $names=[string[]](Get-NativeUpgradePackageNames)
 if($names.Count -ne 19 -or (@($names|Select-Object -Unique).Count) -ne 19){throw 'NATIVE_UPGRADE_PACKAGE_LAYOUT_INVALID'}
 [Array]::Sort($names,[StringComparer]::Ordinal)
 foreach($name in $names){
  if(-not (Test-MaintenanceColdRelative $name) -or -not $name.StartsWith('payload/',[StringComparison]::Ordinal)){throw 'NATIVE_UPGRADE_PACKAGE_LAYOUT_INVALID'}
  $relative=$name.Substring('payload/'.Length).Replace('/',[IO.Path]::DirectorySeparatorChar)
  $path=[IO.Path]::GetFullPath((Join-Path $root $relative))
  if(-not $path.StartsWith(($root.TrimEnd('\')+'\'),[StringComparison]::OrdinalIgnoreCase)){throw 'NATIVE_UPGRADE_PACKAGE_LAYOUT_INVALID'}
  $maximum=if($name -ceq 'payload/bin/windows/ProcessHost.exe'){8388608}else{524288}
  $bytes=Read-NativeUpgradeStableFile $path $maximum
  $bytesByName[$name]=$bytes
  [void]$rows.Add([ordered]@{path=$name;sha256=(Get-MaintenanceBytesHash $bytes);bytes=[long]$bytes.Length})
 }
 return @{rows=@($rows.ToArray());bytes=$bytesByName}
}
function Write-NativeUpgradeZip([string]$Destination,$Sources) {
 Add-Type -AssemblyName System.IO.Compression
 $stream=New-Object IO.FileStream($Destination,[IO.FileMode]::CreateNew,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
 try {
  $archive=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
  try {
   foreach($row in $Sources.rows){
    $entry=$archive.CreateEntry([string]$row.path,[IO.Compression.CompressionLevel]::Optimal)
    $entry.LastWriteTime=[DateTimeOffset]::new(1980,1,1,0,0,0,[TimeSpan]::Zero)
    $output=$entry.Open()
    try{$bytes=[byte[]]$Sources.bytes[[string]$row.path];$output.Write($bytes,0,$bytes.Length)}finally{$output.Dispose()}
   }
  }finally{$archive.Dispose()}
 }finally{$stream.Dispose()}
 $read=New-Object IO.FileStream($Destination,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try {
  $archive=New-Object IO.Compression.ZipArchive($read,[IO.Compression.ZipArchiveMode]::Read,$true)
  try {
   if($archive.Entries.Count -ne $Sources.rows.Count){throw 'NATIVE_UPGRADE_ZIP_INVALID'}
   for($i=0;$i -lt $Sources.rows.Count;$i++){
    $row=$Sources.rows[$i];$entry=$archive.Entries[$i]
    if($entry.FullName -cne $row.path -or $entry.Length -ne $row.bytes){throw 'NATIVE_UPGRADE_ZIP_INVALID'}
    $input=$entry.Open();$memory=New-Object IO.MemoryStream
    try{$input.CopyTo($memory);if((Get-MaintenanceBytesHash $memory.ToArray()) -cne $row.sha256){throw 'NATIVE_UPGRADE_ZIP_INVALID'}}finally{$memory.Dispose();$input.Dispose()}
   }
  }finally{$archive.Dispose()}
 }finally{$read.Dispose()}
 return (Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Write-NativeUpgradeNewBytes([string]$Path,[byte[]]$Bytes) {
 $stream=New-Object IO.FileStream($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$stream.Write($Bytes,0,$Bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
 if((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -cne (Get-MaintenanceBytesHash $Bytes)){throw 'NATIVE_UPGRADE_STAGE_CHANGED'}
}
function Get-NativeUpgradeHistory([string]$State,[string]$Storage,[string]$OwnerSid,[string]$DeviceId,[string]$InitiatorId) {
 $inventory=Get-MaintenanceColdHistoryInventory $State $Storage $OwnerSid
 if(@($inventory.queueIds|Where-Object {$_ -ceq $InitiatorId}).Count -ne 0 -or @($inventory.protectedIds|Where-Object {$_ -ceq $InitiatorId}).Count -ne 0){throw 'NATIVE_UPGRADE_INITIATOR_EXISTS'}
 $members=New-Object Collections.ArrayList
 foreach($item in @($inventory.members)){
  Assert-MaintenanceColdFileRows $item.queueFiles
  Assert-MaintenanceColdFileRows $item.protectedFiles
  $id=[string]$item.id
  if(@($item.queueFiles|Where-Object {$_.path -ceq 'request.json'}).Count -ne 1 -or @($item.queueFiles|Where-Object {$_.path -cin @('dispatch.json','lease.json')}).Count -ne 2){throw 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'}
  $local=Read-MaintenanceJson (Join-Path $State ('maintenance\'+$id+'\request.json')) 131072
  Assert-MaintenanceColdLocalRequest $local $id $DeviceId
  $protectedRequest=@($item.protectedFiles|Where-Object {$_.path -ceq 'request.json'})
  $protectedResult=@($item.protectedFiles|Where-Object {$_.path -ceq 'result.json'})
  $binding=[pscustomobject]@{id=$id;requestSha256=@($item.queueFiles|Where-Object {$_.path -ceq 'request.json'})[0].sha256}
  $lifetime=Read-CompletedMaintenanceLifetime $State $Storage $OwnerSid $binding -OriginalOutcomeOnly
  if($protectedRequest.Count -eq 0 -and $protectedResult.Count -eq 0){
   $orphan=@($item.protectedFiles|Where-Object {$_.path -ceq 'orphan-claim.json'})
   if(@($inventory.protectedIds|Where-Object {$_ -ceq $id}).Count -gt 1 -or
    ($item.protectedFiles.Count -ne 0 -and ($item.protectedFiles.Count -ne 1 -or $orphan.Count -ne 1)) -or
    $lifetime.state -cne 'absent' -or $lifetime.executionEnded -ne $false){throw 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'}
   if($orphan.Count -eq 1){
    # The old broker may have created this protected uncertainty receipt after
    # an earlier cold attempt. Bind its exact bytes into the new frozen plan.
    # Neither the receipt nor an expired lease proves the attempted effect.
    Assert-MaintenanceColdMemberIdentity $State $Storage ([pscustomobject]@{id=$id;mode='fenced_unclaimed';queueFiles=$item.queueFiles;protectedFiles=$item.protectedFiles}) $DeviceId
   }
   $lease=Read-MaintenanceJson (Join-Path $State ('maintenance\'+$id+'\lease.json')) 8192
   $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
   if($lease.id -cne $id -or ($lease.expiresAt -isnot [int] -and $lease.expiresAt -isnot [long]) -or
    ($local.deadline -isnot [int] -and $local.deadline -isnot [long]) -or
    [long]$lease.expiresAt -ge $now -or [long]$local.deadline -ge $now){throw 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'}
   [void]$members.Add([ordered]@{id=$id;mode='fenced_unclaimed';originalState='absent';queueFiles=@($item.queueFiles);protectedFiles=@($item.protectedFiles)})
  }elseif($protectedRequest.Count -eq 1 -and $protectedResult.Count -eq 1){
   if($lifetime.state -cin @('failed','cancelled','unknown') -and $lifetime.completed -ne $true){
    [void]$members.Add([ordered]@{id=$id;mode='claimed_terminal';originalState=$lifetime.state;queueFiles=@($item.queueFiles);protectedFiles=@($item.protectedFiles)})
   }elseif($lifetime.state -cne 'completed' -or $lifetime.completed -ne $true -or $lifetime.executionEnded -ne $true){throw 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'}
  }else{throw 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'}
 }
 if($members.Count -gt 256){throw 'NATIVE_UPGRADE_HISTORY_UNSUPPORTED'}
 return @{inventory=$inventory;members=@($members.ToArray())}
}
