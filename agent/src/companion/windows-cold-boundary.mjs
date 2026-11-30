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
// Scheduler ancestry can include Windows service accounts. Accept their exact
// observed process SIDs without widening the signed proof owner's account gate.
const processOwnerSid=v=>sid(v)||['S-1-5-18','S-1-5-19','S-1-5-20'].includes(v);
const helper=fileURLToPath(new URL('../platform/windows-cold-boundary.ps1',import.meta.url));
const coordinatorProofKind='windows-already-offline-coordinator-proof-v2';
const planHashes=['channelSha256','offerSha256','requestSha256','coordinatorSha256'];
const trampolineRoots=proof=>proof.kind===coordinatorProofKind
 ?[]
 :[...new Set(proof.retiredProcesses.filter(r=>r.role==='trampoline_monitor').map(r=>path.win32.dirname(path.win32.dirname(r.executable))))];
export function validateWindowsCoordinatorProof(proof,{repairId,deviceId,accountId,oldRoot,targetRoot,channelSha256,offerSha256}={}){
 const canonicalPath=v=>typeof v==='string'&&/^[A-Za-z]:\\[^\x00-\x1f"]+$/.test(v)&&path.win32.normalize(v)===v;
 const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
 const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 if(!exact(proof,['schemaVersion','kind','ownerSid','sessionId','repairId','deviceId','accountId','oldRoot','trampolineRoot','targetRoot',...planHashes])||proof.schemaVersion!==2||proof.kind!==coordinatorProofKind||!sid(proof.ownerSid)||!Number.isSafeInteger(proof.sessionId)||proof.sessionId<1||!uuid(proof.repairId)||!uuid(proof.deviceId)||![proof.accountId,...planHashes.map(k=>proof[k])].every(hex)||![proof.oldRoot,proof.trampolineRoot,proof.targetRoot].every(canonicalPath)||same(proof.oldRoot,proof.targetRoot)||!same(proof.oldRoot,proof.trampolineRoot))fail('WINDOWS_COLD_COORDINATOR_PROOF_REQUIRED');
 for(const [key,value] of Object.entries({repairId,deviceId,accountId,oldRoot,targetRoot,channelSha256,offerSha256}))if(value!==undefined&&(['oldRoot','targetRoot'].includes(key)?!same(value,proof[key]):value!==proof[key]))fail('WINDOWS_COLD_COORDINATOR_PROOF_MISMATCH');
 return proof;
}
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
  const timer=setTimeout(()=>{child.kill();finish(Object.assign(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'),{details:{stage:'helper_timeout'}}));},20000);
  child.on('error',()=>finish(Object.assign(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'),{details:{stage:'helper_launch'}})));child.stdout.on('data',chunk=>{size+=chunk.length;if(size>4*1024*1024){child.kill();finish(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'));}else stdout+=chunk;});child.stderr.on('data',chunk=>{if(diagnostic.length<512)diagnostic+=chunk.toString().slice(0,512-diagnostic.length);});child.stdin.on('error',()=>{});
  child.on('close',code=>{if(code!==0){let r;try{r=JSON.parse(diagnostic.trim());}catch{}const stages=['input_validation','coordinator_proof','kernel_query','owner_query','role_projection','socket_query'],types=['System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException','System.Management.Automation.ParameterBindingException','System.UnauthorizedAccessException','System.ArgumentException','Microsoft.Management.Infrastructure.CimException','UNCLASSIFIED'],ids=['INPUT','PARENT','CALLER','PROCESS_LIMIT','OWNER_UNAVAILABLE','CREATION_UNAVAILABLE','CODE_UNAVAILABLE','ROOT','NATIVE_ACTOR_UNCONFIRMED','COORDINATOR_PROOF','COORDINATOR_TASK','UNCLASSIFIED'];const details=r?.code==='WINDOWS_COLD_OBSERVATION_UNAVAILABLE'&&stages.includes(r.stage)&&types.includes(r.exceptionType)&&ids.includes(r.errorId)&&Number.isInteger(r.line)&&r.line>=0&&r.line<20000?{stage:r.stage,exceptionType:r.exceptionType,errorId:r.errorId,line:r.line}:{stage:'helper_launch'};return finish(Object.assign(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'),{details}));}try{finish(null,JSON.parse(stdout.replace(/^\uFEFF/,'')));}catch{finish(updateError('WINDOWS_COLD_OBSERVATION_UNAVAILABLE'));}});child.stdin.end(JSON.stringify(input));
 });
}
// Pure validation is exercised with source tests; production always observes
// the actual kernel using the fixed helper above. It never accepts CLI-supplied
// process snapshots, clean-custody assertions or executable exclusions.
export function verifyWindowsColdSnapshot(snapshot,{config,oldRoot,targetRoot,proof,startup=false,verifiedTrampolineRoot=null,restartScope=null,selfPid=process.pid}={}){
 const coordinator=proof?.kind===coordinatorProofKind;
 let currentSession=proof?.sessionId;
 if(coordinator){
  validateWindowsCoordinatorProof(proof,{oldRoot,targetRoot});
  const observed=snapshot?.coordinator;
  if(!exact(observed,['repairId','requestSha256','coordinatorSha256','phase','sessionId'])||observed.repairId!==proof.repairId||observed.requestSha256!==proof.requestSha256||observed.coordinatorSha256!==proof.coordinatorSha256||observed.phase!==(startup?'startup':'commit')||!Number.isSafeInteger(observed.sessionId)||observed.sessionId<1||!startup&&observed.sessionId!==proof.sessionId)fail('WINDOWS_COLD_COORDINATOR_OBSERVATION_REQUIRED');
  // An exact target Scheduler startup may occur after a fresh owner sign-in.
  currentSession=observed.sessionId;
 }else validateWindowsColdProof(proof);
 const retired=coordinator?[]:proof.retiredProcesses;
 // Only the same-release native restart caller supplies this independently
 // sampled new-boot scope. Signed operator repair keeps its original contract.
 if(restartScope!==null){
  const tick=v=>typeof v==='string'&&/^\d{16,20}$/.test(v);
  if(!startup||coordinator||!same(oldRoot,targetRoot)||restartScope.ownerSid!==proof.ownerSid||
    !Number.isSafeInteger(restartScope.sessionId)||restartScope.sessionId<1||
    !Number.isSafeInteger(restartScope.schedulerPid)||restartScope.schedulerPid<1||
    !tick(restartScope.bootTimeTicks)||!tick(restartScope.schedulerStartTicks)||
    BigInt(restartScope.schedulerStartTicks)<BigInt(restartScope.bootTimeTicks)||
    retired.some(row=>BigInt(row.creationTicks)>=BigInt(restartScope.bootTimeTicks)))fail('WINDOWS_COLD_IDENTITY_MISMATCH');
  currentSession=restartScope.sessionId;
 }
 for(const r of retired){if(['opaque_owner_actor','trampoline_monitor'].includes(r.role))continue;const expected=['monitor','host','runtime','candidate'].includes(r.role)?path.join(oldRoot,'runtime','node.exe'):null;const system=path.join(process.env.SystemRoot??'C:\\Windows','System32');if(expected?!same(r.executable,expected):!['conhost.exe','OpenConsole.exe','cmd.exe','wscript.exe','cscript.exe','WindowsPowerShell/v1.0/powershell.exe'].some(n=>same(r.executable,path.join(system,n))))fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');}
 // Generic cold repair treats extra roots as exclusions. Same-release startup
 // can bind the caller's separately verified signed task trampoline to v1.
 const additionalRoots=trampolineRoots(proof),sampledRoots=snapshot?.additionalCodeRoots??[];
 if(!Array.isArray(sampledRoots)||sampledRoots.length!==additionalRoots.length||additionalRoots.some((root,i)=>!same(root,sampledRoots[i])))fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 if(verifiedTrampolineRoot!==null&&(!startup||coordinator||!same(oldRoot,targetRoot)||additionalRoots.length!==1||
   !same(verifiedTrampolineRoot,additionalRoots[0])||!same(verifiedTrampolineRoot,snapshot?.startupTrampolineRoot)))fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 if(verifiedTrampolineRoot===null&&Object.hasOwn(snapshot??{},'startupTrampolineRoot'))fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 if(snapshot?.schemaVersion!==1||snapshot.kind!=='windows-kernel-process-snapshot-v1'||snapshot.ownerSid!==proof.ownerSid||!same(snapshot.oldRoot,oldRoot)||!same(snapshot.targetRoot,targetRoot)||!same(snapshot.connectionStateDir,config.deviceConnectionStateDir??path.dirname(config.stateDir))||!same(snapshot.visibleTerminalRoot,path.join(config.stateDir,'visible-terminal'))||!Array.isArray(snapshot.processes)||snapshot.processes.length>16384)fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 const rows=snapshot.processes,byPid=new Map();for(const r of rows){if(!Number.isSafeInteger(r.pid)||byPid.has(r.pid)||!Number.isSafeInteger(r.parentPid)||!processOwnerSid(r.ownerSid)||!Number.isSafeInteger(r.sessionId)||!/^\d{16,20}$/.test(r.creationTicks??'')||typeof r.executable!=='string'||!['other','cold_helper','target_monitor','target_launcher'].includes(r.commandKind)||![r.oldCodeReference,r.targetCodeReference,r.profileReference,r.terminalReference].every(v=>typeof v==='boolean')||r.entrypoint!==null&&typeof r.entrypoint!=='string'||Object.hasOwn(r,'commandLine'))fail('WINDOWS_COLD_OBSERVATION_UNAVAILABLE');byPid.set(r.pid,r);}
 const own=byPid.get(selfPid),native=path.join(targetRoot,'runtime','node.exe');if(!own||own.ownerSid!==proof.ownerSid||own.sessionId!==currentSession||!same(own.executable,native))fail('WINDOWS_COLD_EXECUTABLE_MISMATCH');
 const helperRow=byPid.get(snapshot.helperPid),expectedHelper=path.join(targetRoot,'src','platform','windows-cold-boundary.ps1');
 if(!helperRow||helperRow.parentPid!==selfPid||helperRow.ownerSid!==proof.ownerSid||coordinator&&helperRow.sessionId!==currentSession||!same(helperRow.executable,path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'))||helperRow.commandKind!=='cold_helper'||!same(helperRow.entrypoint,expectedHelper))fail('WINDOWS_COLD_HELPER_MISMATCH');
 const allowed=new Set([selfPid,snapshot.helperPid]);
 if(startup){
  const parentRoot=verifiedTrampolineRoot??targetRoot;
  const monitor=byPid.get(own.parentPid),worker=path.join(parentRoot,'scripts','start-device.mjs');if(!monitor||monitor.ownerSid!==proof.ownerSid||monitor.sessionId!==currentSession||!same(monitor.executable,path.join(parentRoot,'runtime','node.exe'))||monitor.commandKind!=='target_monitor'||!same(monitor.entrypoint,worker))fail('WINDOWS_COLD_PARENT_NOT_VERIFIED');allowed.add(monitor.pid);
  const launcher=byPid.get(monitor.parentPid),ps=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),script=path.join(parentRoot,'native','windows','launch-device.ps1');
  if(!launcher||launcher.ownerSid!==proof.ownerSid||launcher.sessionId!==currentSession||!same(launcher.executable,ps)||launcher.commandKind!=='target_launcher'||!same(launcher.entrypoint,script))fail('WINDOWS_COLD_LAUNCHER_NOT_VERIFIED');allowed.add(launcher.pid);
  if(restartScope!==null&&(
    helperRow.sessionId!==currentSession||launcher.parentPid!==restartScope.schedulerPid||
    BigInt(launcher.creationTicks)<BigInt(restartScope.schedulerStartTicks)||
    BigInt(monitor.creationTicks)<BigInt(launcher.creationTicks)||
    BigInt(own.creationTicks)<BigInt(monitor.creationTicks)||
    BigInt(helperRow.creationTicks)<BigInt(own.creationTicks)))fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 }
 for(const r of retired)if(byPid.get(r.pid)?.creationTicks===r.creationTicks)fail('WINDOWS_COLD_OLD_GENERATION_ALIVE');
 if(!Number.isSafeInteger(snapshot.meshSocketBlockers)||snapshot.meshSocketBlockers!==0)fail('WINDOWS_COLD_GLOBAL_PORT_ACTIVE');
 for(const row of rows){if(row.terminalReference)fail('WINDOWS_COLD_TERMINAL_PROCESS_ALIVE');if(allowed.has(row.pid))continue;if(contains(oldRoot,row.executable)||contains(targetRoot,row.executable)||additionalRoots.some(root=>contains(root,row.executable))||row.oldCodeReference||row.targetCodeReference)fail('WINDOWS_COLD_OWNED_PROCESS_ALIVE');if(row.profileReference)fail('WINDOWS_COLD_PROFILE_PROCESS_ALIVE');}
 const coordinatorEvidence=coordinator?{coordinatorMode:'already-offline',coordinatorRepairId:proof.repairId}:{};
 return {kind:'observed-windows-cold-boundary',ownerSid:snapshot.ownerSid,sessionId:own.sessionId,retiredProcesses:retired,observedAt:new Date().toISOString(),oldOwnedProcesses:0,browserProfileProcesses:0,visibleTerminalProcesses:0,globalMeshSocketBlockers:0,cleanRuntimeCustodyClaimed:false,...coordinatorEvidence};
}
export async function verifyWindowsColdBoundary({config,oldRoot,targetRoot,proof,startup=false,verifiedTrampolineRoot=null,restartScope=null,observe=observeWindowsColdProcesses}={}){
 if(process.platform!=='win32'||process.arch!=='x64'||process.execArgv.length||Object.entries(process.env).some(([k,v])=>['node_options','node_path'].includes(k.toLowerCase())&&v))fail('WINDOWS_COLD_WINDOWS_REQUIRED');
 const coordinator=proof?.kind===coordinatorProofKind;
 if(coordinator)validateWindowsCoordinatorProof(proof,{oldRoot,targetRoot});else validateWindowsColdProof(proof);
 const additionalRoots=trampolineRoots(proof);
 if(verifiedTrampolineRoot!==null&&(!startup||coordinator||!same(oldRoot,targetRoot)||additionalRoots.length!==1||!same(verifiedTrampolineRoot,additionalRoots[0])))fail('WINDOWS_COLD_IDENTITY_MISMATCH');
 if(!same(await fs.realpath(process.execPath),path.join(targetRoot,'runtime','node.exe')))fail('WINDOWS_COLD_EXECUTABLE_MISMATCH');
 for(const root of additionalRoots){
  if(!same(await fs.realpath(root),root))fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');
  const executablePath=path.join(root,'runtime','node.exe');
  if(!same(await fs.realpath(executablePath),executablePath))fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');
  const executable=await fs.lstat(executablePath);
  if(!executable.isFile()||executable.isSymbolicLink())fail('WINDOWS_COLD_PROOF_CODE_MISMATCH');
 }
 const coordinatorRequest=coordinator?{coordinatorProof:proof,coordinatorPhase:startup?'startup':'commit'}:{};
 const trampolineRequest=verifiedTrampolineRoot===null?{}:{startupTrampolineRoot:verifiedTrampolineRoot};
 const snapshot=await observe({schemaVersion:coordinator?2:1,callerPid:process.pid,oldRoot,targetRoot,additionalCodeRoots:additionalRoots,connectionStateDir:config.deviceConnectionStateDir??path.dirname(config.stateDir),managedRoot:path.join(config.stateDir,'managed-browser'),legacyBrowserRoot:path.join(config.stateDir,'browsers'),visibleTerminalRoot:path.join(config.stateDir,'visible-terminal'),retiredPids:coordinator?[]:proof.retiredProcesses.map(r=>r.pid),...coordinatorRequest,...trampolineRequest});
 return verifyWindowsColdSnapshot(snapshot,{config,oldRoot,targetRoot,proof,startup,verifiedTrampolineRoot,restartScope});
}
