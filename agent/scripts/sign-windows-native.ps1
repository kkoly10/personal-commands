param([Parameter(Mandatory=$true)][string]$CertificateThumbprint,[string]$TimestampServer='https://timestamp.digicert.com')
$ErrorActionPreference='Stop'
$pcCertificate=Get-Item -LiteralPath ('Cert:\CurrentUser\My\'+$CertificateThumbprint)
if(-not $pcCertificate.HasPrivateKey -or -not ($pcCertificate.EnhancedKeyUsageList.ObjectId -contains '1.3.6.1.5.5.7.3.3')){throw 'Select an existing code-signing certificate with a private key.'}
$pcNativeRoot=Join-Path (Split-Path $PSScriptRoot -Parent) 'bin\windows'
foreach($pcNativeName in @('DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe')) {
 $pcNativeFile=Join-Path $pcNativeRoot $pcNativeName
 $pcSignature=Set-AuthenticodeSignature -LiteralPath $pcNativeFile -Certificate $pcCertificate -HashAlgorithm SHA256 -TimestampServer $TimestampServer
 if($pcSignature.Status -ne 'Valid'){throw ('Windows did not validate the publisher signature for '+$pcNativeName)}
}
Write-Output 'Windows native components signed. Run native preflight before publishing.'
