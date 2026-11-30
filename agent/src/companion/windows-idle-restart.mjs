import fs from 'node:fs/promises';
import path from 'node:path';
import {constants} from 'node:fs';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {windowsPowerShellChildEnv} from '../platform/windows-powershell-environment.mjs';
import {observeWindowsColdProcesses,validateWindowsColdProof,verifyWindowsColdBoundary} from './windows-cold-boundary.mjs';
import {inspectWindowsRepairHistory} from './windows-offline-fleet-repair.mjs';

const fail=()=>{throw updateError('UPDATE_CHANNEL_RECOVERY_REQUIRED');};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const ticks=value=>typeof value==='string'&&/^\d{16,20}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&path.win32.normalize(a).toLowerCase()===path.win32.normalize(b).toLowerCase();
const helper=fileURLToPath(new URL('../platform/windows-restart-scope.ps1',import.meta.url));
const powershell=()=>path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const restartDirectory=stateDir=>path.join(stateDir,'runtime-restart-evidence');
const evidenceFile=(stateDir,custodyId)=>path.join(restartDirectory(stateDir),custodyId+'.json');

function eligibleHost({config,context,root,digest}){
 return process.platform==='win32'&&process.arch==='x64'&&config.platform==='win32'&&config.runtimeRole==='desktop'&&
  context?.kind==='cloud'&&!context.orphaned&&context.digest===digest&&hex(digest)&&typeof root==='string'&&path.isAbsolute(root)&&
  same(process.execPath,path.join(root,'runtime','node.exe'))&&process.execArgv.length===0&&
  !Object.entries(process.env).some(([key,value])=>value&&['node_options','node_path'].includes(key.toLowerCase()));
}

export function readWindowsRestartScope(root,stateDir,bootstrapRoot){
 const executable=powershell();
 return new Promise((resolve,reject)=>{
  execFile(executable,['-NoProfile','-NonInteractive','-File',helper,'-RuntimeRoot',root,'-ConnectionStateDir',stateDir,...(bootstrapRoot?['-BootstrapTrampolineRoot',bootstrapRoot]:[])],
    {windowsHide:true,encoding:'utf8',timeout:6000,maxBuffer:4096,env:windowsPowerShellChildEnv(executable)},(error,stdout)=>{
   if(error){reject(updateError('WINDOWS_RESTART_SCOPE_UNAVAILABLE'));return;}
   try{resolve(validateScope(JSON.parse(stdout.replace(/^\uFEFF/,''))));}catch(error){reject(error);}
  });
 });
}

function validateScope(scope){
 if(!exact(scope,['version','ownerSid','sessionId','taskSha256','trampolineRoot','bootTimeTicks','schedulerPid','schedulerStartTicks'])||scope.version!==1||
  typeof scope.ownerSid!=='string'||!/^S-1-5-(?:\d+-){1,13}\d+$/.test(scope.ownerSid)||!Number.isSafeInteger(scope.sessionId)||scope.sessionId<1||
  !hex(scope.taskSha256)||typeof scope.trampolineRoot!=='string'||!path.win32.isAbsolute(scope.trampolineRoot)||!ticks(scope.bootTimeTicks)||!ticks(scope.schedulerStartTicks)||!Number.isSafeInteger(scope.schedulerPid)||scope.schedulerPid<1||BigInt(scope.schedulerStartTicks)<BigInt(scope.bootTimeTicks))fail();
 return scope;
}

async function requirePrivateDirectory(directory){
 for(let current=directory;;current=path.dirname(current)){
  const stat=await fs.lstat(current);
  if(!stat.isDirectory()||stat.isSymbolicLink()||current===directory&&!ownerModeMatches(stat))fail();
  if(path.dirname(current)===current)break;
 }
}

async function readExact(file,limit){
 await requirePrivateDirectory(path.dirname(file));
 const before=await fs.lstat(file);
 if(!before.isFile()||before.isSymbolicLink()||before.size<1||before.size>limit||!ownerModeMatches(before))fail();
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
  const sameStat=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs;
  const opened=await handle.stat();
  if(!opened.isFile()||!sameStat(before,opened))fail();
  const buffer=Buffer.alloc(before.size+1),{bytesRead}=await handle.read(buffer,0,buffer.length,0);
  const current=await fs.lstat(file);
  if(bytesRead!==before.size||current.isSymbolicLink()||!sameStat(before,current)||!sameStat(before,await handle.stat()))fail();
  return buffer.subarray(0,bytesRead);
 }finally{await handle.close();}
}

export function makeWindowsRestartBirthProof(snapshot,scope,root,runtimePid,selfPid=process.pid){
 validateScope(scope);
 const ownNode=path.join(root,'runtime','node.exe');
 const trampolineRoot=scope.trampolineRoot,distinct=!same(trampolineRoot,root);
 if(snapshot?.kind!=='windows-kernel-process-snapshot-v1'||snapshot.schemaVersion!==1||snapshot.ownerSid!==scope.ownerSid||
  !same(snapshot.oldRoot,root)||!same(snapshot.targetRoot,root)||!Array.isArray(snapshot.additionalCodeRoots)||snapshot.additionalCodeRoots.length!==(distinct?1:0)||
  (distinct?!same(snapshot.additionalCodeRoots[0],trampolineRoot)||!same(snapshot.startupTrampolineRoot,trampolineRoot):Object.hasOwn(snapshot,'startupTrampolineRoot'))||
  !Array.isArray(snapshot.processes)||snapshot.processes.length>16384)fail();
 const find=pid=>{
  const found=snapshot.processes.filter(row=>row.pid===pid);
  if(found.length!==1)fail();
  return found[0];
 };
 const host=find(selfPid),runtime=find(runtimePid),monitor=find(host.parentPid),launcher=find(monitor.parentPid),native=find(snapshot.helperPid);
 if(runtime.parentPid!==selfPid||native.parentPid!==selfPid||!same(native.executable,powershell())||native.commandKind!=='cold_helper'||
  !same(native.entrypoint,path.join(root,'src','platform','windows-cold-boundary.ps1'))||!same(host.executable,ownNode)||!same(runtime.executable,ownNode)||
  !same(monitor.executable,path.join(trampolineRoot,'runtime','node.exe'))||monitor.commandKind!=='target_monitor'||!same(monitor.entrypoint,path.join(trampolineRoot,'scripts','start-device.mjs'))||
  !same(launcher.executable,powershell())||launcher.commandKind!=='target_launcher'||!same(launcher.entrypoint,path.join(trampolineRoot,'native','windows','launch-device.ps1'))||
  [host,runtime,monitor,launcher,native].some(row=>row.ownerSid!==scope.ownerSid||row.sessionId!==scope.sessionId||!ticks(row.creationTicks))||
  launcher.parentPid!==scope.schedulerPid||BigInt(scope.schedulerStartTicks)>BigInt(launcher.creationTicks)||
  !(BigInt(launcher.creationTicks)<=BigInt(monitor.creationTicks)&&BigInt(monitor.creationTicks)<=BigInt(host.creationTicks)&&BigInt(host.creationTicks)<=BigInt(runtime.creationTicks)))fail();
 // The same canonical launcher can survive a child crash and start the new
 // monitor. V1 still independently verifies the new launcher and rejects all
 // other old actors. Only effect-bearing old generations must retire.
 const retiredProcesses=[[monitor,distinct?'trampoline_monitor':'monitor'],[host,'host'],[runtime,'runtime']].map(([row,role])=>({pid:row.pid,creationTicks:row.creationTicks,ownerSid:row.ownerSid,executable:row.executable,role}));
 return validateWindowsColdProof({schemaVersion:1,kind:'windows-cold-process-proof-v1',ownerSid:scope.ownerSid,sessionId:scope.sessionId,retiredProcesses});
}

async function verifyWindowsRestartTrampoline(scope,root,trampoline){
 if(same(scope.trampolineRoot,root))return null;
 if(!same(scope.trampolineRoot,trampoline?.input?.root)||typeof trampoline.verify!=='function')fail();
 const verified=await trampoline.verify(trampoline.input);
 if(!same(verified?.runtimeRoot,scope.trampolineRoot)||!hex(verified.releaseDigest)||!hex(verified.treeDigest)||!/^[a-f0-9]{40}$/.test(verified.sourceCommit??''))fail();
 return {root:verified.runtimeRoot,digest:verified.releaseDigest,treeDigest:verified.treeDigest,sourceCommit:verified.sourceCommit};
}

export async function captureWindowsIdleRestartEvidence({config,stateDir,state,context,descriptor,trampoline,assertHeld}){
 const {runtimeRoot:root,releaseDigest:digest,custodyId,runtimeRole,pid}=descriptor;
 if(!eligibleHost({config,context,root,digest})||!uuid(custodyId)||!Number.isSafeInteger(pid)||pid<1||
  runtimeRole&&runtimeRole!=='desktop'||!same(descriptor.input?.root,root))return false;
 assertHeld();
 const scope=await readWindowsRestartScope(root,stateDir,trampoline?.input?.root);
 const trampolineRelease=await verifyWindowsRestartTrampoline(scope,root,trampoline);
 const snapshot=await observeWindowsColdProcesses({schemaVersion:1,callerPid:process.pid,oldRoot:root,targetRoot:root,
  additionalCodeRoots:trampolineRelease?[trampolineRelease.root]:[],...(trampolineRelease&&{startupTrampolineRoot:trampolineRelease.root}),connectionStateDir:stateDir,managedRoot:path.join(config.stateDir,'managed-browser'),
  legacyBrowserRoot:path.join(config.stateDir,'browsers'),visibleTerminalRoot:path.join(config.stateDir,'visible-terminal'),retiredPids:[pid]});
 const proof=makeWindowsRestartBirthProof(snapshot,scope,root,pid);
 assertHeld();
 if(context.orphaned)fail();
 const record={version:1,custodyId,digest,root,deviceId:state.deviceId,accountId:state.accountId,channel:state.channel,
  highestSequence:state.highestSequence,highestDigest:state.highestDigest,scope,proof,trampolineRelease};
 await fs.mkdir(restartDirectory(stateDir),{mode:0o700,recursive:true});
 await requirePrivateDirectory(restartDirectory(stateDir));
 const handle=await fs.open(evidenceFile(stateDir,custodyId),'wx',0o600);
 try{await handle.writeFile(JSON.stringify({...record,checksum:sha256(canonical(record))})+'\n');await handle.sync();}finally{await handle.close();}
 await syncDirectory(restartDirectory(stateDir));
 assertHeld();
 return true;
}

async function requireSettledDispatch(stateDir,history){
 if(!Array.isArray(history.frozenIdempotency)||history.frozenIdempotency.length!==0||!Array.isArray(history.dispatch))fail();
 for(const entry of history.dispatch){
  if(!entry||typeof entry.name!=='string'||!(/^[a-f0-9]{64}\.json$/).test(entry.name)||!hex(entry.sha256))fail();
  const bytes=await readExact(path.join(stateDir,'runtime-dispatch',entry.name),2048),row=JSON.parse(bytes.toString('utf8'));
  if(sha256(bytes)!==entry.sha256||row.state!=='completed'||!hex(row.resultSha256))fail();
 }
}

export function validateWindowsRestartBirth(record,state){
 const {input,digest,custodyId}=state.selected??{},root=input?.root;
 if(state.transition!==null||!uuid(custodyId)||!hex(digest))fail();
 const {checksum,...birth}=record??{};
 if(checksum!==sha256(canonical(birth))||
  !exact(birth,['version','custodyId','digest','root','deviceId','accountId','channel','highestSequence','highestDigest','scope','proof','trampolineRelease'])||birth.version!==1||
  birth.custodyId!==custodyId||birth.digest!==digest||!same(birth.root,root)||birth.deviceId!==state.deviceId||birth.accountId!==state.accountId||
  birth.channel!==state.channel||birth.highestSequence!==state.highestSequence||birth.highestDigest!==state.highestDigest)fail();
 validateScope(birth.scope);validateWindowsColdProof(birth.proof);
 const distinct=!same(birth.scope.trampolineRoot,root),trampoline=birth.trampolineRelease;
 if(distinct?(!exact(trampoline,['root','digest','treeDigest','sourceCommit'])||!same(trampoline.root,birth.scope.trampolineRoot)||
    !hex(trampoline.digest)||!hex(trampoline.treeDigest)||!/^[a-f0-9]{40}$/.test(trampoline.sourceCommit??'')):trampoline!==null)fail();
 if(birth.proof.ownerSid!==birth.scope.ownerSid||birth.proof.sessionId!==birth.scope.sessionId||
  birth.proof.retiredProcesses.map(row=>row.role).join(',')!==(distinct?'trampoline_monitor,host,runtime':'monitor,host,runtime')||
  !same(birth.proof.retiredProcesses[0].executable,path.join(birth.scope.trampolineRoot,'runtime','node.exe')))fail();
 return birth;
}

async function assertReceiptMissing(stateDir,custodyId){
 const directory=path.join(stateDir,'runtime-custody');
 await requirePrivateDirectory(directory);
 try{await fs.lstat(path.join(directory,custodyId+'.json'));}catch(error){if(error.code==='ENOENT')return;throw error;}
 fail();
}

// A boot transition is not clean retirement. Accept a later boot only with
// the exact prior birth proof, unchanged owner/task/trampoline and a fresh
// native Scheduler/process observation. Never infer death from elapsed time.
function restartScopeKind(birth,current){
 validateScope(current);
 if(canonical(current)===canonical(birth.scope))return 'same_boot';
 const prior=birth.scope,boot=BigInt(current.bootTimeTicks);
 if(current.ownerSid!==prior.ownerSid||current.taskSha256!==prior.taskSha256||
   !same(current.trampolineRoot,prior.trampolineRoot)||boot<=BigInt(prior.bootTimeTicks)||
   boot<=BigInt(prior.schedulerStartTicks)||
   birth.proof.retiredProcesses.some(row=>BigInt(row.creationTicks)>=boot))fail();
 return 'new_boot';
}

// Different from a clean-retirement receipt: this proves only a narrowly
// observed idle predecessor for the exact retained release, with native
// process absence and unchanged settled journals even after a later boot.
export async function proveWindowsIdleRestart({config,stateDir,state,context,trampoline,assertHeld},{eligible=eligibleHost,readScope=readWindowsRestartScope,verifyBoundary=verifyWindowsColdBoundary,inspectHistory=inspectWindowsRepairHistory}={}){
 const {input,digest,custodyId}=state.selected??{},root=input?.root;
 if(state.transition!==null||!eligible({config,context,root,digest})||!uuid(custodyId))fail();
 assertHeld();
 const channelFile=path.join(stateDir,'release-channel.json'),birthFile=evidenceFile(stateDir,custodyId);
 const [channelBytes,birthBytes]=await Promise.all([readExact(channelFile,262144),readExact(birthFile,16384)]);
 const original=JSON.parse(channelBytes.toString('utf8'));
 if(sha256(canonical(original))!==sha256(canonical(state)))fail();
 const birth=validateWindowsRestartBirth(JSON.parse(birthBytes.toString('utf8')),state);
 let historyDigest=null,observedScope=null;
 for(let sample=0;sample<2;sample++){
  assertHeld();
  await assertReceiptMissing(stateDir,custodyId);
  const scope=await readScope(root,stateDir,trampoline?.input?.root);
  const kind=restartScopeKind(birth,scope),scopeDigest=sha256(canonical(scope));
  if(context.orphaned||(observedScope!==null&&observedScope!==scopeDigest)||
    canonical(await verifyWindowsRestartTrampoline(scope,root,trampoline))!==canonical(birth.trampolineRelease))fail();
  observedScope=scopeDigest;
  const boundary=await verifyBoundary({config,oldRoot:root,targetRoot:root,proof:birth.proof,startup:true,verifiedTrampolineRoot:birth.trampolineRelease?.root??null,
   ...(kind==='new_boot'?{restartScope:scope}:{}),observe:async request=>{
   const snapshot=await observeWindowsColdProcesses(request);
   const host=snapshot.processes.find(row=>row.pid===process.pid),monitor=snapshot.processes.find(row=>row.pid===host?.parentPid);
   const launcher=snapshot.processes.find(row=>row.pid===monitor?.parentPid);
   if(!launcher||launcher.parentPid!==scope.schedulerPid||!ticks(launcher.creationTicks)||
    BigInt(scope.schedulerStartTicks)>BigInt(launcher.creationTicks))fail();
   return snapshot;
  }});
  // Do not pass a cold boundary to the history inspector: its operator-only
  // frozen-idempotency path is deliberately unavailable on automatic startup.
  const history=await inspectHistory(config,stateDir);
  await requireSettledDispatch(stateDir,history);
  if(boundary.ownerSid!==birth.scope.ownerSid||boundary.sessionId!==scope.sessionId||
   !channelBytes.equals(await readExact(channelFile,262144))||!birthBytes.equals(await readExact(birthFile,16384)))fail();
  const observedHistory=sha256(canonical(history));
  if(historyDigest!==null&&historyDigest!==observedHistory)fail();
  historyDigest=observedHistory;
 }
 await assertReceiptMissing(stateDir,custodyId);
 assertHeld();
 if(context.orphaned)fail();
 return true;
}
