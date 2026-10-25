param([Parameter(Mandatory=$true)][string]$Source,[Parameter(Mandatory=$true)][string]$OutputRoot,[ValidateSet('Write','Read')][string]$Mode='Write')
$ErrorActionPreference='Stop'
$env:PSModulePath=Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell\v1.0\Modules'
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($Source,[ref]$tokens,[ref]$errors)
if(@($errors).Count){throw 'STATUS_SOURCE_PARSE_FAILED'}
$save=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq 'Save'},$true))
if($save.Count -ne 1){throw 'STATUS_SOURCE_FUNCTION_AMBIGUOUS'}
. ([ScriptBlock]::Create($save[0].Extent.Text))
$statusPath=Join-Path $OutputRoot 'status.json'
$OperationKey='a'*64;$taskName='owned-status-fixture'
if($Mode -eq 'Write'){
 Save 'queued'
 [IO.File]::WriteAllText((Join-Path $OutputRoot 'ready'),'ready')
 for($i=0;$i -lt 500 -and -not(Test-Path -LiteralPath (Join-Path $OutputRoot 'reader-ready'));$i++){Start-Sleep -Milliseconds 10}
 if(-not(Test-Path -LiteralPath (Join-Path $OutputRoot 'reader-ready'))){throw 'READER_DID_NOT_START'}
 for($i=0;$i -lt 1000;$i++){Save 'running' '' ($i+1)}
 Save 'exited' '' 1000 0
 [IO.File]::WriteAllText((Join-Path $OutputRoot 'writer-done'),'done')
 [ordered]@{updates=1000;done=$true}|ConvertTo-Json -Compress
}else{
 $reader=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq 'Read-Status'},$true))
 if($reader.Count -eq 1){. ([ScriptBlock]::Create($reader[0].Extent.Text))}elseif($reader.Count -eq 0){
  # The frozen original has its consumer inline; execute that exact legacy
  # operation for the red control, without injecting filesystem delays.
  function Read-Status {Get-Content -LiteralPath $statusPath -Raw -Encoding UTF8|ConvertFrom-Json}
 }else{throw 'STATUS_READER_AMBIGUOUS'}
 [IO.File]::WriteAllText((Join-Path $OutputRoot 'reader-ready'),'ready')
 $reads=0;$running=0;$deadline=[DateTime]::UtcNow.AddSeconds(30)
 while(-not(Test-Path -LiteralPath (Join-Path $OutputRoot 'writer-done'))){
  if([DateTime]::UtcNow -gt $deadline){throw 'STATUS_READER_TIMEOUT'}
  $value=Read-Status
  if($value.schemaVersion -ne 1 -or $value.operationKey -cne $OperationKey -or $value.phase -notin @('queued','running','exited')){throw 'STATUS_READER_INVALID'}
  if($value.phase -eq 'running'){$running++};$reads++
 }
 if((Read-Status).phase -cne 'exited' -or $running -eq 0){throw 'STATUS_FINAL_READBACK_FAILED'}
 [ordered]@{reads=$reads;runningObserved=$true;finalPhase='exited';productionReader=($reader.Count -eq 1)}|ConvertTo-Json -Compress
}
