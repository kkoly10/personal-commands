param([ValidateSet('DesktopAgent','ProcessHost','UtilityAgent','MeshKvmHost')][string[]]$Components=@('DesktopAgent','ProcessHost','UtilityAgent','MeshKvmHost'))
$ErrorActionPreference='Stop'
$agentRoot=Split-Path $PSScriptRoot -Parent
$framework=Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319'
$output=Join-Path $agentRoot 'bin\windows'
New-Item -ItemType Directory -Path $output -Force | Out-Null
function Invoke-NativeCompiler([string[]]$Arguments,[string]$Failure) {
 # PowerShell's LASTEXITCODE can be absent in a hosted execution context even
 # after csc.exe wrote its output. Capture the actual child process exit code.
 # Start-Process joins ArgumentList, so quote each complete argument that has
 # whitespace; all source/output paths end in a filename, never a backslash.
 $quoted=@($Arguments | ForEach-Object {
  if($_.Contains('"')){throw 'Windows compiler argument contains a quote.'}
  if($_ -match '\s'){ '"'+$_+'"' }else{$_}
 })
 $child=Start-Process -FilePath (Join-Path $framework 'csc.exe') -ArgumentList $quoted -Wait -PassThru -WindowStyle Hidden
 if($child.ExitCode -ne 0){throw ($Failure+' (exit '+$child.ExitCode+').')}
}
$references=@('System.dll','System.Core.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll',"$framework\WPF\UIAutomationClient.dll","$framework\WPF\UIAutomationTypes.dll","$framework\WPF\WindowsBase.dll")
$compileArgs=@('/nologo','/target:exe','/platform:x64',"/out:$output\DesktopAgent.exe")+($references | ForEach-Object { '/reference:'+$_ })+@("$agentRoot\native\windows\DesktopAgent.cs")
if($Components -contains 'DesktopAgent'){
 Invoke-NativeCompiler $compileArgs 'Windows provider compilation failed'
}
if($Components -contains 'ProcessHost'){
 Invoke-NativeCompiler @('/nologo','/target:exe','/platform:x64',"/out:$output\ProcessHost.exe",'/reference:System.dll','/reference:System.Core.dll','/reference:System.Web.Extensions.dll',"$agentRoot\native\windows\ProcessHost.cs") 'Windows process host compilation failed'
}
if($Components -contains 'MeshKvmHost'){
 Invoke-NativeCompiler @('/nologo','/target:winexe','/define:MESH_KVM_TASK_HOST','/platform:x64',"/out:$output\MeshKvmHost.exe",'/reference:System.dll','/reference:System.Core.dll','/reference:System.Web.Extensions.dll',"$agentRoot\native\windows\ProcessHost.cs") 'Windows Mesh task host compilation failed'
}
if($Components -contains 'UtilityAgent'){
 Invoke-NativeCompiler @('/nologo','/target:exe','/platform:x64',"/out:$output\UtilityAgent.exe",'/reference:System.dll','/reference:System.Core.dll','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll',"$agentRoot\native\windows\UtilityAgent.cs") 'Windows utility provider compilation failed'
}
Write-Output 'Windows native provider built.'
