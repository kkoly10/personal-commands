param([ValidateSet('DesktopAgent','ProcessHost','UtilityAgent','MeshKvmHost')][string[]]$Components=@('DesktopAgent','ProcessHost','UtilityAgent','MeshKvmHost'))
$ErrorActionPreference='Stop'
$agentRoot=Split-Path $PSScriptRoot -Parent
$framework=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
$output=Join-Path $agentRoot 'bin\windows'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$references=@('System.dll','System.Core.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll',"$framework\WPF\UIAutomationClient.dll","$framework\WPF\UIAutomationTypes.dll","$framework\WPF\WindowsBase.dll")
$compileArgs=@('/nologo','/target:exe','/platform:x64',"/out:$output\DesktopAgent.exe")+($references | ForEach-Object { '/reference:'+$_ })+@("$agentRoot\native\windows\DesktopAgent.cs")
if($Components -contains 'DesktopAgent'){
 & "$framework\csc.exe" @compileArgs
 if($LASTEXITCODE -ne 0){throw 'Windows provider compilation failed.'}
}
if($Components -contains 'ProcessHost'){
 & "$framework\csc.exe" /nologo /target:exe /platform:x64 "/out:$output\ProcessHost.exe" /reference:System.dll /reference:System.Core.dll /reference:System.Web.Extensions.dll "$agentRoot\native\windows\ProcessHost.cs"
 if($LASTEXITCODE -ne 0){throw 'Windows process host compilation failed.'}
}
if($Components -contains 'MeshKvmHost'){
 & "$framework\csc.exe" /nologo /target:winexe /define:MESH_KVM_TASK_HOST /platform:x64 "/out:$output\MeshKvmHost.exe" /reference:System.dll /reference:System.Core.dll /reference:System.Web.Extensions.dll "$agentRoot\native\windows\ProcessHost.cs"
 if($LASTEXITCODE -ne 0){throw 'Windows Mesh task host compilation failed.'}
}
if($Components -contains 'UtilityAgent'){
 & "$framework\csc.exe" /nologo /target:exe /platform:x64 "/out:$output\UtilityAgent.exe" /reference:System.dll /reference:System.Core.dll /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "$agentRoot\native\windows\UtilityAgent.cs"
 if($LASTEXITCODE -ne 0){throw 'Windows utility provider compilation failed.'}
}
Write-Output 'Windows native provider built.'
