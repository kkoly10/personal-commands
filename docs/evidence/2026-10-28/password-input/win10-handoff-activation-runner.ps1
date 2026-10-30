param(
 [Parameter(Mandatory=$true)][string]$PlanFile,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedPlanSha256,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedRunnerSha256
)
$ErrorActionPreference='Stop'
function Assert-Bound([string]$Path,[string]$Hash){
 if(-not [IO.Path]::IsPathRooted($Path) -or $Hash -cnotmatch '^[a-f0-9]{64}$'){throw 'OPERATION_BINDING_INVALID'}
 $file=Get-Item -LiteralPath $Path -Force
 if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -cne $Hash){throw 'OPERATION_BOUND_BYTES_CHANGED'}
}
Assert-Bound $PSCommandPath $ExpectedRunnerSha256
Assert-Bound $PlanFile $ExpectedPlanSha256
if((Get-Item -LiteralPath $PlanFile).Length -gt 16384){throw 'OPERATION_PLAN_INVALID'}
$plan=Get-Content -LiteralPath $PlanFile -Raw -Encoding UTF8|ConvertFrom-Json
if($plan.schemaVersion -ne 1 -or $plan.kind -cne 'windows-password-activation' -or $plan.sourceCommit -cnotmatch '^[a-f0-9]{40}$' -or $plan.operationId -cnotmatch '^[a-f0-9]{64}$' -or $plan.timeoutSeconds -isnot [int] -or $plan.timeoutSeconds -lt 1 -or $plan.timeoutSeconds -gt 540){throw 'OPERATION_PLAN_INVALID'}
foreach($path in @($plan.sourceRoot,$plan.previousRoot,$plan.candidateRoot,$plan.receiptDirectory,$plan.controlStateDir,$plan.deviceStateDir,$plan.killSwitchFile)) {if(-not [IO.Path]::IsPathRooted([string]$path)){throw 'OPERATION_PLAN_INVALID'}}
if([IO.Path]::GetFullPath($plan.activatorPath) -cne [IO.Path]::GetFullPath((Join-Path $plan.sourceRoot 'agent\scripts\activate-windows-password-input.ps1')) -or [IO.Path]::GetFullPath($plan.jobScript) -cne [IO.Path]::GetFullPath((Join-Path $plan.sourceRoot 'agent\native\windows\process-job.ps1'))){throw 'OPERATION_SOURCE_PATH_INVALID'}
# These exact committed activator/helper bytes are unchanged by the stager-only repair.
if($plan.activatorSha256 -cne '207e49e4733a6a1b1b8e274282bb40c2cb91e9dfbbd99680f52cd76903db085d' -or $plan.jobSha256 -cne '40b35ca7bb63a335ae56d2f48756b4e94f72f2ba758439e85fccf1ee3802edf0'){throw 'OPERATION_COMMITTED_SOURCE_INVALID'}
foreach($pair in @(@($plan.monitorScript,$plan.monitorSha256),@($plan.bridgeScript,$plan.bridgeSha256),@($plan.activatorPath,$plan.activatorSha256),@($plan.jobScript,$plan.jobSha256),@($plan.nodePath,$plan.nodeSha256),@($plan.powershellPath,$plan.powershellSha256))){Assert-Bound $pair[0] $pair[1]}
$expectedPowerShell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if([IO.Path]::GetFullPath($plan.powershellPath) -ine [IO.Path]::GetFullPath($expectedPowerShell)){throw 'OPERATION_POWERSHELL_INVALID'}
$signature=Get-AuthenticodeSignature -LiteralPath $plan.powershellPath
if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|,\s*)O=Microsoft Corporation(,|$)'){throw 'OPERATION_MICROSOFT_POWERSHELL_REQUIRED'}
foreach($runtime in @($plan.previousRoot,$plan.candidateRoot)){foreach($external in @($PSScriptRoot,[IO.Path]::GetDirectoryName($PlanFile),$plan.receiptDirectory)){if([IO.Path]::GetFullPath($external).TrimEnd('\').StartsWith([IO.Path]::GetFullPath($runtime).TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFullPath($external).TrimEnd('\') -ieq [IO.Path]::GetFullPath($runtime).TrimEnd('\')){throw 'OPERATION_EXTERNAL_PATH_REQUIRED'}}}
. $plan.monitorScript
Invoke-PcActivationMonitor $plan $PlanFile $ExpectedPlanSha256
