param([Parameter(Mandatory=$true)][string]$WorkerFile,[Parameter(Mandatory=$true)][string]$OutputRoot)
$ErrorActionPreference='Stop'
# Exercise the real receipt writer against owned disposable files. No broker,
# driver or administrator task is started by this fixture.
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($WorkerFile,[ref]$tokens,[ref]$errors)
if(@($errors).Count -ne 0){throw 'WORKER_PARSE_FAILED'}
$definition=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Save-Result'},$true))
if($definition.Count -ne 1){throw 'RECEIPT_WRITER_MISSING'}
Invoke-Expression $definition[0].Extent.Text
function Is-Administrator{return $true}
function Write-TaskBytes([string]$Path,[byte[]]$Value){[IO.File]::WriteAllBytes($Path,$Value)}
$null=New-Item -ItemType Directory -Path $OutputRoot -Force
$TaskRoot=$OutputRoot;$protected=$false
$request=[pscustomobject]@{id=('a'*64);fingerprint=('b'*64);plan='signed_driver_install'}
$script:stepsCompleted=@()
Save-Result 'cancelled' 'OWNER_CONTROL_STOPPED'
$clean=ConvertFrom-Json ([IO.File]::ReadAllText((Join-Path $TaskRoot 'result.json')))
$script:stepsCompleted=@([ordered]@{index=0;command='windows.driver_update';exitCode=-1;attempted=$true;driverUpdateAccepted=$false;readbackState='unconfirmed'})
Save-Result 'cancelled' 'OWNER_CONTROL_STOPPED'
$attempted=ConvertFrom-Json ([IO.File]::ReadAllText((Join-Path $TaskRoot 'result.json')))
$source=[IO.File]::ReadAllText($WorkerFile)
$provisional=$source.IndexOf("`$script:stepsCompleted+=@(`$record);Save-Result 'running'")
$launch=$source.IndexOf('$child=Start-Process -FilePath $processHost')
[ordered]@{cleanPrelaunchHasNoAttempt=(@($clean.steps).Count -eq 0 -and $null -eq $clean.effectOutcome);attemptedCancellationUnconfirmed=($attempted.effectOutcome -eq 'unconfirmed' -and @($attempted.steps).Count -eq 1 -and $attempted.steps[0].attempted -eq $true -and $attempted.steps[0].exitCode -eq -1);provisionalBeforeProcessLaunch=($provisional -ge 0 -and $launch -gt $provisional);driverInstalled=$false;protectedBrokerChanged=$false} | ConvertTo-Json -Compress
