# This file is installed under an administrator-owned, hash-pinned directory.
# Queue files are transport only; neither their claimed policy nor arguments
# confer authority. The cloud signature binds one exact command to one device.
function ConvertFrom-AdminBase64Url([string]$Value) {
 if($Value -notmatch '^[A-Za-z0-9_-]+$'){throw 'ADMIN_TICKET_INVALID'}
 $base=$Value.Replace('-','+').Replace('_','/')
 $base=$base.PadRight($base.Length+((4-($base.Length%4))%4),'=')
 $bytes=[Convert]::FromBase64String($base)
 if((ConvertTo-AdminBase64Url $bytes) -cne $Value){throw 'ADMIN_TICKET_INVALID'}
 return ,$bytes
}
function ConvertTo-AdminBase64Url([byte[]]$Bytes) {
 return [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
}
function Assert-AdminControlActive([string]$StateDirectory) {
 Assert-MaintenanceCanonicalPath $StateDirectory
 foreach($name in @('KILL_SWITCH','PRIVATE_HUMAN')){if(Test-Path -LiteralPath (Join-Path $StateDirectory $name)){throw 'OWNER_CONTROL_STOPPED'}}
 $selection=Join-Path $StateDirectory 'full-control.json'
 $bytes=Read-MaintenanceBytes $selection 2048
 $choice=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes))
 $names=@($choice.PSObject.Properties.Name)
 if($names.Count -ne 5 -or @($names|Where-Object {$_ -notin @('version','mode','noticeVersion','confirmedOnDevice','updatedAt')}).Count -ne 0 -or
  $choice.version -ne 1 -or $choice.noticeVersion -ne 1 -or $choice.mode -cne 'full' -or $choice.confirmedOnDevice -cne $true -or
  [string]$choice.updatedAt -notmatch '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$'){throw 'OWNER_FULL_CONTROL_REQUIRED'}
}
function Assert-AdminTicket([object]$Request,[object]$Manifest,[long]$Now) {
 if($Manifest.adminTicketVersion -ne 1 -or $Manifest.adminPublicKey.kty -cne 'RSA' -or $Manifest.adminPublicKey.alg -cne 'RS256' -or
  [string]$Manifest.adminDeviceId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'){throw 'ADMIN_TICKET_NOT_ENROLLED'}
 if($Request.version -ne 2 -or $Request.tool -cne 'system.admin.exec' -or [string]$Request.id -notmatch '^[a-f0-9]{64}$' -or
  [string]$Request.cloudRequestId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
  [string]$Request.deviceId -cne [string]$Manifest.adminDeviceId -or [string]$Request.principal -notmatch '^[a-f0-9]{64}$' -or
  [string]$Request.cloudFingerprint -notmatch '^[a-f0-9]{64}$' -or [string]$Request.adminTicket -notmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' -or
  ([string]$Request.adminTicket).Length -gt 8192 -or ([string]$Request.adminArgsCanonical).Length -gt 65536){throw 'ADMIN_TICKET_INVALID'}
 $parts=([string]$Request.adminTicket).Split('.')
 if($parts.Count -ne 2){throw 'ADMIN_TICKET_INVALID'}
 $claimsBytes=ConvertFrom-AdminBase64Url $parts[0]
 $signature=ConvertFrom-AdminBase64Url $parts[1]
 if($claimsBytes.Length -gt 4096){throw 'ADMIN_TICKET_INVALID'}
 $utf8=New-Object Text.UTF8Encoding($false,$true)
 $claims=ConvertFrom-Json -InputObject ($utf8.GetString($claimsBytes))
 $fields=@('v','aud','deviceId','principal','requestId','tool','argsSha256','fingerprint','issuedAt','expiresAt','executionDeadline','nonce')
 $names=@($claims.PSObject.Properties.Name)
 if($names.Count -ne $fields.Count -or @($names|Where-Object {$_ -notin $fields}).Count -ne 0){throw 'ADMIN_TICKET_INVALID'}
 $argsBytes=$utf8.GetBytes([string]$Request.adminArgsCanonical)
 if($argsBytes.Length -gt 65536 -or $argsBytes.Length -eq 0){throw 'ADMIN_TICKET_INVALID'}
 $argsSha256=Get-MaintenanceBytesHash $argsBytes
 if($claims.v -ne 1 -or $claims.aud -cne 'personal-commands-admin-broker' -or $claims.deviceId -cne $Manifest.adminDeviceId -or
  $claims.principal -cne $Request.principal -or $claims.requestId -cne $Request.cloudRequestId -or $claims.tool -cne 'system.admin.exec' -or
  $claims.argsSha256 -cne $argsSha256 -or $claims.fingerprint -cne $Request.cloudFingerprint -or
  [string]$claims.nonce -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
  [long]$claims.issuedAt -gt $Now+30000 -or [long]$claims.expiresAt -le $Now -or
  [long]$claims.expiresAt -gt [long]$claims.issuedAt+60000 -or [long]$claims.expiresAt -ne [long]$Request.dispatchDeadline -or
  [long]$claims.executionDeadline -ne [long]$Request.deadline -or [long]$claims.executionDeadline -lt [long]$claims.expiresAt -or
  [long]$claims.executionDeadline -gt $Now+1815000){throw 'ADMIN_TICKET_INVALID'}
 # This is exact, signed JSON produced by the cloud issuer; execution may use
 # only the parsed canonical arguments, never a second queue-supplied object.
 $args=ConvertFrom-Json -InputObject ([string]$Request.adminArgsCanonical)
 $argFields=@('operationId','executable','arguments','cwd','timeoutMs')
 $argNames=@($args.PSObject.Properties.Name)
 if($argNames.Count -lt 3 -or @($argNames|Where-Object {$_ -notin $argFields}).Count -ne 0 -or
  [string]$args.operationId -notmatch '^[a-zA-Z0-9][a-zA-Z0-9:_.-]{7,127}$' -or
  [string]::IsNullOrWhiteSpace($args.executable) -or -not [IO.Path]::IsPathRooted([string]$args.executable) -or
  [string]$args.executable -match '[\r\n"]' -or ([string]$args.executable).Length -gt 1024 -or
  $args.arguments -isnot [array] -or $args.arguments.Count -gt 128 -or
  @($args.arguments|Where-Object {$_ -isnot [string] -or $_.Length -gt 8192}).Count -ne 0 -or
  ($null -ne $args.cwd -and (-not [IO.Path]::IsPathRooted([string]$args.cwd) -or ([string]$args.cwd).Length -gt 1024)) -or
  ($null -ne $args.timeoutMs -and ([long]$args.timeoutMs -lt 1000 -or [long]$args.timeoutMs -gt 1800000))){throw 'ADMIN_ARGUMENTS_INVALID'}
 $modulus=ConvertFrom-AdminBase64Url ([string]$Manifest.adminPublicKey.n)
 $exponent=ConvertFrom-AdminBase64Url ([string]$Manifest.adminPublicKey.e)
 if($modulus.Length -lt 384 -or $exponent.Length -lt 3 -or $signature.Length -ne $modulus.Length){throw 'ADMIN_TICKET_KEY_INVALID'}
 $parameters=New-Object Security.Cryptography.RSAParameters
 $parameters.Modulus=$modulus;$parameters.Exponent=$exponent
 # PROV_RSA_AES (24) supports SHA-256 on Windows PowerShell 5.1/.NET Framework.
 $provider=[Security.Cryptography.CspParameters]::new(24)
 $rsa=[Security.Cryptography.RSACryptoServiceProvider]::new($provider)
 try{$rsa.ImportParameters($parameters);if(-not $rsa.VerifyData($claimsBytes,'SHA256',$signature)){throw 'ADMIN_TICKET_SIGNATURE_INVALID'}}finally{$rsa.Dispose()}
 return [ordered]@{claims=$claims;args=$args;ticketSha256=(Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$Request.adminTicket)))}
}
