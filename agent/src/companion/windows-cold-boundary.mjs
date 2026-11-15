import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {updateError} from '../updates/prototype-manifest.mjs';
import {windowsPowerShellChildEnv} from '../platform/windows-powershell-environment.mjs';

const fail=code=>{throw updateError(code);};
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&path.win32.normalize(a).toLowerCase()===path.win32.normalize(b).toLowerCase();
const contains=(root,text)=>typeof text==='string'&&text.replaceAll('/','\\').toLowerCase().includes(root.replaceAll('/','\\').toLowerCase());
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const sid=v=>typeof v==='string'&&/^S-1-5-(?:\d+-){1,13}\d+$/.test(v);
const helper=fileURLToPath(new URL('../platform/windows-cold-boundary.ps1',import.meta.url));
const trampolineRoots=proof=>[...new Set(proof.retiredProcesses.filter(r=>r.role==='trampoline_monitor').map(r=>path.win32.dirname(path.win32.dirname(r.executable))))];
export function validateWindowsColdProof(proof){
 if(!exact(proof,['schemaVersion','kind','ownerSid','sessionId','retiredProcesses'])||proof.schemaVersion!==1||proof.kind!=='windows-cold-process-proof-v1'||!sid(proof.ownerSid)||!Number.isSafeInteger(proof.sessionId)||proof.sessionId<0||!Array.isArray(proof.retiredProcesses)||proof.retiredProcesses.length<2||proof.retiredProcesses.length>16)fail('WINDOWS_COLD_PROOF_REQUIRED');
 const ids=new Set();for(const r of proof.retiredProcesses){
  if(!exact(r,['pid','creationTicks','ownerSid','executable','role'])||!Number.isSafeInteger(r.pid)||r.pid<1||ids.has(r.pid)||typeof r.creationTicks!=='string'||!/^\d{16,20}$/.test(r.creationTicks)||r.ownerSid!==proof.ownerSid||!['monitor','trampoline_monitor','host','runtime','candidate','console','launcher','opaque_owner_actor'].includes(r.role))fail('WINDOWS_COLD_PROOF_REQUIRED');
  if(r.role==='opaque_owner_actor'){if(r.executable!==null)fail('WINDOWS_COLD_PROOF_REQUIRED');}
  else if(typeof r.executable!=='string'||!path.win32.isAbsolute(r.executable))fail('WINDOWS_COLD_PROOF_REQUIRED');
  if(r.role==='trampoline_monitor'&&(path.win32.basename(r.executable).toLowerCase()!=='node.exe'||path.win32.basename(path.win32.dirname(r.executable)).toLowerCase()!=='runtime'||r.executable.split(/[\\/]/).some(part=>part==='.'||part==='..')))fail('WINDOWS_COLD_PROOF_REQUIRED');
  ids.add(r.pid);
 }if(!proof.retiredProcesses.some(r=>['monitor','trampoline_monitor'].includes(r.role))||!proof.retiredProcesses.some(r=>['host','runtime'].includes(r.role))||trampolineRoots(proof).length>1)fail('WINDOWS_COLD_PROOF_REQUIRED');return proof;
}
export async function observeWindowsColdProcesses(input){
 if(process.platform!=='win32')fail('WINDOWS_COLD_WINDOWS_REQUIRED');
 const executable=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 // -File honors the existing Windows execution policy. Never add Bypass or
 // retry through another native execution route after a policy refusal.
 return new Promise((resolve,reject)=>{
  const child=spawn(executable,['-NoProfile','-NonInteractive','-File',helper],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:windowsPowerShellChildEnv(executable)});let stdout='',diagnostic='',size=0,settled=false;
  const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
  const timer=setTimeout(()=>{child.kill();finish(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'));},20000);
  child.on('error',()=>finish(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE')));child.stdout.on('data',chunk=>{size+=chunk.length;if(size>4*1024*1024){child.kill();finish(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'));}else stdout+=chunk;});child.stderr.on('data',chunk=>{if(diagnostic.length<512)diagnostic+=chunk.toString().slice(0,512-diagnostic.length);});child.stdin.on('error',()=>{});
  child.on('close',code=>{if(code!==0){let r;try{r=JSON.parse(diagnostic.trim());}catch{}const stages=['input_validation','kernel_query','owner_query','role_projection','socket_query'],types=['System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException','System.Management.Automation.ParameterBindingException','System.UnauthorizedAccessException','System.ArgumentException','Microsoft.Management.Infrastructure.CimException','UNCLASSIFIED'],ids=['INPUT','PARENT','CALLER','PROCESS_LIMIT','OWNER_UNAVAILABLE','CREATION_UNAVAILABLE','CODE_UNAVAILABLE','ROOT','NATIVE_ACTOR_UNCONFIRMED','UNCLASSIFIED'];const details=r?.code==='WINDOWS_COLD_OBSERVATION_UNAVAILABLE'&&stages.includes(r.stage)&&types.includes(r.exceptionType)&&ids.includes(r.errorId)&&Number.isInteger(r.line)&&r.line>=0&&r.line<20000?{stage:r.stage,exceptionType:r.exceptionType,errorId:r.errorId,line:r.line}:{stage:'helper_launch'};return finish(Object.assign(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'),{details}));}try{finish(null,JSON.parse(stdout.replace(/^\uFEFF/,'')));}catch{finish(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'));}});child.stdin.end(JSON.stringify(input));
 });
}
// Pure validation is exercised with source tests; production always observes
// the actual kernel using the fixed helper above. It never accepts CLI-supplied
// process snapshots, clean-custody assertions or executable exclusions.
export function verifyWindowsColdSnapshot(snapshot,{config,oldRoot,targetRoot,proof,startup=false,selfPid=process.pid}={}){
 validateWindowsColdProof(proof);
 for(const r of proof.retiredProcesses){if(['opaque_owner_actor','trampoline_monitor'].includes(r.role))continue;const expected=['monitor','host','runtime','candidate'].includes(r.role)?path.join(oldRoot,'runtime','node.exe'):null;const system=path.join(process.env.SystemRoot??'C:\\Windows','System32');if(expected?!same(r.executable,expected):!['conhost.exe','OpenConsole.exe','cmd.exe','wscript.exe','cscript.exe','WindowsPowerShell/v1.0/powershell.exe'].some(n=>same(r.executable,path.join(system,n))))fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');}
 // Extra roots only widen the set of actors that must be absent. They never
 // authorize a live process or replace the target's fixed startup ancestry.
 const additionalRoots=trampolineRoots(proof),sampledRoots=snapshot?.additionalCodeRoots??[];
 if(!Array.isArray(sampledRoots)||sampledRoots.length!==additionalRoots.length||additionalRoots.some((root,i)=>!same(root,sampledRoots[i])))fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 if(snapshot?.schemaVersion!==1||snapshot.kind!=='windows-kernel-process-snapshot-v1'||snapshot.ownerSid!==proof.ownerSid||!same(snapshot.oldRoot,oldRoot)||!same(snapshot.targetRoot,targetRoot)||!same(snapshot.connectionStateDir,config.deviceConnectionStateDir??path.dirname(config.stateDir))||!same(snapshot.visibleTerminalRoot,path.join(config.stateDir,'visible-terminal'))||!Array.isArray(snapshot.processes)||snapshot.processes.length>16384)fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 const rows=snapshot.processes,byPid=new Map();for(const r of rows){if(!Number.isSafeInteger(r.pid)||byPid.has(r.pid)||!Number.isSafeInteger(r.parentPid)||!sid(r.ownerSid)||!Number.isSafeInteger(r.sessionId)||!/^\d{16,20}$/.test(r.creationTicks??'')||typeof r.executable!=='string'||!['other','cold_helper','target_monitor','target_launcher'].includes(r.commandKind)||![r.oldCodeReference,r.targetCodeReference,r.profileReference,r.terminalReference].every(v=>typeof v==='boolean')||r.entrypoint!==null&&typeof r.entrypoint!=='string'||Object.hasOwn(r,'commandLine'))fail('WINDOWS_COLD_OBSERVATION_UNAVAILABLE');byPid.set(r.pid,r);}
 const own=byPid.get(selfPid),native=path.join(targetRoot,'runtime','node.exe');if(!own||own.ownerSid!==proof.ownerSid||own.sessionId!==proof.sessionId||!same(own.executable,native))fail('WINDOWS_COLD_EXECUTABLE_MISMATCH');
 const helperRow=byPid.get(snapshot.helperPid),expectedHelper=path.join(targetRoot,'src','platform','windows-cold-boundary.ps1');
 if(!helperRow||helperRow.parentPid!==selfPid||helperRow.ownerSid!==proof.ownerSid||!same(helperRow.executable,path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'))||helperRow.commandKind!=='cold_helper'||!same(helperRow.entrypoint,expectedHelper))fail('WINDOWS_COLD_HELPER_MISMATCH');
 const allowed=new Set([selfPid,snapshot.helperPid]);
 if(startup){
  const monitor=byPid.get(own.parentPid),worker=path.join(targetRoot,'scripts','start-device.mjs');if(!monitor||monitor.ownerSid!==proof.ownerSid||monitor.sessionId!==proof.sessionId||!same(monitor.executable,native)||monitor.commandKind!=='target_monitor'||!same(monitor.entrypoint,worker))fail('WINDOWS_COLD_PARENT_NOT_VERIFIED');allowed.add(monitor.pid);
  const launcher=byPid.get(monitor.parentPid),ps=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),script=path.join(targetRoot,'native','windows','launch-device.ps1');
  if(!launcher||launcher.ownerSid!==proof.ownerSid||launcher.sessionId!==proof.sessionId||!same(launcher.executable,ps)||launcher.commandKind!=='target_launcher'||!same(launcher.entrypoint,script))fail('WINDOWS_COLD_LAUNCHER_NOT_VERIFIED');allowed.add(launcher.pid);
 }
 for(const r of proof.retiredProcesses)if(byPid.get(r.pid)?.creationTicks===r.creationTicks)fail('WINDOWS_COLD_OLD_GENERATION_ALIVE');
 if(!Number.isSafeInteger(snapshot.meshSocketBlockers)||snapshot.meshSocketBlockers!==0)fail('WINDOWS_COLD_GLOBAL_PORT_ACTIVE');
 for(const row of rows){if(row.terminalReference)fail('WINDOWS_COLD_TERMINAL_PROCESS_ALIVE');if(allowed.has(row.pid))continue;if(contains(oldRoot,row.executable)||contains(targetRoot,row.executable)||additionalRoots.some(root=>contains(root,row.executable))||row.oldCodeReference||row.targetCodeReference)fail('WINDOWS_COLD_OWNED_PROCESS_ALIVE');if(row.profileReference)fail('WINDOWS_COLD_PROFILE_PROCESS_ALIVE');}
 return {kind:'observed-windows-cold-boundary',ownerSid:snapshot.ownerSid,sessionId:own.sessionId,retiredProcesses:proof.retiredProcesses,observedAt:new Date().toISOString(),oldOwnedProcesses:0,browserProfileProcesses:0,visibleTerminalProcesses:0,globalMeshSocketBlockers:0,cleanRuntimeCustodyClaimed:false};
}
export async function verifyWindowsColdBoundary({config,oldRoot,targetRoot,proof,startup=false,observe=observeWindowsColdProcesses}={}){
 if(process.platform!=='win32'||process.arch!=='x64'||process.execArgv.length||Object.entries(process.env).some(([k,v])=>['node_options','node_path'].includes(k.toLowerCase())&&v))fail('WINDOWS_COLD_WINDOWS_REQUIRED');
 validateWindowsColdProof(proof);if(!same(await fs.realpath(process.execPath),path.join(targetRoot,'runtime','node.exe')))fail('WINDOWS_COLD_EXECUTABLE_MISMATCH');
 for(const root of trampolineRoots(proof)){
  if(!same(await fs.realpath(root),root))fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');
  const executablePath=path.join(root,'runtime','node.exe');
  if(!same(await fs.realpath(executablePath),executablePath))fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');
  const executable=await fs.lstat(executablePath);
  if(!executable.isFile()||executable.isSymbolicLink())fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');
 }
 const snapshot=await observe({schemaVersion:1,callerPid:process.pid,oldRoot,targetRoot,additionalCodeRoots:trampolineRoots(proof),connectionStateDir:config.deviceConnectionStateDir??path.dirname(config.stateDir),managedRoot:path.join(config.stateDir,'managed-browser'),legacyBrowserRoot:path.join(config.stateDir,'browsers'),visibleTerminalRoot:path.join(config.stateDir,'visible-terminal'),retiredPids:proof.retiredProcesses.map(r=>r.pid)});
 return verifyWindowsColdSnapshot(snapshot,{config,oldRoot,targetRoot,proof,startup});
}
