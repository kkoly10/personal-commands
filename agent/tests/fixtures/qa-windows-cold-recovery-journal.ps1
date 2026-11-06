param([Parameter(Mandatory=$true)][string]$Source,[Parameter(Mandatory=$true)][string]$Scratch)
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$tree=[Management.Automation.Language.Parser]::ParseFile($Source,[ref]$tokens,[ref]$errors)
if($errors.Count -ne 0){throw 'SOURCE_PARSE_FAILED'}
foreach($name in @('Fail','Sha','HasProtectedHashCandidate','Get-PendingUpdaterJournal')){
 $node=@($tree.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true))
 if($node.Count -ne 1){throw ('MISSING_FUNCTION_'+$name)}
 . ([scriptblock]::Create($node[0].Extent.Text))
}
function Assert-MaintenanceCanonicalPath([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force
 if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'TEST_REPARSE'}
}
function Test-AdministratorOwnedPath([string]$Path){return Test-Path -LiteralPath $Path}
function Read-MaintenanceColdProtected([string]$Path,[int]$Maximum=1048576){
 $item=Get-Item -LiteralPath $Path -Force
 if($item.Length -gt $Maximum){throw 'TEST_FILE_TOO_LARGE'}
 return @{value=(ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($Path)));sha256=(Sha $Path)}
}
function Read-MaintenanceJson([string]$Path,[int]$Maximum=32768){
 return (Read-MaintenanceColdProtected $Path $Maximum).value
}
function Test-MaintenanceColdExact($Value,[string[]]$Keys){
 $actual=@($Value.PSObject.Properties.Name)
 return $actual.Count -eq $Keys.Count -and @($actual|Where-Object {$_ -cnotin $Keys}).Count -eq 0
}
function Get-MaintenanceColdValueHash($Value){
 $bytes=[Text.Encoding]::UTF8.GetBytes(($Value|ConvertTo-Json -Depth 20 -Compress))
 $sha=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
}
function Put([string]$Path,[string]$Text){
 $parent=Split-Path $Path -Parent
 if(-not (Test-Path -LiteralPath $parent)){[void](New-Item -ItemType Directory -Path $parent -Force)}
 [IO.File]::WriteAllText($Path,$Text,[Text.Encoding]::UTF8)
}
function Expect([scriptblock]$Action,[string]$Code){
 $actual=$null
 try{& $Action}catch{$actual=$_.Exception.Message}
 if($actual -cne $Code){throw ('EXPECTED_'+$Code+'_GOT_'+$actual)}
}

if(Test-Path -LiteralPath $Scratch){throw 'SCRATCH_EXISTS'}
try{
 [void](New-Item -ItemType Directory -Path $Scratch)
 $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $names=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1',
  'windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1',
  'windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')
 $tx=Join-Path $Scratch 'updates\tx1';$backup=Join-Path $tx 'backup';$staged=Join-Path $tx 'staged'
 [void](New-Item -ItemType Directory -Path $backup -Force)
 [void](New-Item -ItemType Directory -Path $staged -Force)
 $oldHashes=[ordered]@{};$targetHashes=[ordered]@{}
 for($i=0;$i -lt $names.Count;$i++){
  $name=$names[$i]
  $oldPath=Join-Path $Scratch ('old-'+$name);$targetPath=Join-Path $Scratch ('target-'+$name)
  Put $oldPath ('old-'+$name);Put $targetPath ('target-'+$name)
  $oldHashes[$name]=Sha $oldPath;$targetHashes[$name]=Sha $targetPath
  if($i -lt 4){
   Put (Join-Path $backup $name) ('old-'+$name)
   Put (Join-Path $Scratch ('src\platform\'+$name)) ('target-'+$name)
  }else{
   Put (Join-Path $Scratch ('src\platform\'+$name)) ('old-'+$name)
   Put (Join-Path $staged $name) ('target-'+$name)
  }
 }
 Put (Join-Path $backup 'ProcessHost.exe') 'old-host'
 Put (Join-Path $Scratch 'bin\windows\ProcessHost.exe') 'target-host'
 $oldHost=Sha (Join-Path $backup 'ProcessHost.exe')
 $targetHost=Sha (Join-Path $Scratch 'bin\windows\ProcessHost.exe')
 $oldManifestPath=Join-Path $backup 'broker-manifest.json'
 Put $oldManifestPath '{"old":true}'
 $oldManifestHash=Sha $oldManifestPath
 $device='168acccf-016e-492c-8543-26b8b33c7049'
 $newManifest=[ordered]@{version=2;ownerSid=$owner;adminDeviceId=$device;
  previousManifestSha256=$oldManifestHash;processHostSha256=$targetHost;hashes=$targetHashes}
 $newManifestPath=Join-Path $staged 'broker-manifest.json'
 Put $newManifestPath ($newManifest|ConvertTo-Json -Depth 10 -Compress)
 $newManifestHash=Sha $newManifestPath
 $journal=[ordered]@{version=1;state='pending';ownerSid=$owner;
  taskName=('PersonalCommands-Maintenance-'+$owner);installRoot=$Scratch;oldNames=$names;
  oldManifestSha256=$oldManifestHash;newManifestSha256=$newManifestHash;createdAt='2026-11-06T00:00:00Z'}
 $journalPath=Join-Path $tx 'journal.json'
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 $plan=[pscustomobject]@{oldManifestSha256=$oldManifestHash;deviceId=$device;
  coldLifetime=[pscustomobject]@{oldNative=[pscustomobject]@{processHostSha256=$oldHost;payloadHashes=[pscustomobject]$oldHashes};
   targetNative=[pscustomobject]@{processHostSha256=$targetHost;payloadHashes=[pscustomobject]$targetHashes}}}
 $installedManifestPath=Join-Path $Scratch 'broker-manifest.json'
 $found=Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath
 if($found.directory -ine $tx){throw 'MIXED_JOURNAL_NOT_FOUND'}
 Put (Join-Path $staged $names[9]) 'corrupted-target'
 Expect {Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath} 'MAINTENANCE_COLD_RECOVERY_SOURCE_MISSING'
 Put (Join-Path $staged $names[9]) ('target-'+$names[9])
 $journal.oldManifestSha256='f'*64
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 Expect {Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath} 'MAINTENANCE_COLD_RECOVERY_FOREIGN'
 $journal.oldManifestSha256=$oldManifestHash
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 $tx2=Join-Path $Scratch 'updates\tx2'
 Put (Join-Path $tx2 'journal.json') ($journal|ConvertTo-Json -Depth 10 -Compress)
 Expect {Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath} 'MAINTENANCE_COLD_RECOVERY_AMBIGUOUS'
 Remove-Item -LiteralPath $tx2 -Recurse -Force
 $journal.state='recovered'
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 if($null -ne (Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath)){throw 'RECOVERED_JOURNAL_RESELECTED'}
 [pscustomobject]@{mixedJournalAccepted=$true;corruptTargetRejected=$true;foreignJournalRejected=$true;
  ambiguousJournalRejected=$true;recoveredJournalIgnored=$true}|ConvertTo-Json -Compress
}finally{
 if(Test-Path -LiteralPath $Scratch){Remove-Item -LiteralPath $Scratch -Recurse -Force}
}
