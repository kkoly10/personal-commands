param([string]$DependencyRoot=(Join-Path $env:USERPROFILE 'PersonalCommands\dependencies'),[string]$StateDir=(Join-Path $env:USERPROFILE '.personal-commands-device\runtime'))
$ErrorActionPreference='Stop'
$version='3.13.16'
$root=Join-Path $DependencyRoot ('documents-python-'+$version)
$python=Join-Path $root 'tools\python.exe'
if(-not (Test-Path -LiteralPath $python)){
 if(Test-Path -LiteralPath $root){throw 'DOCUMENT_DEPENDENCY_PARTIAL_REQUIRES_INSPECTION'}
 New-Item -ItemType Directory -Path $DependencyRoot -Force | Out-Null
 $zip=Join-Path $DependencyRoot ('python-'+$version+'.zip')
 if(Test-Path -LiteralPath $zip){throw 'DOCUMENT_DOWNLOAD_COLLISION'}
 Invoke-WebRequest -UseBasicParsing -Uri ('https://api.nuget.org/v3-flatcontainer/python/'+$version+'/python.'+$version+'.nupkg') -OutFile $zip
 # NuGet's independently published packageContentHash, retained in the private
 # acceptance evidence. No PATH changes, privileged install or credential use.
 $expected='TGEhuRTpWtRifDR4r/GEhmg/cGMqtwB4kOCkt1QhXnCmdDE3Dict3iLJI1xrsNSRbXGyCwLEhe6qa5Rd2s376w=='
 $h=[Security.Cryptography.SHA512]::Create();try{$actual=[Convert]::ToBase64String($h.ComputeHash([IO.File]::ReadAllBytes($zip)))}finally{$h.Dispose()}
 if($actual -ne $expected){throw 'DOCUMENT_PYTHON_DOWNLOAD_HASH_MISMATCH'}
 Expand-Archive -LiteralPath $zip -DestinationPath $root
 $signature=Get-AuthenticodeSignature -LiteralPath $python
 if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Python Software Foundation'){throw 'DOCUMENT_PYTHON_SIGNATURE_INVALID'}
}
& $python -m pip install --disable-pip-version-check -r (Join-Path $PSScriptRoot 'documents-requirements.txt') --report (Join-Path $root ('pip-report-'+[Guid]::NewGuid().ToString()+'.json'))
if($LASTEXITCODE -ne 0){throw 'DOCUMENT_DEPENDENCY_INSTALL_FAILED'}
$renderer=Join-Path $env:ProgramFiles 'Microsoft Office\root\Office16\WINWORD.EXE'
if(-not (Test-Path -LiteralPath $renderer) -or -not (Test-Path -LiteralPath (Join-Path (Split-Path $renderer -Parent) 'EXCEL.EXE'))){throw 'MICROSOFT_OFFICE_NOT_INSTALLED'}
& node (Join-Path $PSScriptRoot 'configure-document-backends.mjs') $StateDir $python $renderer microsoft
if($LASTEXITCODE -ne 0){throw 'DOCUMENT_BACKEND_CONFIGURATION_FAILED'}
@{ok=$true;python=$python;rendererKind='microsoft';systemPathChanged=$false;permissionChanges=$false}|ConvertTo-Json -Compress
