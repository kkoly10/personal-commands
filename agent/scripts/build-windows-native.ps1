$ErrorActionPreference='Stop'
$agentRoot=Split-Path $PSScriptRoot -Parent
$framework=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
$output=Join-Path $agentRoot 'bin\windows'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$references=@('System.dll','System.Core.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll',"$framework\WPF\UIAutomationClient.dll","$framework\WPF\UIAutomationTypes.dll","$framework\WPF\WindowsBase.dll")
$compileArgs=@('/nologo','/target:exe','/platform:x64',"/out:$output\DesktopAgent.exe")+($references | ForEach-Object { '/reference:'+$_ })+@("$agentRoot\native\windows\DesktopAgent.cs")
& "$framework\csc.exe" @compileArgs
if($LASTEXITCODE -ne 0){throw 'Windows provider compilation failed.'}
& "$framework\csc.exe" /nologo /target:exe /platform:x64 "/out:$output\ProcessHost.exe" /reference:System.dll /reference:System.Core.dll /reference:System.Web.Extensions.dll "$agentRoot\native\windows\ProcessHost.cs"
if($LASTEXITCODE -ne 0){throw 'Windows process host compilation failed.'}
Write-Output 'Windows native provider built.'
