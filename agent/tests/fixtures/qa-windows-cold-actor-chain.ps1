$ErrorActionPreference='Stop'
$system=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
$self=[Diagnostics.Process]::GetCurrentProcess()
function Row([int]$Id){return Get-CimInstance Win32_Process -Filter ('ProcessId='+$Id) -ErrorAction Stop}
$innerRow=Row $PID;$hostActor=[Diagnostics.Process]::GetProcessById([int]$innerRow.ParentProcessId)
$hostRow=Row $hostActor.Id;$helper=[Diagnostics.Process]::GetProcessById([int]$hostRow.ParentProcessId)
$helperRow=Row $helper.Id;$broker=[Diagnostics.Process]::GetProcessById([int]$helperRow.ParentProcessId)
$helperPattern=' -TaskRoot "(?<root>[^"\r\n]+)" -RequestSha256 (?<hash>[a-f0-9]{64})$'
$match=[regex]::Match(([string]$helperRow.CommandLine).TrimEnd(),$helperPattern)
$root=if($match.Success){$match.Groups['root'].Value}else{''}
$requestPath=if($root){Join-Path $root 'request.json'}else{''}
$request=if($root){ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($requestPath))}else{$null}
$hash=if($root){(Get-FileHash -LiteralPath $requestPath -Algorithm SHA256).Hash.ToLowerInvariant()}else{''}
$expectedInner='"'+$system+'" "-NoLogo" "-NoProfile" "-NonInteractive" "-File" "'+$PSCommandPath+'"'
$expectedHostTail=if($root){' --request-file "'+(Join-Path $root 'process.request.json')+'"'}else{''}
$owner=[Security.Principal.WindowsIdentity]::GetCurrent()
@{
 high=([Security.Principal.WindowsPrincipal]$owner).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
 innerExpected=(([string]$innerRow.CommandLine).TrimEnd().Equals($expectedInner,[StringComparison]::OrdinalIgnoreCase))
 hostTailExpected=($root -and ([string]$hostRow.CommandLine).TrimEnd().EndsWith($expectedHostTail,[StringComparison]::OrdinalIgnoreCase))
 helperTailExpected=($match.Success -and $hash -ceq $match.Groups['hash'].Value)
 brokerGenerationExpected=($null -ne $request -and $broker.Id -eq [int]$request.brokerPid -and $broker.StartTime.ToUniversalTime().Ticks.ToString() -ceq [string]$request.brokerStartTicks)
 innerSession=$self.SessionId
 hostSession=$hostActor.SessionId
 helperSession=$helper.SessionId
 brokerSession=$broker.SessionId
 innerName=[string]$innerRow.Name
 hostName=[string]$hostRow.Name
 helperName=[string]$helperRow.Name
 brokerName=[string](Row $broker.Id).Name
}|ConvertTo-Json -Compress
