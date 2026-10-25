import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {authorize,policySummary} from '../src/policy.mjs';
import {tempConfig} from './helpers.mjs';
import {AgentRuntime} from '../src/runtime.mjs';

const powershell=path.win32.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const meta={toolName:'process.start',sideEffect:true,capability:'process',rawProcess:true};
async function config(t,overrides={}){const c=await tempConfig({platform:'win32',mode:'full',enableHostShell:true,allowedExecutables:new Set(['powershell']),...overrides});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));return c;}
const command={executable:powershell,args:['-NoLogo','-NoProfile','-NonInteractive','-Command','Write-Output "PowerShell ready"']};

test('Full Windows host execution honors an explicitly allowlisted PowerShell',async t=>{await authorize(await config(t),meta,command);});
test('PowerShell is not silently allowlisted or enabled in Restricted mode',async t=>{
 await assert.rejects(authorize(await config(t,{allowedExecutables:new Set(['node'])}),meta,command),{code:'EXECUTABLE_DENIED'});
 await assert.rejects(authorize(await config(t,{mode:'developer'}),meta,command),{code:'FULL_MODE_REQUIRED'});
 await assert.rejects(authorize(await config(t,{enableHostShell:false}),meta,command),{code:'CAPABILITY_DISABLED'});
});
test('other shells and lookalike PowerShell paths keep their existing denial',async t=>{
 const c=await config(t,{allowedExecutables:new Set(['powershell','pwsh','cmd','bash'])});
 for(const executable of ['C:\\Temp\\powershell.exe','powershell','powershell.exe','C:\\Windows\\System32\\cmd.exe','C:\\Program Files\\PowerShell\\7\\pwsh.exe','/bin/bash'])await assert.rejects(authorize(c,meta,{...command,executable}),{code:'EXECUTABLE_DENIED'});
 await assert.rejects(authorize({...c,platform:'darwin'},meta,command),{code:'EXECUTABLE_DENIED'});
});
test('direct and encoded PowerShell commands retain the existing command checks',async t=>{
 const c=await config(t);
 for(const source of ['shutdown /s','curl https://example.com','git push origin main'])for(const mode of ['-Command','-EncodedCommand']){
  const code=mode==='-EncodedCommand'?Buffer.from(source,'utf16le').toString('base64'):source;
  await assert.rejects(authorize(c,meta,{executable:powershell,args:[mode,code]}),{code:source.startsWith('shutdown')?'CATASTROPHIC_DISABLED':source.startsWith('curl')?'NETWORK_COMMAND_DISABLED':'REMOTE_WRITE_DISABLED'});
 }
 await authorize(c,meta,{executable:powershell,args:['-EncodedCommand',Buffer.from('Write-Output ok','utf16le').toString('base64')]});
});
test('ambiguous flags, stdin and interactive input cannot escape command inspection',async t=>{
 const c=await config(t);
 for(const args of [[],['-Command','-'],['-File','-'],['-Version','2','-Command','Write-Output ok'],['-EncodedCommand','???'],['-Command','Write-Output ok','shutdown /s'],['-EncodedCommand','AA=='],['-Unknown','x']])await assert.rejects(authorize(c,meta,{executable:powershell,args}),{code:'POWERSHELL_INVOCATION_UNSUPPORTED'});
 await assert.rejects(authorize(c,meta,{...command,interactive:true}),{code:'POWERSHELL_INVOCATION_UNSUPPORTED'});
});
test('Stop and Private Human still block an allowlisted PowerShell',async t=>{
 const c=await config(t);await fs.writeFile(c.killSwitchFile,'stop');
 await assert.rejects(authorize(c,meta,command),{code:'KILL_SWITCH_ACTIVE'});
 await fs.unlink(c.killSwitchFile);await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'private');
 await assert.rejects(authorize(c,meta,command),{code:'PRIVATE_HUMAN_ACTIVE'});
});
test('the saved executable policy is visible in policy.status',async t=>{const c=await config(t);assert.deepEqual(policySummary(c).allowedExecutables,['powershell']);});
test('PowerShell script files receive the same command and path checks',{skip:process.platform!=='win32'},async t=>{
 const c=await config(t),script=path.join(c.__root,'owned.ps1');
 await fs.writeFile(script,'Write-Output ok');await authorize(c,meta,{executable:powershell,args:['-NoProfile','-ExecutionPolicy','Bypass','-File',script]});
 await fs.writeFile(script,'shutdown /s');await assert.rejects(authorize(c,meta,{executable:powershell,args:['-File',script]}),{code:'CATASTROPHIC_DISABLED'});
 const protectedFile=path.join(c.stateDir,'protected.ps1');await fs.writeFile(protectedFile,'Write-Output ok');
 await assert.rejects(authorize(c,meta,{executable:powershell,args:['-File',protectedFile]}),{code:'PATH_PROTECTED'});
 await fs.writeFile(script,Buffer.alloc(131073,32));await assert.rejects(authorize(c,meta,{executable:powershell,args:['-File',script]}),{code:'POWERSHELL_INVOCATION_UNSUPPORTED'});
 for(const encoding of ['utf8','utf16le']){await fs.writeFile(script,'\uFEFFWrite-Output ok',encoding);await authorize(c,meta,{executable:powershell,args:['-File',script]});}
});

test('native process tools execute a real PowerShell command, encoded command and script with independent file evidence',{skip:process.platform!=='win32'},async t=>{
 const c=await config(t),r=await new AgentRuntime(c).init();t.after(()=>r.close());
 const quote=s=>"'"+s.replaceAll("'","''")+"'";
 const commandFile=path.join(c.__root,"command & owner's result.txt");
 const source='[IO.File]::WriteAllText('+quote(commandFile)+",'command succeeded')";
 const first=await r.call('process.exec',{executable:powershell,args:['-NoProfile','-NonInteractive','-Command',source],cwd:c.__root,timeoutMs:15000});
 assert.equal(first.exitCode,0);assert.equal(await fs.readFile(commandFile,'utf8'),'command succeeded');
 const encoded=path.join(c.__root,'encoded.txt'),encodedSource='[IO.File]::WriteAllText('+quote(encoded)+",'encoded succeeded')";
 const second=await r.call('process.exec',{executable:powershell,args:['-EncodedCommand',Buffer.from(encodedSource,'utf16le').toString('base64')],cwd:c.__root,timeoutMs:15000});
 assert.equal(second.exitCode,0);assert.equal(await fs.readFile(encoded,'utf8'),'encoded succeeded');
 const script=path.join(c.__root,'owned script.ps1'),marker=path.join(c.__root,'script result.txt');
 await fs.writeFile(script,"[IO.File]::WriteAllText($args[0],'script succeeded')");
 const started=await r.call('process.start',{executable:powershell,args:['-NoProfile','-NonInteractive','-File',script,marker],cwd:c.__root});
 let result;for(let n=0;n<100;n++){result=await r.call('process.read',{sessionId:started.sessionId});if(result.status!=='running')break;await new Promise(resolve=>setTimeout(resolve,25));}
 assert.equal(result.exitCode,0);assert.equal(await fs.readFile(marker,'utf8'),'script succeeded');
});
