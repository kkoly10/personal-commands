param([Parameter(Mandatory=$true)][string]$Source,[Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference='Stop'
$tokens=$null;$parseErrors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($Source,[ref]$tokens,[ref]$parseErrors)
if($parseErrors.Count){throw 'INSTALLER_SOURCE_PARSE_FAILED'}
$names=@('Held','SilentModeAllowed','SilentModeFailure','SilentUpdateGate')
$functions=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -in $names},$true))
if($functions.Count -ne 4){throw 'INSTALLER_MODE_FUNCTIONS_MISSING'}
. ([scriptblock]::Create(($functions|ForEach-Object {$_.Extent.Text}) -join [Environment]::NewLine))
$script:StateDir=$Root
$script:KillSwitchFile=Join-Path $Root 'KILL_SWITCH'
$script:remoteSeen=$false
New-Item -ItemType Directory -Path $Root -Force|Out-Null
$missing=SilentUpdateGate
[IO.File]::WriteAllText($KillSwitchFile,'owned synthetic stop')
$stoppedWithoutSelection=SilentUpdateGate
Remove-Item -LiteralPath $KillSwitchFile -Force
$record=Join-Path $Root 'full-control.json'
[IO.File]::WriteAllText($record,'{"version":1,"mode":"restricted","noticeVersion":1,"confirmedOnDevice":true,"updatedAt":"2026-10-26T00:00:00.000Z"}')
$restricted=SilentUpdateGate
[IO.File]::WriteAllText($record,'{"version":1,"mode":"full","noticeVersion":1,"confirmedOnDevice":true,"updatedAt":"2026-10-26T00:00:00.000Z"}')
$full=SilentUpdateGate
[IO.File]::WriteAllText($record,'malformed')
$malformed=SilentUpdateGate
@{missing=$missing;stoppedWithoutSelection=$stoppedWithoutSelection;restricted=$restricted;full=$full;malformed=$malformed}|ConvertTo-Json -Compress
