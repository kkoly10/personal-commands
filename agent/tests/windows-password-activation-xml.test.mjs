import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const script=String.raw`param([string]$ActivatorSource)
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($ActivatorSource,[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'Activator parse failed.'}
foreach($name in @('Set-PcPasswordTaskEnabled','Get-PcPasswordTaskIdentity','Test-PcPasswordTaskXmlEqual')){
 $definitions=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $name},$true))
 if($definitions.Count -ne 1){throw 'Expected exactly one production XML helper.'}
 . ([ScriptBlock]::Create($definitions[0].Extent.Text))
}
$checks=New-Object 'Collections.Generic.List[string]'
function Check([bool]$Value,[string]$Label){if(-not $Value){throw ('Check failed: '+$Label)};$checks.Add($Label)}
$base='<Task xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><Principals><Principal><UserId>owned</UserId><LogonType>InteractiveToken</LogonType></Principal></Principals><Settings><ExecutionTimeLimit>PT10M</ExecutionTimeLimit><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy></Settings><Triggers/><Actions><Exec><Command>owned.exe</Command><Arguments>fixed</Arguments></Exec></Actions></Task>'
$explicit=$base.Replace('</Settings>','<Enabled>true</Enabled></Settings>')
Check (Test-PcPasswordTaskXmlEqual $base $explicit) 'missing Enabled is the task default true'
$disabled=[xml]$base;Set-PcPasswordTaskEnabled $disabled $false
Check ($disabled.Task.Settings.Enabled -ceq 'false') 'setter inserts absent Enabled in task namespace'
Check ($disabled.Task.Settings.SelectSingleNode('*[local-name()="Enabled"]').NamespaceURI -ceq $disabled.DocumentElement.NamespaceURI) 'inserted Enabled namespace is exact'
Check (-not (Test-PcPasswordTaskXmlEqual $base $disabled.OuterXml)) 'disabled is distinct from omitted default'
$moved=$disabled.OuterXml.Replace('<Enabled>false</Enabled>','').Replace('<Settings>','<Settings><Enabled>false</Enabled>')
Check (Test-PcPasswordTaskXmlEqual $disabled.OuterXml $moved) 'only Enabled position may differ'
Set-PcPasswordTaskEnabled $disabled $true
Check (Test-PcPasswordTaskXmlEqual $base $disabled.OuterXml) 'setter restores true without changing other fields'
foreach($mutation in @(
 @('owned.exe','foreign.exe','command drift'),@('<Arguments>fixed</Arguments>','<Arguments>different</Arguments>','argument drift'),
 @('<Triggers />','<Triggers><LogonTrigger/></Triggers>','trigger drift'),@('<Triggers/>','<Triggers><LogonTrigger/></Triggers>','compact trigger drift'),
 @('<UserId>owned</UserId>','<UserId>other</UserId>','principal drift'),@('PT10M','PT11M','other setting drift')
)) {if($base.Contains($mutation[0])){Check (-not (Test-PcPasswordTaskXmlEqual $base $base.Replace($mutation[0],$mutation[1]))) $mutation[2]}}
foreach($invalid in @('<Enabled>invalid</Enabled>','<Enabled>1</Enabled>','<Enabled>true</Enabled><Enabled>false</Enabled>','<Enabled xmlns="urn:foreign">true</Enabled>','<Enabled extra="hide">true</Enabled>','<Enabled><value>true</value></Enabled>','<Enabled><![CDATA[true]]></Enabled>')){
 $bad=[xml]$base.Replace('</Settings>',$invalid+'</Settings>');$readRejected=$false;$writeRejected=$false
 try{[void](Get-PcPasswordTaskIdentity $bad)}catch{$readRejected=$true}
 try{Set-PcPasswordTaskEnabled $bad $false}catch{$writeRejected=$true}
 Check ($readRejected -and $writeRejected) ('malformed Enabled rejected: '+$invalid)
}
$taskName='PersonalCommands.PasswordXmlTest.'+[Guid]::NewGuid().ToString('N');$created=$false
$ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments='-NoLogo -NoProfile -NonInteractive -Command "exit 0"'
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
try{
 $principal=New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::FromMinutes(10)) -MultipleInstances IgnoreNew
 Register-ScheduledTask -TaskName $taskName -Action (New-ScheduledTaskAction -Execute $ps -Argument $arguments) -Principal $principal -Settings $settings|Out-Null;$created=$true
 $original=Export-ScheduledTask -TaskName $taskName
 $omitted=[xml]$original;$node=$omitted.Task.Settings.SelectSingleNode('*[local-name()="Enabled"]');if($node){[void]$node.ParentNode.RemoveChild($node)}
 $oldSetterRejected=$false;try{$omitted.Task.Settings.Enabled='false'}catch{$oldSetterRejected=$true}
 Check $oldSetterRejected 'reproduces original missing-property failure before mutation'
 $expectedDisabled=[xml]$omitted.OuterXml;Set-PcPasswordTaskEnabled $expectedDisabled $false
 Disable-ScheduledTask -TaskName $taskName|Out-Null
 Check (Test-PcPasswordTaskXmlEqual $expectedDisabled.OuterXml (Export-ScheduledTask -TaskName $taskName)) 'actual Disable export matches only-Enabled comparison'
 Enable-ScheduledTask -TaskName $taskName|Out-Null
 Check (Test-PcPasswordTaskXmlEqual $omitted.OuterXml (Export-ScheduledTask -TaskName $taskName)) 'actual Enable export matches omitted true default'
 Register-ScheduledTask -TaskName $taskName -Xml $expectedDisabled.OuterXml -Force|Out-Null
 Check (-not (Get-ScheduledTask -TaskName $taskName).Settings.Enabled) 'registering inserted Enabled false stays disconnected'
 Check (Test-PcPasswordTaskXmlEqual $expectedDisabled.OuterXml (Export-ScheduledTask -TaskName $taskName)) 'registered disabled DOM preserves all other task XML'
 $restored=[xml]$expectedDisabled.OuterXml;Set-PcPasswordTaskEnabled $restored $true
 Register-ScheduledTask -TaskName $taskName -Xml $restored.OuterXml -Force|Out-Null
 Check ((Get-ScheduledTask -TaskName $taskName).Settings.Enabled -and (Test-PcPasswordTaskXmlEqual $omitted.OuterXml (Export-ScheduledTask -TaskName $taskName))) 'restore enabled DOM roundtrip'
}finally{
 if($created){
  $owned=Get-ScheduledTask -TaskName $taskName;$ownedXml=[xml](Export-ScheduledTask -TaskName $taskName)
  if(@($owned.Actions).Count -ne 1 -or $owned.Actions[0].Execute -ine $ps -or $owned.Actions[0].Arguments -cne $arguments -or $ownedXml.SelectNodes('/*[local-name()="Task"]/*[local-name()="Triggers"]/*').Count -ne 0 -or $ownedXml.Task.Principals.Principal.UserId -cne $sid -or [string]$owned.State -eq 'Running'){throw 'Owned test task changed; cleanup refused.'}
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
 }
}
Check (-not (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) 'owned disposable task removed'
@{ok=$true;checks=$checks.ToArray();scheduledTaskStarted=$false;productionTaskModified=$false;ownedTaskRemoved=$true}|ConvertTo-Json -Depth 4 -Compress
`;

test('password activator handles actual Task Scheduler Enabled defaults while rejecting other definition drift',{skip:process.platform!=='win32',timeout:60000},async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-password-task-xml-'));
 t.after(()=>fs.rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const fixture=path.join(directory,'task-xml.ps1');await fs.writeFile(fixture,script);
 const source=fileURLToPath(new URL('../scripts/activate-windows-password-input.ps1',import.meta.url));
 const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const result=spawnSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-ActivatorSource',source],{encoding:'utf8',windowsHide:true,timeout:55000});
 assert.ifError(result.error);assert.equal(result.status,0,result.stderr);
 const receipt=JSON.parse(result.stdout.trim().replace(/^\uFEFF/,''));
 assert.equal(receipt.ok,true);assert.equal(receipt.scheduledTaskStarted,false);assert.equal(receipt.productionTaskModified,false);assert.equal(receipt.ownedTaskRemoved,true);
 assert(receipt.checks.length>=20);console.log(JSON.stringify({taskXmlQualification:receipt}));
});
