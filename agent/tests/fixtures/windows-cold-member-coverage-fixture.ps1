param([Parameter(Mandatory=$true)][string]$WriterSource)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
function Read-MaintenanceJson([string]$Path,[int]$Maximum){return [pscustomobject]@{id=[IO.Path]::GetFileName([IO.Path]::GetDirectoryName($Path))}}
function Assert-MaintenanceColdLocalRequest($Request,[string]$Id,[string]$Device){if($Request.id -cne $Id){throw 'FIXTURE_REQUEST_CHANGED'}}
function Read-CompletedMaintenanceLifetime([string]$State,[string]$Storage,[string]$Owner,$Binding,[switch]$OriginalOutcomeOnly){
 switch -CaseSensitive ($Binding.id){
  ('a'*64){return [pscustomobject]@{state='failed';completed=$false;executionEnded=$true}}
  ('b'*64){return [pscustomobject]@{state='completed';completed=$true;executionEnded=$true}}
  ('c'*64){return [pscustomobject]@{state='absent';completed=$false;executionEnded=$false}}
  default{throw 'FIXTURE_UNKNOWN_REQUEST'}
 }
}
. $WriterSource
$a='a'*64;$b='b'*64;$c='c'*64;$device='00000000-0000-0000-0000-000000000001';$initiator='d'*64
$queue=@([pscustomobject]@{path='request.json';sha256=('1'*64)})
$claimed=@([pscustomobject]@{path='request.json'},[pscustomobject]@{path='result.json'})
$failed=[pscustomobject]@{id=$a;mode='claimed_terminal';originalState='failed'}
$absent=[pscustomobject]@{id=$c;mode='fenced_unclaimed';originalState='absent'}
$completedOnly=[pscustomobject]@{members=@([pscustomobject]@{id=$b;queueFiles=$queue;protectedFiles=$claimed})}
Assert-MaintenanceColdMemberCoverage $completedOnly @() 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' $device $initiator
$all=[pscustomobject]@{members=@([pscustomobject]@{id=$a;queueFiles=$queue;protectedFiles=$claimed},$completedOnly.members[0],[pscustomobject]@{id=$c;queueFiles=$queue;protectedFiles=@()})}
Assert-MaintenanceColdMemberCoverage $all @($failed,$absent) 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' $device $initiator
$refusals=0
foreach($bad in @(@($failed),@($absent),@())){
 try{Assert-MaintenanceColdMemberCoverage $all $bad 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' $device $initiator;throw 'FIXTURE_OMISSION_ACCEPTED'}
 catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_MEMBER_INVALID'){throw};$refusals++}
}
try{Assert-MaintenanceColdMemberCoverage $completedOnly @($failed) 'C:\fixture\state' 'C:\fixture\protected' 'S-1-5-21-1-2-3-1000' $device $initiator;throw 'FIXTURE_EXTRA_ACCEPTED'}
catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_MEMBER_INVALID'){throw};$refusals++}
@{zeroMemberCompletedOnlyAccepted=$true;allUnresolvedCovered=$true;omissionAndExtraRefusals=$refusals;targetContacted=$false}|ConvertTo-Json -Compress
