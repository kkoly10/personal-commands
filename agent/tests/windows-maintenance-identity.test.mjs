import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const agent=fileURLToPath(new URL('../',import.meta.url));
const source=await fs.readFile(path.join(agent,'src/platform/windows-maintenance-readiness.ps1'),'utf8');
const updater=await fs.readFile(path.join(agent,'scripts/update-windows-maintenance.ps1'),'utf8');
test('task identity verifier uses OS SID resolution, not account-display equality',()=>{
 assert.match(source,/function Resolve-MaintenanceAccountSid\(/);
 assert.match(source,/\.Translate\(\[Security\.Principal\.SecurityIdentifier\]\)/);
 assert.match(source,/function Assert-MaintenanceTaskDefinition\(/);
});
test('normal and interrupted update paths share identity verifier',()=>{
 assert.equal((updater.match(/Assert-MaintenanceTaskDefinition -Definition /g)||[]).length,2);
 assert.doesNotMatch(updater,/Principal\.UserId -cne \$sid/);
});
test('verifier retains owner, elevated interactive task and exact action verification',()=>{
 for(const code of ['MAINTENANCE_TASK_OWNER_CHANGED','MAINTENANCE_TASK_PRIVILEGES_CHANGED','MAINTENANCE_TASK_ACTION_CHANGED'])assert(source.includes(code));
 assert.match(source,/Principal\.RunLevel -ne 1/);
 assert.match(source,/Principal\.LogonType -ne 3/);
 assert.match(source,/Actions\.Count -ne 1/);
 assert.match(source,/Arguments -cnotin/);
});
const native={skip:process.platform!=='win32'};
const quote=s=>"'"+s.replaceAll("'","''")+"'";
async function run(t,body){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-identity-tests-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:50}));
 const file=path.join(dir,'test.ps1');
 const prelude="$ErrorActionPreference='Stop';Set-StrictMode -Version Latest\n"+
 `. ${quote(path.join(agent,'src/platform/windows-maintenance-readiness.ps1'))}\n`+
 "$identity=[Security.Principal.WindowsIdentity]::GetCurrent();$sid=$identity.User.Value\n"+
 "function Refuses([scriptblock]$action,[string]$code){try{& $action}catch{if($_.Exception.Message -like ('*'+$code+'*')){return};throw};throw ('EXPECTED_REFUSAL_MISSING '+$code)}\n";
 await fs.writeFile(file,prelude+body+'\nWrite-Output "IDENTITY_TEST_PASSED"\n');
 const result=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-File',file],{encoding:'utf8',timeout:20000,windowsHide:true});
 assert.equal(result.status,0,result.error?.message||result.stderr||result.stdout);
 assert.match(result.stdout,/IDENTITY_TEST_PASSED/);
}
test('native current account name, canonical name and SID identify the same owner',native,async t=>run(t,String.raw`
foreach($name in @($identity.Name,$sid,([Security.Principal.SecurityIdentifier]$sid).Translate([Security.Principal.NTAccount]).Value)){
 if((Resolve-MaintenanceAccountSid $name) -cne $sid){throw 'OWNER_IDENTITY_MISMATCH'}
}
`));
test('native identity resolution refuses empty, malformed and unknown identifiers',native,async t=>run(t,String.raw`
$invalidNames=@('', ' ', 'S-1-invalid', (' '+$identity.Name), ($identity.Name+[char]0), 'NO_SUCH_PC_ACCOUNT_7D81BC')
if($invalidNames.Count -ne 6){throw 'INVALID_IDENTITY_FIXTURE_CASE_COUNT'}
foreach($name in $invalidNames){
 Refuses {Resolve-MaintenanceAccountSid $name} 'MAINTENANCE_TASK_PRINCIPAL_UNRESOLVED'
}
`));
const fixture=String.raw`
$root='C:\Program Files\PersonalCommandsMaintenance\'+$sid
$exe=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
$broker=Join-Path $root 'src\platform\windows-maintenance-broker.ps1'
$legacy='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$broker+'" -InstallRoot "'+$root+'"'
$canonical='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$broker+'" -InstallRoot "'+$root+'"'
$action=[pscustomobject]@{Path=$exe;Arguments=$canonical}
$actions=[pscustomobject]@{Count=1;Value=$action}
$actions|Add-Member -MemberType ScriptMethod -Name Item -Value {param($index)if($index -ne 1){throw 'BAD_ACTION_INDEX'};return $this.Value}
$definition=[pscustomobject]@{Principal=[pscustomobject]@{UserId=$identity.Name;RunLevel=1;LogonType=3};Actions=$actions}
`;
test('native same-owner name and SID accept canonical or historical exact broker action',native,async t=>run(t,fixture+String.raw`
foreach($user in @($identity.Name,$sid)){
 $definition.Principal.UserId=$user
 foreach($args in @($legacy,$canonical)){
  $action.Arguments=$args
  Assert-MaintenanceTaskDefinition -Definition $definition -ExpectedSid $sid -InstallRoot $root
 }
}
`));
test('native verifier refuses another owner, extra actions, privilege drift and changed command',native,async t=>run(t,fixture+String.raw`
$definition.Principal.UserId='S-1-5-18';Refuses {Assert-MaintenanceTaskDefinition $definition $sid $root} 'MAINTENANCE_TASK_OWNER_CHANGED';$definition.Principal.UserId=$identity.Name
$definition.Principal.RunLevel=0;Refuses {Assert-MaintenanceTaskDefinition $definition $sid $root} 'MAINTENANCE_TASK_PRIVILEGES_CHANGED';$definition.Principal.RunLevel=1
$definition.Principal.LogonType=5;Refuses {Assert-MaintenanceTaskDefinition $definition $sid $root} 'MAINTENANCE_TASK_PRIVILEGES_CHANGED';$definition.Principal.LogonType=3
$actions.Count=2;Refuses {Assert-MaintenanceTaskDefinition $definition $sid $root} 'MAINTENANCE_TASK_ACTION_CHANGED';$actions.Count=1
$action.Path='C:\Users\Public\powershell.exe';Refuses {Assert-MaintenanceTaskDefinition $definition $sid $root} 'MAINTENANCE_TASK_ACTION_CHANGED';$action.Path=$exe
foreach($args in @($canonical+' -Command whoami',$canonical.Replace('windows-maintenance-broker.ps1','other.ps1'),'')){$action.Arguments=$args;Refuses {Assert-MaintenanceTaskDefinition $definition $sid $root} 'MAINTENANCE_TASK_ACTION_CHANGED'}
`));
