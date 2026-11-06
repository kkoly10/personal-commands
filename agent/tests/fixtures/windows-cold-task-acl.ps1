param([Parameter(Mandatory=$true)][string]$Source)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
. $Source
$sid='S-1-5-21-1-2-3-1002'
function New-FakeTask([string]$Sddl) {
 $task=[pscustomobject]@{Sddl=$Sddl}
 $task|Add-Member -MemberType ScriptMethod -Name GetSecurityDescriptor -Value {
  param($flags)
  if($flags -ne 7){throw 'BAD_FLAGS'}
  return $this.Sddl
 }
 return $task
}
$base='O:BAG:BAD:(A;;FA;;;SY)(A;;FA;;;BA)(A;;0x1200a9;;;'+$sid+')(A;;FR;;;'+$sid+')'
Assert-MaintenanceColdTaskSecurity (New-FakeTask $base) $sid
$cases=0
foreach($sddl in @(
 ('O:BAG:BAD:(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;'+$sid+')'),
 ('O:BAG:BAD:(A;;FA;;;SY)(A;;FA;;;BA)(A;;0x1200a9;;;'+$sid+')(A;;FA;;;WD)'),
 ('O:BAG:BAD:(A;;FA;;;SY)(A;;0x1200a9;;;'+$sid+')'),
 ('O:BAG:BAD:(A;;FA;;;SY)(A;;FA;;;BA)(D;;FR;;;'+$sid+')'),
 ('O:BAG:BAD:(A;;FA;;;SY)(A;;FA;;;BA)(A;;FR;;;'+$sid+')')
)) {
 try {Assert-MaintenanceColdTaskSecurity (New-FakeTask $sddl) $sid;throw 'UNEXPECTED_ACCEPT'}
 catch {if($_.Exception.Message -cne 'MAINTENANCE_COLD_TASK_ACL_CHANGED'){throw};$cases++}
}
@{acceptedNormalized=$true;negativeCases=$cases}|ConvertTo-Json -Compress
