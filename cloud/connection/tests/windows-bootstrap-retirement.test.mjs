import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const replacement='https://personal-commands-connection.vercel.app/download/windows/';
const scripts=['../installer/Install.ps1','../public/setup/Install.ps1'].map(name=>fileURLToPath(new URL(name,import.meta.url)));
const builder=fileURLToPath(new URL('../scripts/build-windows-package.ps1',import.meta.url));
const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
function inspectInstructionOnly(file){
 const quote=value=>"'"+value.replaceAll("'","''")+"'";
 const command=`$tokens=$null;$errors=$null;$tree=[System.Management.Automation.Language.Parser]::ParseFile(${quote(file)},[ref]$tokens,[ref]$errors);if($errors.Count){exit 4};$bad=@($tree.FindAll({param($node)$node -is [System.Management.Automation.Language.CommandAst]},$true)|Where-Object {$_.GetCommandName() -notin @('Write-Output','Join-Path')});if($bad.Count){exit 5};$members=@($tree.FindAll({param($node)$node -is [System.Management.Automation.Language.MemberExpressionAst]},$true));if($members.Count){exit 6};$redirects=@($tree.FindAll({param($node)$node -is [System.Management.Automation.Language.RedirectionAst]},$true));if($redirects.Count){exit 7};exit 0`;
 const result=spawnSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);
}

test('legacy source-ZIP manifest is explicitly retired without selecting an old runtime or archive',async()=>{
 const value=JSON.parse(await fs.readFile(new URL('../public/setup/windows-release.json',import.meta.url),'utf8'));
 assert.deepEqual(value,{schemaVersion:2,kind:'personal-commands-retired-bootstrap-v1',status:'replaced',replacement,preserveConnectionFile:true});
 const source=await Promise.all(scripts.map(file=>fs.readFile(file,'utf8')));assert.equal(source[0],source[1]);
 for(const text of source){assert.ok(text.includes(replacement));assert.match(text,/Keep your existing connection\.pcdevice file/);assert.match(text,/existing connection.*leave.*field blank/);assert.match(text,/exit 1/);assert.doesNotMatch(text,/Invoke-WebRequest|Invoke-RestMethod|Start-Process|Remove-Item|Move-Item|Expand-Archive|install-windows-device|windows-release\.json|a96136|npm\.cmd/);}
});

test('retired PowerShell entry points only print instructions, exit unsuccessfully and preserve the supplied connection file',{skip:process.platform!=='win32'?'Windows PowerShell execution is qualified on Windows':false},async t=>{
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-retired-bootstrap-'));
 t.after(async()=>{assert.equal(path.dirname(root),parent);assert(path.basename(root).startsWith('pc-retired-bootstrap-'));await fs.rm(root,{recursive:true,force:true});});
 const connection=path.join(root,'owned connection café.pcdevice'),bytes=Buffer.from('synthetic one-use connection; preserve these exact bytes\n');await fs.writeFile(connection,bytes);
 for(const script of scripts){
  const result=spawnSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-ConnectionFile',connection],{encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(result.error,undefined);assert.equal(result.status,1);assert.ok(result.stdout.includes(replacement));assert.match(result.stdout,/No files, connection settings, permissions or installed software were changed/);assert.deepEqual(await fs.readFile(connection),bytes);assert.deepEqual(await fs.readdir(root),[path.basename(connection)]);
  // Parse actual PowerShell syntax: the compatibility shim has no callable
  // command other than its literal output and default-path construction.
  inspectInstructionOnly(script);
 }
});

test('legacy builder cannot revive the retired pointer and directs maintainers through prepared installer verification',async()=>{
 const text=await fs.readFile(builder,'utf8');assert.match(text,/windows-release\.json must remain retired/);
 for(const expected of ['build-companion.mjs --windows-service','prepareExecutableReleasePackage','build-windows-installer.mjs','Independently extract and verify','windows-development-release.json'])assert.ok(text.includes(expected),expected);
 assert.match(text,/exit 1/);assert.doesNotMatch(text,/WriteAllText|Copy-Item|Compress-Archive|Start-Process|Invoke-WebRequest|New-Item|build-windows-native|preflight-windows-native/);
});

test('executing the retired builder leaves the retired manifest and existing canonical installer selection unchanged',{skip:process.platform!=='win32'?'Windows PowerShell execution is qualified on Windows':false},async()=>{
 const pointers=['../public/setup/windows-release.json','../public/setup/windows-development-release.json','../public/download/windows/index.html'].map(name=>new URL(name,import.meta.url)),before=await Promise.all(pointers.map(file=>fs.readFile(file)));
 const result=spawnSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',builder],{encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(result.error,undefined);assert.equal(result.status,1);assert.match(result.stdout,/No artifacts, manifests, connection files or installed software were changed/);
 for(let i=0;i<pointers.length;i++)assert.deepEqual(await fs.readFile(pointers[i]),before[i]);inspectInstructionOnly(builder);
});
