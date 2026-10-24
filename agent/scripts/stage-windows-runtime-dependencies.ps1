function Set-PcRuntimeDependencies {
 param([Parameter(Mandatory=$true)][string]$PreviousRoot,[Parameter(Mandatory=$true)][string]$CandidateRoot,[Parameter(Mandatory=$true)][string]$NodePath,[switch]$InstallDependencies)
 $pcHasher=[Security.Cryptography.SHA256]::Create()
 try{
  $pcOldHash=[Convert]::ToBase64String($pcHasher.ComputeHash([IO.File]::ReadAllBytes((Join-Path $PreviousRoot 'package-lock.json'))))
  $pcNewHash=[Convert]::ToBase64String($pcHasher.ComputeHash([IO.File]::ReadAllBytes((Join-Path $CandidateRoot 'package-lock.json'))))
 }finally{$pcHasher.Dispose()}
 $pcChanged=$pcOldHash -ne $pcNewHash
 if($pcChanged){
  if(-not $InstallDependencies){throw 'Runtime dependencies changed. Stage the locked dependencies with -InstallDependencies before activation.'}
  $pcNpm=Join-Path (Split-Path $NodePath -Parent) 'node_modules\npm\bin\npm-cli.js'
  if(-not (Test-Path -LiteralPath $pcNpm -PathType Leaf)){throw 'The installed Node runtime has no recognized npm CLI. The existing installation is still active.'}
  # Never run lifecycle scripts or mutate the old release. npm ci verifies the
  # committed lockfile in the separate candidate before any service switch.
  & $NodePath $pcNpm ci --ignore-scripts --no-audit --no-fund --prefix $CandidateRoot
  if($LASTEXITCODE -ne 0){throw 'The candidate locked dependencies could not be installed. The existing installation is still active.'}
 }else{
  Copy-Item -LiteralPath (Join-Path $PreviousRoot 'node_modules') -Destination $CandidateRoot -Recurse
 }
}
