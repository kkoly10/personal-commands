# Read-only syntax/token inspection. Never invoke, compile or dot-source input.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
try {
  $inputText = [Console]::In.ReadToEnd()
  if ($inputText.Length -gt 400000) { throw 'ANALYSIS_INPUT_LIMIT' }
  $request = ConvertFrom-Json -InputObject $inputText
  $text = [string]$request.command
  if ($text.Length -gt 65536) { throw 'ANALYSIS_INPUT_LIMIT' }
  $tokens = $null; $errors = $null
  $ast = [System.Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errors)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $digest = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text)))).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
  $commands = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.CommandAst] }, $true))
  if ($commands.Count -gt 512) { throw 'ANALYSIS_COMMAND_LIMIT' }
  $opaque = $false
  $rows = @()
  foreach ($command in $commands) {
    $name = $command.GetCommandName()
    if ([string]::IsNullOrEmpty($name) -or $command.InvocationOperator -eq [System.Management.Automation.Language.TokenKind]::Dot) { $opaque = $true }
    $arguments = @()
    foreach ($element in @($command.CommandElements | Select-Object -Skip 1)) {
      if ($element -is [System.Management.Automation.Language.StringConstantExpressionAst]) { $arguments += [string]$element.Value }
      elseif ($element -is [System.Management.Automation.Language.CommandParameterAst]) { $arguments += ('-' + $element.ParameterName) }
      elseif ($element -is [System.Management.Automation.Language.ConstantExpressionAst]) { $arguments += [string]$element.Value }
      else { $arguments += $null }
    }
    $rows += [ordered]@{name=$name; arguments=@($arguments)}
  }
  # Reflection/evaluation/process launching can turn strings back into code.
  # Such scripts retain the conservative legacy result, never a data-only exemption.
  $members = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true))
  foreach ($member in $members) {
    $memberName = $member.Member.Extent.Text.Trim("'", '"')
    if ($memberName -match '^(Invoke|InvokeReturnAsIs|InvokeScript|Create|Start|ShellExecute|Execute|CompileAssemblyFromSource|AddScript)$') { $opaque = $true }
  }
  if (@($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true)).Count -gt 0) { $opaque = $true }
  $requiresElevation = $null -ne $ast.ScriptRequirements -and $ast.ScriptRequirements.IsElevationRequired
  [ordered]@{version=1; sourceSha256=$digest; parsed=(@($errors).Count -eq 0); opaque=$opaque; requiresElevation=[bool]$requiresElevation; commands=@($rows)} | ConvertTo-Json -Depth 8 -Compress
} catch {
  [Console]::Out.Write('{"version":1,"parsed":false,"opaque":true,"commands":[]}')
  exit 0
}
