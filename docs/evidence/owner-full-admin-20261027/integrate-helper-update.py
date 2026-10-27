from pathlib import Path
p=Path('agent/scripts/update-windows-maintenance.ps1');s=p.read_text()
def edit(a,b,n=1):
 global s
 assert s.count(a)==n,(a,s.count(a));s=s.replace(a,b)
edit('param([Parameter(Mandatory=$true)][string]$StateDirectory)',"param([Parameter(Mandatory=$true)][string]$StateDirectory,[string]$AdminPublicKeyJwk='',[string]$AdminDeviceId='')")
edit("'windows-admin-operations.ps1')","'windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')")
edit("$updates=Join-Path $root 'updates'", """function Update-Destination([string]$Name){
 if($Name -eq 'broker-manifest.json'){return (Join-Path $root $Name)}
 if($Name -eq 'ProcessHost.exe'){return (Join-Path $root 'bin\\windows\\ProcessHost.exe')}
 if($Name -notin $allowed){throw 'MAINTENANCE_UPDATE_MEMBER_INVALID'}
 return (Join-Path $root ('src\\platform\\'+$Name))
}
$payloadNames=@($allowed)+@('ProcessHost.exe')
$updates=Join-Path $root 'updates'""")
edit("foreach($name in @($allowed)+@('broker-manifest.json'))", "foreach($name in @($payloadNames)+@('broker-manifest.json'))",2)
edit("$destination=if($name -eq 'broker-manifest.json'){Join-Path $root $name}else{Join-Path $root ('src\\platform\\'+$name)}", "$destination=Update-Destination $name",3)
edit("}elseif($name -ne 'broker-manifest.json' -and $name -notin $oldFiles", "}elseif($name -notin @('broker-manifest.json','ProcessHost.exe') -and $name -notin $oldFiles")
edit("   $journal.state='recovered';", "   if((Get-FileHash -LiteralPath (Join-Path $root 'bin\\windows\\ProcessHost.exe') -Algorithm SHA256).Hash.ToLowerInvariant() -cne $restored.processHostSha256){throw 'MAINTENANCE_UPDATE_RECOVERY_UNVERIFIED'}\n   $journal.state='recovered';")
edit("$source=@{};$hashes=[ordered]@{}", """$adminEnabled=$false;$adminKey=$null;$adminDevice=''
if($oldManifest.PSObject.Properties['adminTicketVersion'] -and $oldManifest.adminTicketVersion -eq 1){$adminEnabled=$true;$adminKey=$oldManifest.adminPublicKey;$adminDevice=$oldManifest.adminDeviceId}
if(([string]::IsNullOrWhiteSpace($AdminPublicKeyJwk)) -ne ([string]::IsNullOrWhiteSpace($AdminDeviceId))){throw 'ADMIN_ENROLLMENT_INCOMPLETE'}
if(-not [string]::IsNullOrWhiteSpace($AdminPublicKeyJwk)){
 $requested=ConvertFrom-Json -InputObject $AdminPublicKeyJwk
 if($AdminDeviceId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or $requested.kty -cne 'RSA' -or $requested.alg -cne 'RS256' -or [string]$requested.n -notmatch '^[A-Za-z0-9_-]{512,}$' -or [string]$requested.e -notmatch '^[A-Za-z0-9_-]{4,}$'){throw 'ADMIN_ENROLLMENT_INVALID'}
 if($adminEnabled -and ($adminDevice -cne $AdminDeviceId -or $adminKey.n -cne $requested.n -or $adminKey.e -cne $requested.e)){throw 'ADMIN_TRUST_ROTATION_REQUIRES_REENROLLMENT'}
 $adminEnabled=$true;$adminKey=$requested;$adminDevice=$AdminDeviceId
}
$source=@{};$hashes=[ordered]@{}""")
edit("$newManifest=[ordered]@{", "$source['ProcessHost.exe']=Read-MaintenanceBytes (Join-Path $agentRoot 'bin\\windows\\ProcessHost.exe') 8388608\n$newManifest=[ordered]@{")
edit('processHostSha256=$oldManifest.processHostSha256;',"processHostSha256=(Get-MaintenanceBytesHash $source['ProcessHost.exe']);processHostWorkingDirectory=$true;")
edit("if(Test-Path -LiteralPath $updates){if(-not", "if($adminEnabled){$newManifest.adminTicketVersion=1;$newManifest.adminDeviceId=$adminDevice;$newManifest.adminPublicKey=[ordered]@{kty='RSA';alg='RS256';n=[string]$adminKey.n;e=[string]$adminKey.e};$nonceRoot=Join-Path $root 'admin-nonces';if(Test-Path -LiteralPath $nonceRoot){if(-not(Test-AdministratorOwnedPath $nonceRoot)){throw 'ADMIN_NONCE_STORAGE_UNPROTECTED'}}else{New-MaintenanceProtectedDirectory -Path $nonceRoot -ReaderSid $sid}}\nif(Test-Path -LiteralPath $updates){if(-not")
edit("foreach($name in $allowed){Write-MaintenanceProtectedBytes", "foreach($name in $payloadNames){Write-MaintenanceProtectedBytes")
edit("Write-MaintenanceProtectedJson -Path (Join-Path $staged 'broker-manifest.json')", """$stagedHost=Join-Path $staged 'ProcessHost.exe'
$contractText=& $stagedHost --capabilities
if($LASTEXITCODE -ne 0){throw 'WINDOWS_PROCESS_HOST_OUTDATED'}
$contract=ConvertFrom-Json -InputObject ($contractText -join '')
if($contract.version -ne 2 -or $contract.ownerLifetimeBinding -ne $true -or $contract.atomicJobAssignment -ne $true -or $contract.workingDirectory -ne $true){throw 'WINDOWS_PROCESS_HOST_OUTDATED'}
Write-MaintenanceProtectedJson -Path (Join-Path $staged 'broker-manifest.json')""")
edit(" if(-not $ready.ready -or $ready.sourceSha256 -cne $hashes['windows-maintenance.ps1'])", " if(-not $ready.ready -or $ready.sourceSha256 -cne $hashes['windows-maintenance.ps1'] -or $ready.processHostSha256 -cne $newManifest.processHostSha256 -or ($adminEnabled -and $ready.adminTicketEnabled -ne $true))")
edit("\n $journal.state='recovered';Write-MaintenanceProtectedJson", "\n if((Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $oldManifest.processHostSha256 -or (Get-FileHash -LiteralPath (Join-Path $root 'broker-manifest.json') -Algorithm SHA256).Hash.ToLowerInvariant() -cne $newManifest.previousManifestSha256){throw 'MAINTENANCE_ROLLBACK_FAILED'}\n $journal.state='recovered';Write-MaintenanceProtectedJson")
p.write_text(s)
p=Path('agent/scripts/install-windows-maintenance.ps1');s=p.read_text().replace('processHostContractVersion=2;', 'processHostContractVersion=2;processHostWorkingDirectory=$true;');s=s.replace("if($contract.version -ne 2 -or $contract.ownerLifetimeBinding -ne $true)","if($contract.version -ne 2 -or $contract.ownerLifetimeBinding -ne $true -or $contract.atomicJobAssignment -ne $true -or ($adminEnabled -and $contract.workingDirectory -ne $true))");p.write_text(s)
print('UPDATER_EXTENDED_WITH_BINARY_ROLLBACK_AND_PINNED_KEY')
