import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {classifyCommand,authorize} from '../src/policy.mjs';
import {classificationFromPowerShell,classifyWindowsCommand,inspectPowerShell} from '../src/platform/windows-command-policy.mjs';
import {tempConfig} from './helpers.mjs';
import fs from 'node:fs/promises';

const facts=(text,commands=[],extra={})=>({version:1,sourceSha256:createHash('sha256').update(text).digest('hex'),parsed:true,opaque:false,requiresElevation:false,commands,...extra});
const classify=(text,commands,extra)=>classificationFromPowerShell(text,facts(text,commands,extra),classifyCommand);
test('legacy reboot-pending false positive is reproduced before native syntax refinement',()=>{
 assert.equal(classifyCommand("Write-Output 'reboot pending'").level,'catastrophic');
 assert.equal(classify("Write-Output 'reboot pending'",[{name:'Write-Output',arguments:['reboot pending']}]).level,'normal');
});
test('data and comments do not become executable operations',()=>{
 for(const text of ["'shutdown'","# reboot\nGet-Date","$report = 'reboot pending'; Write-Output $report"]){assert.equal(classify(text,[{name:'Write-Output',arguments:[null]}]).level,'normal');}
});
test('literal invocation, module-qualified command and embedded executable paths remain classified',()=>{
 for(const name of ['shutdown.exe','C:\\Windows\\System32\\shutdown.exe','Restart-Computer','Microsoft.PowerShell.Management\\Stop-Computer','mkfs.ext4']){
  assert.equal(classify('& '+JSON.stringify(name),[{name,arguments:[]}]).level,'catastrophic');
 }
});
test('code-bearing arguments and dynamic evaluation keep conservative protection',()=>{
 for(const name of ['iex','Invoke-Expression','powershell.exe','Start-Process','Set-Alias'])assert.equal(classify(name+" 'reboot'",[{name,arguments:['reboot']}]).level,'catastrophic');
 assert.equal(classify("[scriptblock]::Create('shutdown').Invoke()",[],{opaque:true}).level,'catastrophic');
 assert.equal(classify("& $command # shutdown",[{name:null,arguments:[]}]).level,'catastrophic');
});
test('mismatched, failed, missing or malformed parser facts cannot relax the legacy result',()=>{
 const text="'reboot pending'";
 for(const value of [null,{},facts(text,[],{parsed:false}),facts('other'),facts(text,[],{commands:'wrong'}),facts(text,[{name:5,arguments:[]}])])assert.equal(classificationFromPowerShell(text,value,classifyCommand).level,'catastrophic');
});
test('parser failure keeps the prior guard and never evaluates input',async()=>{
 let calls=0;const result=await classifyWindowsCommand("'reboot'",classifyCommand,{inspect:async()=>{calls++;throw Error('fixture parser unavailable');}});
 assert.equal(calls,1);assert.equal(result.level,'catastrophic');assert.equal(result.classificationBasis,'CONSERVATIVE_TEXT_FALLBACK');
});
test('human verification protection is not relaxed by a syntax receipt',()=>{
 const text="playwright('captcha')";assert.equal(classify(text,[]).level,'human_verification');
});
test('network and remote writes are classified as invocations rather than log text',()=>{
 assert.equal(classify("Write-Output 'curl git push'",[{name:'Write-Output',arguments:['curl git push']}]).level,'normal');
 assert.equal(classify('git push',[{name:'git',arguments:['push']}]).level,'external');
 assert.equal(classify('curl https://example.invalid',[{name:'curl.exe',arguments:['https://example.invalid']}]).level,'network');
});

const native={skip:process.platform!=='win32'};
test('native PowerShell parser distinguishes data/comment positions and never executes submitted commands',native,async()=>{
 const harmless=["Write-Output 'reboot pending'","$state = 'shutdown'; Write-Output $state","# reboot\nGet-Date","<# shutdown #> Get-Date","@'\nreboot\n'@", "Get-ItemProperty 'HKLM:\\SOFTWARE\\RebootPending' -ErrorAction SilentlyContinue"];
 for(const source of harmless){const result=await classifyWindowsCommand(source,classifyCommand);assert.equal(result.classificationBasis,'POWERSHELL_AST',source);assert.equal(result.level,'normal',source);}
 const c=await tempConfig();try{
  const marker=c.__root.replaceAll("'","''")+'\\must-not-exist.txt';
  await inspectPowerShell("Set-Content -LiteralPath '"+marker+"' -Value 'never run'");
  assert.equal(await fs.stat(marker).catch(()=>null),null);
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('native PowerShell parser retains actual operations in nested expressions and quoted invocations',native,async()=>{
 for(const source of ['Restart-Computer',"& 'shutdown.exe' /r /t 0",'Write-Output "$(Restart-Computer)"',"Invoke-Expression 'reboot'","powershell -Command 'shutdown /r'","[scriptblock]::Create('reboot').Invoke()",'Write-Output (Stop-Computer)']){
  assert.equal((await classifyWindowsCommand(source,classifyCommand)).level,'catastrophic',source);
 }
});
test('native policy allows the diagnostic text while retaining the ordinary catastrophic restriction',native,async()=>{
 const c=await tempConfig({mode:'full',enableHostShell:true,platform:'win32'});
 try{await authorize(c,{capability:'shell',sideEffect:true},{command:"Write-Output 'reboot pending'"});await assert.rejects(authorize(c,{capability:'shell',sideEffect:true},{command:'Restart-Computer'}),{code:'CATASTROPHIC_DISABLED'});}
 finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
