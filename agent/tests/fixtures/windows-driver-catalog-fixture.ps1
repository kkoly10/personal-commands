param([Parameter(Mandatory=$true)][string]$SourceRoot)
$ErrorActionPreference='Stop'
. (Join-Path $SourceRoot 'windows-signed-driver.ps1')
function Test-CatalogName([string]$InfText,[string]$Expected) {
 try{return (Get-DriverCatalogName $InfText) -ceq $Expected}catch{return $false}
}

$tpLink="[Version]`r`nSignature=`"`$Windows NT`"`r`nCatalogFile.NT = netrtwlanu6.cat`r`n[Manufacturer]`r`nVendor=Models,NTamd64"
$generic="[Version]`nCatalogFile=generic.cat`n[Models]`nDevice=Install,USB\VID_1234&PID_5678"
$all="[Version]`nCatalogFile=generic.cat`nCatalogFile.NT=nt.cat`nCatalogFile.NTamd64=amd64.cat`nCatalogFile.NTx86=x86.cat`n[Models]"
$ntAndGeneric="[Version]`nCatalogFile=generic.cat`nCatalogFile.NT=nt.cat`n[Models]"
$otherPlatform="[Version]`nCatalogFile.NTx86=x86.cat`n[Models]"
$commentOnly="[Version]`n;CatalogFile.NT = commented.cat`n[Models]"
$duplicate="[Version]`nCatalogFile.NT=one.cat`nCatalogFile.NT=two.cat`n[Models]"
$outsideSection="[Version]`nSignature=`"`$Windows NT`"`n[Models]`nCatalogFile.NT=outside.cat"
$splitVersion="[Version]`nSignature=`"`$Windows NT`"`n[Models]`nDevice=Install,USB\VID_1234&PID_5678`n[vErSiOn]`nCatalogFile.NT=split.cat`n[Strings]"
$splitPriority="[Version]`nCatalogFile=generic.cat`n[Models]`n[Version]`nCatalogFile.NTamd64=amd64.cat`n[Strings]"
$splitDuplicate="[Version]`nCatalogFile.NT=one.cat`n[Models]`n[Version]`nCatalogFile.NT=two.cat`n[Strings]"

$otherPlatformRejected=$false
try{Get-DriverCatalogName $otherPlatform | Out-Null}catch{$otherPlatformRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_CATALOG_MISSING'}
$commentRejected=$false
try{Get-DriverCatalogName $commentOnly | Out-Null}catch{$commentRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_CATALOG_MISSING'}
$duplicateRejected=$false
try{Get-DriverCatalogName $duplicate | Out-Null}catch{$duplicateRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_CATALOG_AMBIGUOUS'}
$outsideSectionRejected=$false
try{Get-DriverCatalogName $outsideSection | Out-Null}catch{$outsideSectionRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_CATALOG_MISSING'}
$splitDuplicateRejected=$false
try{Get-DriverCatalogName $splitDuplicate | Out-Null}catch{$splitDuplicateRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_CATALOG_AMBIGUOUS'}

[ordered]@{
 tpLinkNt=(Get-DriverCatalogName $tpLink) -ceq 'netrtwlanu6.cat'
 generic=(Get-DriverCatalogName $generic) -ceq 'generic.cat'
 amd64Precedence=(Get-DriverCatalogName $all) -ceq 'amd64.cat'
 ntPrecedence=(Get-DriverCatalogName $ntAndGeneric) -ceq 'nt.cat'
 otherPlatformRejected=$otherPlatformRejected
 commentRejected=$commentRejected
 duplicateRejected=$duplicateRejected
 outsideSectionRejected=$outsideSectionRejected
 splitVersion=(Test-CatalogName $splitVersion 'split.cat')
 splitPriority=(Test-CatalogName $splitPriority 'amd64.cat')
 splitDuplicateRejected=$splitDuplicateRejected
 driverInstalled=$false
 installedBrokerChanged=$false
} | ConvertTo-Json -Compress
