$ErrorActionPreference='Stop'
$repo=Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent
$agent=Join-Path $repo 'agent'
if(git -C $repo status --porcelain){throw 'Commit the source checkpoint before building an installer.'}
$output=Join-Path $repo 'cloud\connection\public\setup'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$stage=Join-Path $env:TEMP ('pc-package-'+[Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path "$stage\agent" -Force | Out-Null
try {
 foreach($item in @('src','native','scripts','protocol','package.json','package-lock.json')){Copy-Item -LiteralPath (Join-Path $agent $item) -Destination "$stage\agent" -Recurse}
 $version=(git -C $repo rev-parse --short=12 HEAD).Trim()
 $name="personal-commands-windows-$version.zip"
 Compress-Archive -LiteralPath "$stage\agent" -DestinationPath (Join-Path $output $name) -Force
 $manifest=@{version=$version;archive=$name;sha256=(Get-FileHash -LiteralPath (Join-Path $output $name) -Algorithm SHA256).Hash.ToLowerInvariant();platform='win32';architecture='x64';runtime='24.15.0'}
 [IO.File]::WriteAllText((Join-Path $output 'windows-release.json'),($manifest | ConvertTo-Json),(New-Object Text.UTF8Encoding($false)))
 Copy-Item -LiteralPath (Join-Path $repo 'cloud\connection\installer\Install.ps1') -Destination (Join-Path $output 'Install.ps1') -Force
 Write-Output "Windows installer package built: $name"
} finally {
 $resolvedStage=[IO.Path]::GetFullPath($stage)
 $expectedPrefix=[IO.Path]::GetFullPath($env:TEMP).TrimEnd('\')+'\pc-package-'
 if(-not $resolvedStage.StartsWith($expectedPrefix,[StringComparison]::OrdinalIgnoreCase)){throw 'Package cleanup target was outside its staging directory.'}
 Remove-Item -LiteralPath $resolvedStage -Recurse -Force
}
