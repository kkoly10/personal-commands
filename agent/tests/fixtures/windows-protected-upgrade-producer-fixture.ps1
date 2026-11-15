param([Parameter(Mandatory=$true)][string]$ProducerSource,[Parameter(Mandatory=$true)][string]$FixtureRoot)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
function Get-MaintenanceBytesHash([byte[]]$Bytes){$sha=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}}
function Assert-MaintenanceCanonicalPath([string]$Path){
 $current=[IO.Path]::GetFullPath($Path)
 while(-not [string]::IsNullOrEmpty($current)){
  $item=Get-Item -LiteralPath $current -Force -ErrorAction Stop
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'MAINTENANCE_REPARSE_PATH_DENIED'}
  $parent=[IO.Directory]::GetParent($current);if($null -eq $parent){break};$current=$parent.FullName
 }
}
function Read-MaintenanceBytes([string]$Path,[int]$Maximum){$item=Get-Item -LiteralPath $Path -Force;if($item.Length -gt $Maximum){throw 'MAINTENANCE_INPUT_TOO_LARGE'};return ,[IO.File]::ReadAllBytes($Path)}
function Test-MaintenanceColdRelative([string]$Path){return $Path.Length -gt 0 -and $Path -cmatch '^[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$' -and @($Path.Split('/')|Where-Object {$_ -in @('.','..')}).Count -eq 0}
. $ProducerSource
$principal='a'*64;$operation='native_upgrade_fixture_01'
$text='hub-'+$principal+[char]0+$operation
$expected=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($text))
if((Get-NativeUpgradeLocalId $principal $operation) -cne $expected){throw 'LOCAL_ID_MISMATCH'}
$invalidIds=0
foreach($bad in @(('a'*63),('A'*64),'not-a-principal')){
 try{$null=Get-NativeUpgradeLocalId $bad $operation;throw 'BAD_ID_ACCEPTED'}catch{if($_.Exception.Message -cne 'NATIVE_UPGRADE_IDENTITY_INVALID'){throw};$invalidIds++}
}
$root=Join-Path $FixtureRoot 'candidate';New-Item -ItemType Directory -Path $root -Force|Out-Null
$names=@(Get-NativeUpgradePackageNames)
if($names.Count -ne 19 -or @($names|Select-Object -Unique).Count -ne 19){throw 'PACKAGE_NAMES_INVALID'}
foreach($name in $names){$relative=$name.Substring('payload/'.Length).Replace('/',[IO.Path]::DirectorySeparatorChar);$file=Join-Path $root $relative;New-Item -ItemType Directory -Path (Split-Path $file -Parent) -Force|Out-Null;[IO.File]::WriteAllBytes($file,[Text.Encoding]::UTF8.GetBytes(('fixture '+$name)))}
$sources=Get-NativeUpgradePackageSources $root
if($sources.rows.Count -ne 19){throw 'PACKAGE_ROW_COUNT_INVALID'}
$sorted=[string[]]@($sources.rows|ForEach-Object {$_.path});[Array]::Sort($sorted,[StringComparer]::Ordinal)
for($i=0;$i -lt $sorted.Count;$i++){if($sources.rows[$i].path -cne $sorted[$i]){throw 'PACKAGE_ROW_ORDER_INVALID'}}
$zip=Join-Path $FixtureRoot 'native-source-package.zip'
if(Test-Path -LiteralPath $zip){Remove-Item -LiteralPath $zip -Force}
$digest=Write-NativeUpgradeZip $zip $sources
if($digest -cne (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()){throw 'PACKAGE_ZIP_HASH_INVALID'}
$createOnly=Join-Path $FixtureRoot 'create-only.json';if(Test-Path -LiteralPath $createOnly){Remove-Item -LiteralPath $createOnly -Force}
$first=[Text.Encoding]::UTF8.GetBytes('first');Write-NativeUpgradeNewBytes $createOnly $first
try{Write-NativeUpgradeNewBytes $createOnly ([Text.Encoding]::UTF8.GetBytes('second'));throw 'CREATE_ONLY_OVERWROTE'}catch{if($_.Exception.Message -ceq 'CREATE_ONLY_OVERWROTE'){throw}}
if((Get-MaintenanceBytesHash ([IO.File]::ReadAllBytes($createOnly))) -cne (Get-MaintenanceBytesHash $first)){throw 'CREATE_ONLY_CHANGED'}
$missing=Join-Path $root 'scripts\arm-native-upgrade.ps1';Remove-Item -LiteralPath $missing
try{$null=Get-NativeUpgradePackageSources $root;throw 'MISSING_SOURCE_ACCEPTED'}catch{if($_.Exception.Message -ceq 'MISSING_SOURCE_ACCEPTED'){throw}}
$outside=Join-Path $FixtureRoot 'outside.txt';[IO.File]::WriteAllText($outside,'outside')
try{New-Item -ItemType SymbolicLink -Path $missing -Target $outside -ErrorAction Stop|Out-Null;try{$null=Get-NativeUpgradePackageSources $root;throw 'REPARSE_ACCEPTED'}catch{if($_.Exception.Message -ceq 'REPARSE_ACCEPTED'){throw}}}catch [System.UnauthorizedAccessException]{}catch [System.Management.Automation.PSNotSupportedException]{}
$a='1'*64;$b='2'*64;$c='3'*64;$d='4'*64
$queue=@([pscustomobject]@{path='dispatch.json';sha256=('0'*64)},[pscustomobject]@{path='lease.json';sha256=('0'*64)},[pscustomobject]@{path='request.json';sha256=('0'*64)})
$protected=@([pscustomobject]@{path='request.json';sha256=('0'*64)},[pscustomobject]@{path='result.json';sha256=('0'*64)})
$script:inventory=[ordered]@{queueIds=@($a,$b,$c,$d);protectedIds=@($a,$b,$c);members=@([ordered]@{id=$a;queueFiles=$queue;protectedFiles=$protected},[ordered]@{id=$b;queueFiles=$queue;protectedFiles=$protected},[ordered]@{id=$c;queueFiles=$queue;protectedFiles=@()},[ordered]@{id=$d;queueFiles=$queue;protectedFiles=@()})}
$script:unexpiredQueueLease=$false
$script:unexpiredQueueRequest=$false
function Get-MaintenanceColdHistoryInventory([string]$State,[string]$Storage,[string]$Owner){return $script:inventory}
function Assert-MaintenanceColdFileRows($Rows){if($Rows -isnot [array]){throw 'BAD_ROWS'}}
function Read-MaintenanceJson([string]$Path,[int]$Maximum){
 $id=[IO.Path]::GetFileName([IO.Path]::GetDirectoryName($Path))
 if([IO.Path]::GetFileName($Path) -ceq 'lease.json'){
  $expiry=if($id -ceq $d -and $script:unexpiredQueueLease){[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+60000}else{[long]1}
  return [pscustomobject]@{id=$id;expiresAt=[long]$expiry}
 }
 $deadline=if($id -ceq $d -and $script:unexpiredQueueRequest){[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+60000}else{[long]1}
 return [pscustomobject]@{id=$id;deadline=[long]$deadline}
}
function Assert-MaintenanceColdLocalRequest($Request,[string]$Id,[string]$Device){if($Request.id -cne $Id){throw 'BAD_REQUEST'}}
$script:orphanValid=$true;$script:orphanChecks=0
function Assert-MaintenanceColdMemberIdentity([string]$State,[string]$Storage,$Member,[string]$Device){
 if($Member.mode -cne 'fenced_unclaimed' -or @($Member.protectedFiles).Count -ne 1 -or $Member.protectedFiles[0].path -cne 'orphan-claim.json' -or -not $script:orphanValid){throw 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'}
 $script:orphanChecks++
}
function Read-CompletedMaintenanceLifetime([string]$State,[string]$Storage,[string]$Owner,$Binding,[switch]$OriginalOutcomeOnly){
 if($Binding.id -ceq $a){return @{state='failed';completed=$false;executionEnded=$true}}
 if($Binding.id -ceq $b){return @{state='completed';completed=$true;executionEnded=$true}}
 if($Binding.id -cin @($c,$d)){return @{state='absent';completed=$false;executionEnded=$false}}
 throw 'UNKNOWN_MEMBER'
}
$history=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64)
if($history.members.Count -ne 3 -or $history.members[0].id -cne $a -or $history.members[0].mode -cne 'claimed_terminal' -or
 $history.members[1].id -cne $c -or $history.members[1].mode -cne 'fenced_unclaimed' -or
 $history.members[2].id -cne $d -or $history.members[2].mode -cne 'fenced_unclaimed'){throw 'HISTORY_CLASSIFICATION_INVALID'}
$script:unexpiredQueueLease=$true
try{$null=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64);throw 'UNEXPIRED_QUEUE_ACCEPTED'}catch{if($_.Exception.Message -cne 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'){throw}}
$script:unexpiredQueueLease=$false
$script:unexpiredQueueRequest=$true
try{$null=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64);throw 'UNEXPIRED_REQUEST_ACCEPTED'}catch{if($_.Exception.Message -cne 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'){throw}}
$script:unexpiredQueueRequest=$false
try{$null=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' $a;throw 'EXISTING_INITIATOR_ACCEPTED'}catch{if($_.Exception.Message -cne 'NATIVE_UPGRADE_INITIATOR_EXISTS'){throw}}
$script:inventory.members[0].protectedFiles=@($protected|Select-Object -First 1)
try{$null=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64);throw 'TORN_HISTORY_ACCEPTED'}catch{if($_.Exception.Message -cne 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'){throw}}
$script:inventory.members[0].protectedFiles=$protected
$script:inventory.members[2].protectedFiles=@([pscustomobject]@{path='orphan-claim.json';sha256=('0'*64)})
$orphanHistory=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64)
if($orphanHistory.members.Count -ne 3 -or $orphanHistory.members[1].id -cne $c -or $orphanHistory.members[1].protectedFiles[0].path -cne 'orphan-claim.json' -or $script:orphanChecks -ne 1){throw 'ORPHAN_HISTORY_NOT_FROZEN'}
$script:orphanValid=$false
try{$null=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64);throw 'CHANGED_ORPHAN_ACCEPTED'}catch{if($_.Exception.Message -cne 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'){throw}}
$script:orphanValid=$true
$script:inventory.members[2].protectedFiles=@([pscustomobject]@{path='orphan-claim.json';sha256=('0'*64)},[pscustomobject]@{path='extra.json';sha256=('0'*64)})
try{$null=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64);throw 'EXTRA_ORPHAN_FILE_ACCEPTED'}catch{if($_.Exception.Message -cne 'NATIVE_UPGRADE_HISTORY_UNVERIFIED'){throw}}
$script:inventory=[ordered]@{queueIds=@($b);protectedIds=@($b);members=@([ordered]@{id=$b;queueFiles=$queue;protectedFiles=$protected})}
$completedOnly=Get-NativeUpgradeHistory 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' '00000000-0000-0000-0000-000000000001' ('5'*64)
if($completedOnly.members -isnot [array] -or $completedOnly.members.Count -ne 0){throw 'COMPLETED_ONLY_HISTORY_REFUSED'}
@{packageRows=$sources.rows.Count;zipSha256=$digest;invalidLocalIds=$invalidIds;sourceMissingRejected=$true;createOnlyPreserved=$true;historyClassified=3;zeroMembersClassified=$true;queueOnlyFenced=$true;unexpiredUnclaimedRejected=$true;existingInitiatorRejected=$true;tornHistoryRejected=$true;orphanClaimFrozen=$true;changedOrphanRejected=$true;extraOrphanFileRejected=$true;targetContacted=$false}|ConvertTo-Json -Compress
