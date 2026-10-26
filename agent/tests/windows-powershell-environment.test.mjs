import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ProcessManager} from '../src/process-manager.mjs';
import {prepareManagedProcessEnvironment} from '../src/process-resource-policy.mjs';
import {tempConfig} from './helpers.mjs';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';

const systemRoot=process.env.SystemRoot??'C:\\Windows';
const powershell=path.win32.join(systemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
const moduleKey=key=>key.toUpperCase()==='PSMODULEPATH';
const quote=value=>"'"+value.replaceAll("'","''")+"'";

test('child environment repair recognizes only the exact Windows PowerShell system hosts',()=>{
 const inherited=Object.freeze({sYsTeMrOoT:'D:\\Owned Windows',PSModulePath:'Core modules',psmodulepath:'more Core modules',Path:'kept',NODE_OPTIONS:'--trace-warnings',OTHER:'keep'});
 for(const directory of ['System32','SysWOW64','Sysnative'])for(const suffix of ['powershell.exe','POWERSHELL.EXE']){
  const executable=path.win32.join('D:\\Owned Windows',directory,'WindowsPowerShell/v1.0',suffix);
  for(const spelling of [executable,executable.replaceAll('\\','/')]){
   const actual=windowsPowerShellChildEnv(spelling,inherited,'win32');
   assert.deepEqual(actual,{sYsTeMrOoT:'D:\\Owned Windows',Path:'kept',NODE_OPTIONS:'--trace-warnings',OTHER:'keep'});
  }
 }
 for(const executable of ['powershell','powershell.exe','WindowsPowerShell/v1.0/powershell.exe','D:WindowsPowerShell/v1.0/powershell.exe','D:\\fake\\WindowsPowerShell\\v1.0\\powershell.exe','D:\\Owned Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe.bat','D:\\Owned Windows\\System32\\WindowsPowerShell\\v1.0\\powershell_ise.exe','D:\\Owned Windows\\System32\\cmd.exe','C:\\Program Files\\PowerShell\\7\\pwsh.exe','node'])assert.deepEqual(windowsPowerShellChildEnv(executable,inherited,'win32'),inherited,executable);
 for(const platform of ['darwin','linux'])assert.deepEqual(windowsPowerShellChildEnv('D:\\Owned Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',inherited,platform),inherited);
 assert.equal(inherited.PSModulePath,'Core modules');assert.equal(inherited.psmodulepath,'more Core modules');
});

test('canonical Windows PowerShell does not inherit another edition module path',()=>{
 const inherited=Object.freeze({SystemRoot:'C:\\Windows',PSModulePath:'C:\\Core modules',psmodulepath:'C:\\another Core modules',PATH:'keep',PC_OWNED:'kept'});
 const requested=Object.freeze({PC_REQUEST:'kept'});
 const result=prepareManagedProcessEnvironment('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',[],requested,inherited,1024,'win32');
 assert.equal(Object.keys(result.env).some(moduleKey),false);
 assert.equal(result.env.PATH,'keep');assert.equal(result.env.PC_OWNED,'kept');assert.equal(result.env.PC_REQUEST,'kept');
 assert.equal(inherited.PSModulePath,'C:\\Core modules');assert.deepEqual(requested,{PC_REQUEST:'kept'});
});

test('a deliberate requested module path remains available to a managed Windows PowerShell command',()=>{
 const inherited={SystemRoot:'C:\\Windows',PSModulePath:'C:\\Core modules',psmodulepath:'C:\\more Core modules'};
 const requested={PSModulePath:'C:\\owned compatible modules'};
 const result=prepareManagedProcessEnvironment('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',[],requested,inherited,1024,'win32');
 assert.equal(result.env.PSModulePath,requested.PSModulePath);
 assert.deepEqual(Object.keys(result.env).filter(moduleKey),['PSModulePath']);
 const removed=prepareManagedProcessEnvironment('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',[],{psmodulepath:undefined},inherited,1024,'win32');
 assert.deepEqual(Object.keys(removed.env).filter(moduleKey),['psmodulepath']);assert.equal(removed.env.psmodulepath,undefined);
 const ordinary=prepareManagedProcessEnvironment('node',[],{},inherited,1024,'win32');assert.equal(ordinary.env.PSModulePath,inherited.PSModulePath);
});

async function ownedModules(t){
 const config=await tempConfig();
 t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
 const poison=path.join(config.__root,'foreign edition modules');
 for(const [name,command] of [['Utility','Get-FileHash'],['Security','Get-Acl']]){
  const directory=path.join(poison,'Microsoft.PowerShell.'+name);await fs.mkdir(directory,{recursive:true});
  await fs.writeFile(path.join(directory,'Microsoft.PowerShell.'+name+'.psd1'),`@{ModuleVersion='99.0.0';RootModule='foreign.psm1';FunctionsToExport=@('${command}')}`);
  await fs.writeFile(path.join(directory,'foreign.psm1'),"throw 'OWNED_FOREIGN_EDITION_MODULE_MUST_NOT_LOAD'\n");
 }
 const document=path.join(config.__root,'owned café.txt'),bytes=Buffer.from('owned module-path qualification café\n');
 await fs.writeFile(document,bytes);
 const command=`$ErrorActionPreference='Stop';$h=Get-FileHash -LiteralPath ${quote(document)} -Algorithm SHA256;$a=Get-Acl -LiteralPath ${quote(document)};[ordered]@{sha256=$h.Hash.ToLowerInvariant();aclOwnerPresent=(-not [string]::IsNullOrEmpty($a.Owner));utilityMajor=(Get-Module Microsoft.PowerShell.Utility).Version.Major;securityMajor=(Get-Module Microsoft.PowerShell.Security).Version.Major}|ConvertTo-Json -Compress`;
 return {config,poison,command,sha256:createHash('sha256').update(bytes).digest('hex')};
}

test('real managed Windows PowerShell hashes and reads an owned ACL despite a poisoned inherited module path',{skip:process.platform!=='win32',timeout:30000},async t=>{
 const {config,poison,command,sha256}=await ownedModules(t),manager=new ProcessManager(config);
 t.after(async()=>{manager.stopAll();await Promise.all([...manager.sessions.values()].map(session=>session.done));});
 const args=['-NoLogo','-NoProfile','-NonInteractive','-Command',command];
 const dirty={...process.env,PSModulePath:poison};
 const raw=spawnSync(powershell,args,{env:dirty,windowsHide:true,encoding:'utf8',timeout:10000});
 assert.notEqual(raw.status,0,'negative control must reproduce foreign module autoload failure');
 assert.match(raw.stderr,/Get-FileHash|OWNED_FOREIGN_EDITION_MODULE_MUST_NOT_LOAD/);
 const clean=windowsPowerShellChildEnv(powershell,dirty),direct=spawnSync(powershell,args,{env:clean,windowsHide:true,encoding:'utf8',timeout:10000});
 assert.equal(direct.status,0,direct.stderr);
 assert.deepEqual(JSON.parse(direct.stdout),{sha256,aclOwnerPresent:true,utilityMajor:3,securityMajor:3});
 assert.equal(dirty.PSModulePath,poison,'direct child helper must not change its caller environment');
 const before=Object.fromEntries(Object.entries(process.env).filter(([key])=>moduleKey(key)));
 let result;
 try{
  for(const key of Object.keys(process.env))if(moduleKey(key))delete process.env[key];
  process.env.PSModulePath=poison;
  result=await manager.exec({executable:powershell,args,cwd:config.__root,timeoutMs:15000});
  assert.equal(process.env.PSModulePath,poison,'managed launch must not edit its parent process environment');
 }finally{
  for(const key of Object.keys(process.env))if(moduleKey(key))delete process.env[key];
  Object.assign(process.env,before);
 }
 assert.equal(result.exitCode,0,result.rendered);
 const actual=JSON.parse(result.lines.filter(line=>line.kind==='stdout').map(line=>line.text).join('\n'));
 assert.deepEqual(actual,{sha256,aclOwnerPresent:true,utilityMajor:3,securityMajor:3});
 const custom=path.join(config.__root,'compatible modules'),module=path.join(custom,'OwnedCompatible');await fs.mkdir(module,{recursive:true});
 await fs.writeFile(path.join(module,'OwnedCompatible.psd1'),"@{ModuleVersion='1.0.0';RootModule='owned.psm1';FunctionsToExport=@('Get-OwnedModuleMarker')}\n");
 await fs.writeFile(path.join(module,'owned.psm1'),"function Get-OwnedModuleMarker {'owned-compatible-module'}\n");
 const explicitPath=custom+';'+path.win32.join(systemRoot,'System32/WindowsPowerShell/v1.0/Modules');
 const requested=await manager.exec({executable:powershell,args:['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';Import-Module OwnedCompatible;[Console]::Write((Get-OwnedModuleMarker))"],env:{PSModulePath:explicitPath},cwd:config.__root,timeoutMs:10000});
 assert.equal(requested.exitCode,0,requested.rendered);assert.equal(requested.lines.filter(line=>line.kind==='stdout').map(line=>line.text).join(''),'owned-compatible-module');
});

test('every direct first-party Node Windows PowerShell launcher binds the child environment',async()=>{
 for(const [relative,count] of [['platform/windows-command-policy.mjs',1],['platform/windows-maintenance.mjs',3],['platform/windows.mjs',1],['documents/codecs/render.mjs',1]]){
  const source=await fs.readFile(new URL('../src/'+relative,import.meta.url),'utf8');
  assert.equal((source.match(/env:windowsPowerShellChildEnv\(/g)??[]).length,count,relative);
 }
 const resource=await fs.readFile(new URL('../src/process-resource-policy.mjs',import.meta.url),'utf8');assert.match(resource,/\.\.\.windowsPowerShellChildEnv\(executable,inherited,platform\),\.\.\.requested/);
});

const python=process.env.PC_DOCUMENT_TEST_PYTHON;
test('Python OCR adapter cleans only its Windows PowerShell child environment',{skip:python?false:'Supply PC_DOCUMENT_TEST_PYTHON for the real OCR adapter subprocess-contract check'},()=>{
 const fixture=fileURLToPath(new URL('./fixtures/ocr-child-environment.py',import.meta.url)),source=fileURLToPath(new URL('../src/documents/ocr.py',import.meta.url));
 const result=spawnSync(python,['-I','-B',fixture,source],{encoding:'utf8',windowsHide:true,timeout:10000});
 assert.equal(result.status,0,result.stderr);
 assert.deepEqual(JSON.parse(result.stdout),{windowsChildModulePathOmitted:true,parentUnchanged:true,otherVariablesPreserved:true,actualNativeOCRInvoked:false});
});
