param([Parameter(Mandatory=$true)][string]$AgentRoot)
$ErrorActionPreference='Stop'
$files=@('src\platform\windows-upgrade-evidence.ps1','src\platform\windows-maintenance.ps1','src\platform\windows-maintenance-broker.ps1','src\platform\windows-maintenance-readiness.ps1','scripts\install-windows-maintenance.ps1','scripts\update-windows-maintenance.ps1')
foreach($name in $files){
 $tokens=$null;$errors=$null
 $null=[Management.Automation.Language.Parser]::ParseFile((Join-Path $AgentRoot $name),[ref]$tokens,[ref]$errors)
 if(@($errors).Count -ne 0){throw ('PARSE_FAILED '+$name+': '+(@($errors)|ForEach-Object {$_.Message}|Out-String))}
}
. (Join-Path $AgentRoot 'src\platform\windows-maintenance-readiness.ps1')
. (Join-Path $AgentRoot 'src\platform\windows-upgrade-evidence.ps1')
$root=Join-Path $env:TEMP ('pc-upgrade-fixture-'+[Guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $root
try {
 $log=Join-Path $root 'setuperr.log'
 $lines=@('2026-10-26 Error 0xC1900101','2026-10-26 Authorization: Bearer abc123','2026-10-26 path C:\Users\Komlan Name\private\file')
 for($i=0;$i -lt 60;$i++){$lines+=('2026-10-26 Error #E'+$i)}
 [IO.File]::WriteAllLines($log,$lines)
 $sample=Get-UpgradeLogSample 'fixture' $log 4096
 $sensitive=Get-UpgradeLogLine '2026-10-26 Authorization: Bearer abc123'
 $recovery=Get-UpgradeLogLine '2026-10-26 Recovery-Key: 123456-123456-123456-123456'
 $redactedHome=Get-UpgradeLogLine '2026-10-26 Error in C:\Users\Komlan Name\private\file'
 $conversionMap=@('decrypted','encrypted','encrypting','decrypting','paused_encrypting','paused_decrypting','unknown')
 $conversionMappingCorrect=$true
 for($i=0;$i -lt $conversionMap.Count;$i++){if((Get-UpgradeConversionState $i) -cne $conversionMap[$i]){$conversionMappingCorrect=$false}}
 [ordered]@{scriptsParsed=$true;sensitiveLinesRedacted=($sensitive -ceq '[REDACTED_SENSITIVE_LINE]' -and $recovery -ceq '[REDACTED_SENSITIVE_LINE]' -and ($sample.lines -join ' ') -notmatch 'abc123');userPathRedacted=($redactedHome -match '\[USER_HOME\]' -and $redactedHome -notmatch 'Komlan Name');boundedSamples=($sample.lines.Count -le 18 -and $sample.lines[-1] -match '#E59');conversionMappingCorrect=$conversionMappingCorrect;sampleState=$sample.state;sampleTailBytes=$sample.tailBytes;sampleCount=$sample.lines.Count;sampleLast=$sample.lines[-1];noAdminInstallation=$true} | ConvertTo-Json -Compress
}finally{Remove-Item -LiteralPath $root -Recurse -Force}
