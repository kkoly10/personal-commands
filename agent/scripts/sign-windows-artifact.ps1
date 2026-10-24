param(
 [Parameter(Mandatory=$true)][string]$FilePath,
 [Parameter(Mandatory=$true)][string]$ConfigFile,
 [string]$ReceiptFile,
 [string]$CopyTo,
 [switch]$VerifyOnly,
 [switch]$VendorArtifact
)
# Build host only. No certificate import, trust-store changes, or saved secrets.
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$OutputEncoding=[Console]::OutputEncoding
function Get-PcRegularFile([string]$value){
 if(-not [IO.Path]::IsPathRooted($value)){throw 'SIGNING_ABSOLUTE_PATH_REQUIRED'}
 $item=Get-Item -LiteralPath $value
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'SIGNING_REGULAR_FILE_REQUIRED'}
 return $item.FullName
}
function Assert-PcMicrosoftTool([string]$value){
 $file=Get-PcRegularFile $value
 $signature=Get-AuthenticodeSignature -LiteralPath $file
 if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|,\s*)O=Microsoft Corporation(,|$)'){throw 'SIGNING_MICROSOFT_TOOL_REQUIRED'}
 return $file
}
try{
 $file=Get-PcRegularFile $FilePath
 $configPath=Get-PcRegularFile $ConfigFile
 $config=Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
 if($config.schemaVersion -isnot [int] -or $config.schemaVersion -ne 1 -or $config.provider -notin @('certificate-store','artifact-signing') -or $config.expectedSubject -isnot [string] -or [string]::IsNullOrWhiteSpace($config.expectedSubject)){throw 'SIGNING_CONFIG_INVALID'}
 $required=@('provider','expectedSubject','signtoolPath')
 if($config.provider -eq 'certificate-store'){$required+=@('certificateThumbprint','certificateStore','timestampServer')}else{$required+=@('dlibPath','endpoint','accountName','certificateProfileName')}
 foreach($name in $required){if($config.$name -isnot [string]){throw 'SIGNING_CONFIG_INVALID'}}
 foreach($property in $config.PSObject.Properties.Name){if($property -notin (@('schemaVersion')+$required)){throw 'SIGNING_CONFIG_UNEXPECTED_FIELD'}}
 $signtool=Assert-PcMicrosoftTool $config.signtoolPath
 if(-not $VerifyOnly){
  if($VendorArtifact){throw 'SIGNING_VENDOR_RESIGN_REFUSED'}
  if($config.provider -eq 'certificate-store'){
   if($config.certificateThumbprint -notmatch '^[a-fA-F0-9]{40}$' -or $config.certificateStore -notin @('CurrentUser','LocalMachine')){throw 'SIGNING_CERTIFICATE_CONFIG_INVALID'}
   $certificate=Get-Item -LiteralPath ('Cert:\'+$config.certificateStore+'\My\'+$config.certificateThumbprint)
   if(-not $certificate.HasPrivateKey -or $certificate.Subject -ne $config.expectedSubject -or $certificate.Subject -eq $certificate.Issuer -or -not ($certificate.EnhancedKeyUsageList.ObjectId -contains '1.3.6.1.5.5.7.3.3')){throw 'SIGNING_CERTIFICATE_INVALID'}
   if($config.timestampServer -notmatch '^https://[^/\s?#]+(?:/[^\s?#]*)?$'){throw 'SIGNING_TIMESTAMP_URL_INVALID'}
   $tsa=$null
   if(-not [Uri]::TryCreate($config.timestampServer,[UriKind]::Absolute,[ref]$tsa) -or $tsa.UserInfo){throw 'SIGNING_TIMESTAMP_URL_INVALID'}
   $result=Set-AuthenticodeSignature -LiteralPath $file -Certificate $certificate -HashAlgorithm SHA256 -TimestampServer $config.timestampServer
   if($result.Status -ne 'Valid'){throw 'SIGNING_FAILED'}
  }else{
   if($config.endpoint -notmatch '^https://[a-z0-9]+\.codesigning\.azure\.net/?$' -or $config.accountName -notmatch '^[A-Za-z0-9-]{3,64}$' -or $config.certificateProfileName -notmatch '^[A-Za-z0-9-]{1,100}$'){throw 'SIGNING_ARTIFACT_CONFIG_INVALID'}
   $dlib=Assert-PcMicrosoftTool $config.dlibPath
   $metadataRoot=Join-Path ([IO.Path]::GetTempPath()) ('pc-artifact-sign-'+[Guid]::NewGuid().ToString())
   [void][IO.Directory]::CreateDirectory($metadataRoot)
   try{
    $metadata=Join-Path $metadataRoot 'metadata.json'
    # Reuse the operator's Azure CLI session. No client secret or new identity.
    $values=@{Endpoint=$config.endpoint;CodeSigningAccountName=$config.accountName;CertificateProfileName=$config.certificateProfileName;ExcludeCredentials=@('EnvironmentCredential','WorkloadIdentityCredential','ManagedIdentityCredential','SharedTokenCacheCredential','VisualStudioCredential','VisualStudioCodeCredential','AzurePowerShellCredential','AzureDeveloperCliCredential','InteractiveBrowserCredential')}
    [IO.File]::WriteAllText($metadata,($values|ConvertTo-Json -Depth 4),(New-Object Text.UTF8Encoding($false)))
    & $signtool sign /fd SHA256 /tr https://timestamp.acs.microsoft.com /td SHA256 /dlib $dlib /dmdf $metadata $file 2>&1 | Out-Null
    if($LASTEXITCODE -ne 0){throw 'SIGNING_ARTIFACT_SERVICE_FAILED'}
   }finally{if(Test-Path -LiteralPath $metadataRoot){Remove-Item -LiteralPath $metadataRoot -Recurse -Force}}
  }
 }
 # Verify the actual final bytes, never just the sign operation's return value.
 $signature=Get-AuthenticodeSignature -LiteralPath $file
 $certificate=$signature.SignerCertificate
 if($signature.Status -ne 'Valid' -or -not $certificate -or $certificate.Subject -eq $certificate.Issuer){throw 'SIGNING_SIGNATURE_INVALID'}
 $eku=@($certificate.Extensions | Where-Object {$_.Oid.Value -eq '2.5.29.37'} | ForEach-Object {$_.EnhancedKeyUsages} | ForEach-Object {$_.Value})
 if($eku -notcontains '1.3.6.1.5.5.7.3.3'){throw 'SIGNING_CODE_EKU_REQUIRED'}
 if(-not $VendorArtifact -and $certificate.Subject -ne $config.expectedSubject){throw 'SIGNING_PUBLISHER_MISMATCH'}
 if(-not $signature.TimeStamperCertificate){throw 'SIGNING_TIMESTAMP_REQUIRED'}
 & $signtool verify /pa /all /tw $file 2>&1 | Out-Null
 if($LASTEXITCODE -ne 0){throw 'SIGNING_POLICY_VERIFICATION_FAILED'}
 $receipt=[ordered]@{schemaVersion=1;file=$file;sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant();bytes=(Get-Item -LiteralPath $file).Length;status='Valid';subject=$certificate.Subject;issuer=$certificate.Issuer;thumbprint=$certificate.Thumbprint;timestampSubject=$signature.TimeStamperCertificate.Subject;timestampThumbprint=$signature.TimeStamperCertificate.Thumbprint;vendorArtifact=[bool]$VendorArtifact;verifiedAt=[DateTime]::UtcNow.ToString('o')}
 if($CopyTo){
  if(-not [IO.Path]::IsPathRooted($CopyTo)){throw 'SIGNING_ABSOLUTE_PATH_REQUIRED'}
  [IO.File]::Copy($file,$CopyTo,$false)
 }
 $json=$receipt | ConvertTo-Json -Depth 4
 if($ReceiptFile){
  if(-not [IO.Path]::IsPathRooted($ReceiptFile)){throw 'SIGNING_ABSOLUTE_PATH_REQUIRED'}
  $stream=[IO.File]::Open($ReceiptFile,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try{$data=(New-Object Text.UTF8Encoding($false)).GetBytes($json+"`n");$stream.Write($data,0,$data.Length)}finally{$stream.Dispose()}
 }
 Write-Output $json
}catch{
 # SignTool/credential errors may contain account information. Expose only a code.
 $code=[string]$_.Exception.Message
 if($code -notmatch '^SIGNING_[A-Z_]+$'){$code='SIGNING_OPERATION_FAILED'}
 [Console]::Error.WriteLine($code)
 exit 1
}
