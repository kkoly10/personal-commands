param([string]$ConnectionFile=(Join-Path $PSScriptRoot 'connection.pcdevice'))
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12
try {
 $connection=Get-Content -LiteralPath $ConnectionFile -Raw | ConvertFrom-Json
 $service=[Uri]$connection.url
 if($service.Scheme -ne 'https' -or $service.UserInfo){throw 'Invalid connection address.'}
 $root=Join-Path $env:USERPROFILE 'PersonalCommands'
 $stage=Join-Path $root ('staging\'+[Guid]::NewGuid().ToString())
 New-Item -ItemType Directory -Path $stage -Force | Out-Null
 Write-Host 'Preparing Personal Commands for this Windows computer...'
 $runtime=Join-Path $root 'runtime\node-v24.15.0-win-x64'
 if(-not (Test-Path -LiteralPath "$runtime\node.exe")) {
  Write-Host 'Downloading the supported runtime...'
  $zip=Join-Path $stage 'runtime.zip'
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri 'https://nodejs.org/dist/v24.15.0/node-v24.15.0-win-x64.zip' -OutFile $zip
  if((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne 'cc5149eabd53779ce1e7bdc5401643622d0c7e6800ade18928a767e940bb0e62'){throw 'The runtime download was incomplete. Run setup again.'}
  Write-Host 'Installing the runtime...'
  Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $root 'runtime') -Force
 }
 $env:Path="$runtime;"+$env:Path
 $manifestText=(Invoke-WebRequest -UseBasicParsing -TimeoutSec 30 -Uri ($service.GetLeftPart('Authority')+'/setup/windows-release.json')).Content
 $manifest=$manifestText.TrimStart([char]0xFEFF) | ConvertFrom-Json
 if($manifest.version -notmatch '^[a-f0-9]{12}$' -or $manifest.archive -ne ('personal-commands-windows-'+$manifest.version+'.zip') -or $manifest.sha256 -notmatch '^[a-f0-9]{64}$'){throw 'The application release information is incomplete. Try setup again later.'}
 $archive=Join-Path $stage 'agent.zip'
 Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri ($service.GetLeftPart('Authority')+'/setup/'+$manifest.archive) -OutFile $archive
 if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $manifest.sha256){throw 'The application download was incomplete. Run setup again.'}
 Expand-Archive -LiteralPath $archive -DestinationPath $stage
 Write-Host 'Connecting this computer...'
 & "$runtime\node.exe" (Join-Path $stage 'agent\scripts\enroll-cloud-device.mjs') $ConnectionFile
 if($LASTEXITCODE -ne 0){throw 'Enrollment did not complete. Check the connection file and run setup again.'}
 $release=Join-Path $root ('releases\'+$manifest.version+'-'+[DateTime]::UtcNow.ToString('yyyyMMddHHmmss')+'\agent')
 & (Join-Path $stage 'agent\scripts\install-windows-device.ps1') -InstallRoot $release
 $status=Get-Content -LiteralPath (Join-Path $env:USERPROFILE '.personal-commands-device\connection-status.json') -Raw | ConvertFrom-Json
 if($status.status -eq 'connected'){Write-Host 'Connected. Open Personal Commands from your Desktop to view the connection.' -ForegroundColor Green}else{Write-Host 'Installed and waiting for a connection. Open Personal Commands from your Desktop for status.'}
} catch { Write-Host ('Setup could not finish: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }
