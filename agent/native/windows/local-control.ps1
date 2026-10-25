# Local first-party selection only. No MCP tool or unattended activation flag.
# Tests call these functions with explicitly owned disposable state.
function Assert-PcControlPath([string]$Path,[switch]$Directory) {
 if(Test-Path -LiteralPath $Path) {
  $item=Get-Item -LiteralPath $Path -Force
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or ($Directory -and -not $item.PSIsContainer) -or (-not $Directory -and $item.PSIsContainer)) {
   throw 'Control settings require a regular local file and directory.'
  }
 }
}
function Get-PcLocalControlSelection([string]$StateDir) {
 $runtime=Join-Path $StateDir 'runtime';$file=Join-Path $runtime 'full-control.json'
 try {
  Assert-PcControlPath $StateDir -Directory;Assert-PcControlPath $runtime -Directory;Assert-PcControlPath $file
  if(-not (Test-Path -LiteralPath $file)){return @{mode='restricted';valid=$true;reason='LOCAL_CONTROL_NOT_SELECTED'}}
  if((Get-Item -LiteralPath $file).Length -gt 2048){throw 'Invalid record'}
  $v=Get-Content -LiteralPath $file -Raw|ConvertFrom-Json -ErrorAction Stop
  $keys=@($v.PSObject.Properties.Name)
  if($keys.Count -ne 5 -or @($keys|Where-Object {$_ -notin @('version','mode','noticeVersion','confirmedOnDevice','updatedAt')}).Count -or
     ($v.version -isnot [int] -and $v.version -isnot [long] -and $v.version -isnot [double]) -or $v.version -ne 1 -or ($v.noticeVersion -isnot [int] -and $v.noticeVersion -isnot [long] -and $v.noticeVersion -isnot [double]) -or $v.noticeVersion -ne 1 -or
     $v.mode -isnot [string] -or $v.mode -notin @('full','restricted') -or $v.confirmedOnDevice -isnot [bool] -or $v.confirmedOnDevice -ne $true -or
     $v.updatedAt -isnot [string] -or $v.updatedAt -notmatch '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$'){throw 'Invalid record'}
  [void][DateTimeOffset]::Parse($v.updatedAt,[Globalization.CultureInfo]::InvariantCulture)
  return @{mode=$v.mode;valid=$true;reason=if($v.mode -eq 'full'){'LOCAL_USER_FULL_CONTROL'}else{'LOCAL_USER_RESTRICTED'}}
 }catch{return @{mode='restricted';valid=$false;reason='LOCAL_CONTROL_UNAVAILABLE_OR_INVALID'}}
}
function Set-PcLocalControlSelection([string]$StateDir,[ValidateSet('full','restricted')][string]$Mode) {
 $StateDir=[IO.Path]::GetFullPath($StateDir);$runtime=Join-Path $StateDir 'runtime';$target=Join-Path $runtime 'full-control.json'
 Assert-PcControlPath $StateDir -Directory;Assert-PcControlPath $runtime -Directory;Assert-PcControlPath $target
 [void][IO.Directory]::CreateDirectory($runtime)
 $temporary=Join-Path $runtime ('full-control.'+[Guid]::NewGuid().ToString('N')+'.tmp')
 $backup=$temporary+'.previous';$verified=$false
 try {
  $record=@{version=1;mode=$Mode;noticeVersion=1;confirmedOnDevice=$true;updatedAt=[DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ",[Globalization.CultureInfo]::InvariantCulture)}
  [IO.File]::WriteAllText($temporary,($record|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  # Windows PowerShell 5 coerces a null String argument to an invalid empty
  # backup path. A unique same-directory backup also preserves prior evidence.
  if(Test-Path -LiteralPath $target){[IO.File]::Replace($temporary,$target,$backup)}else{[IO.File]::Move($temporary,$target)}
  $readback=Get-PcLocalControlSelection $StateDir
  if(-not $readback.valid -or $readback.mode -ne $Mode){throw 'Control selection readback failed.'}
  $verified=$true;return $readback
 }finally{
  if(Test-Path -LiteralPath $temporary){Remove-Item -LiteralPath $temporary -Force}
  if($verified -and (Test-Path -LiteralPath $backup)){Remove-Item -LiteralPath $backup -Force}
 }
}
function Restart-PcForControlSelection([string]$StateDir,[string]$TaskName) {
 # Selecting permissions does not undo the owner's separate Disconnect.
 if(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')){return 'DISCONNECTED_PRESERVED'}
 Set-PcConnectionAction -Action Reconnect -StateDir $StateDir -TaskName $TaskName
 return 'RESTART_REQUESTED'
}
function Get-PcControlView([string]$StateDir,$Connection) {
 $selection=Get-PcLocalControlSelection $StateDir
 $out=@{selectedMode=$selection.mode;verified=$false;message='Restricted: choose Enable Full Control to allow computer commands.'}
 if(-not $selection.valid){$out.message='Control settings are abnormal. Select Full or Restricted locally to repair the preference.';return $out}
 $observed=$Connection.control
 if($Connection.status -notin @('connected','working') -or -not $observed -or $observed.effectiveMode -notin @('full','developer','observe')) {
  $out.message=if($selection.mode -eq 'full'){'Full Control selected; running-agent verification is pending.'}else{'Restricted selected; running-agent verification is pending.'}
  return $out
 }
 # An older source installation can already have an owner-selected Full
 # configuration without this newer local selector. Report that observed
 # state without creating consent or confusing it with an unapplied choice.
 if($selection.reason -eq 'LOCAL_CONTROL_NOT_SELECTED' -and $observed.selectionReason -eq 'LOCAL_CONTROL_NOT_SELECTED' -and $observed.configuredMode -eq 'full' -and $observed.effectiveMode -eq 'full') {
  $out.selectedMode=$null;$out.verified=$true;$out.message='Full Control is enabled by this existing installation.';return $out
 }
 if(($selection.mode -eq 'full' -and $observed.effectiveMode -eq 'full') -or ($selection.mode -eq 'restricted' -and $observed.effectiveMode -eq 'developer')) {
  $out.verified=$true;$out.message=if($observed.effectiveMode -eq 'full'){'Full Control is enabled.'}else{'Restricted mode is active.'}
 }else{$out.message='Control selection saved; agent restart or mode verification is pending.'}
 return $out
}
