// Same-user, stopped-service recovery for the Mac's historical update-readiness
// records. It never clears journals, grants control, or stops a running process.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import {DeviceAuthority} from '../device-authority.mjs';
import {readLocalControl} from '../authorization/local-consent.mjs';
import {verifyReleaseOffer,verifyRetainedReleaseOffer} from '../updates/release-offer.mjs';
import {verifyExecutableReleaseTree} from '../updates/executable-release.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {loadInstalledHostConfig} from './bootstrap-config.mjs';
import {inspectColdMacHistoricalReadiness} from '../updates/cold-mac-history.mjs';

const execFile=promisify(execFileCallback);
const fail=code=>{throw updateError(code);};
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export const macColdRepairDeviceId='944ba56a-aa36-4e55-90d5-e3c143c5f5d5';
export const macColdRepairPreviousSource='cc6df48d8bf1b12a1f8076e62d208dfc9dc3c5dd';
export const macColdRepairSeq13Source='ff676a0d43bfcb731d00ecf7645c311cf4fb1643';
const knownPreviousSource=source=>source===macColdRepairPreviousSource||source===macColdRepairSeq13Source;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const digest=v=>sha256(canonical(v));
const wire=v=>JSON.stringify({...v,checksum:digest(v)})+'\n';
const owned=(s,uid=process.getuid?.())=>s.isFile()&&!s.isSymbolicLink()&&s.uid===uid&&ownerModeMatches(s);
const recordDir=stateDir=>path.join(stateDir,'operator-cold-repairs-mac');
const recordFile=(stateDir,id)=>path.join(recordDir(stateDir),id+'.json');
const activeHoldFile=stateDir=>path.join(recordDir(stateDir),'active-hold.json');
const plistFile=home=>path.join(home,'Library','LaunchAgents','com.komlan.computer-agent.plist');
const selectedShape=value=>exact(value,['input','digest','custodyId'])&&uuid(value.custodyId)||exact(value,['input','digest','operatorRepairId'])&&uuid(value.operatorRepairId);
async function ensureRecordDir(stateDir,{create=false}={}){const dir=recordDir(stateDir);if(create)await fs.mkdir(dir,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});const st=await fs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid?.()||!ownerModeMatches(st))fail('MAC_REPAIR_DIRECTORY_INVALID');}

async function bytes(file,{optional=false,max=16*1024*1024,uid=process.getuid?.()}={}){
 let handle;
 try{
  const st=await fs.lstat(file);
  if(!owned(st,uid)||st.size>max)fail('MAC_REPAIR_FILE_INVALID');
  handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  const opened=await handle.stat();
  if(opened.dev!==st.dev||opened.ino!==st.ino||opened.size!==st.size||opened.mtimeMs!==st.mtimeMs||opened.ctimeMs!==st.ctimeMs)fail('MAC_REPAIR_FILE_CHANGED');
  const data=await handle.readFile(),after=await handle.stat(),now=await fs.lstat(file);
  if(data.length!==st.size||after.size!==st.size||after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs||now.dev!==st.dev||now.ino!==st.ino||now.isSymbolicLink())fail('MAC_REPAIR_FILE_CHANGED');
  return data;
 }catch(e){if(optional&&e.code==='ENOENT')return null;throw e;}finally{await handle?.close();}
}
async function json(file,options){const raw=await bytes(file,options);if(raw===null)return null;try{return JSON.parse(raw);}catch{fail('MAC_REPAIR_FILE_INVALID');}}
async function names(dir){try{const st=await fs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||!ownerModeMatches(st))fail('MAC_REPAIR_DIRECTORY_INVALID');return (await fs.readdir(dir)).sort();}catch(e){if(e.code==='ENOENT')return [];throw e;}}
async function snapshotFiles(dir,check,{required=false}={}){if(required){const st=await fs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||!ownerModeMatches(st))fail('MAC_REPAIR_DIRECTORY_INVALID');}const out=[];for(const name of await names(dir)){if(!/^[a-f0-9-]{8,80}(?:\.json\.hold)?\.json$/.test(name))fail('MAC_REPAIR_HISTORY_INVALID');const raw=await bytes(path.join(dir,name),{max:2*1024*1024});let value;try{value=JSON.parse(raw);}catch{fail('MAC_REPAIR_HISTORY_INVALID');}const row={name,sha256:sha256(raw)};check(value,name,row.sha256);out.push(row);}return out;}
function role(config){if(config?.platform!=='darwin'||config.runtimeRole!=='desktop'||config.deviceAuthorityKey!=='personal-commands:darwin:'+os.homedir()||!path.isAbsolute(config.stateDir??'')||!path.isAbsolute(config.killSwitchFile??''))fail('MAC_REPAIR_DESKTOP_REQUIRED');}
function channel(raw,{allowStrandedStage=false}={}){
 const {checksum,...body}=raw??{};
 if(!exact(body,['schemaVersion','accountId','deviceId','channel','highestSequence','highestDigest','selected','transition'])||checksum!==digest(body)||body.schemaVersion!==1||!hex(body.accountId)||!uuid(body.deviceId)||!Number.isSafeInteger(body.highestSequence)||body.highestSequence<1||!hex(body.highestDigest)||!selectedShape(body.selected))fail('MAC_REPAIR_CHANNEL_INVALID');
 if(body.transition!==null&&(!allowStrandedStage||!exact(body.transition,['from','to','phase'])||body.transition.phase!=='staged'||!selectedShape(body.transition.from)||digest(body.transition.from)!==digest(body.selected)||!exact(body.transition.to,['input','digest'])||!exact(body.transition.to.input,['root','envelope'])||typeof body.transition.to.input.root!=='string'||!path.isAbsolute(body.transition.to.input.root)||!hex(body.transition.to.digest)||body.transition.to.digest!==body.highestDigest))fail('MAC_REPAIR_CHANNEL_INVALID');
 return body;
}
function context(connection,trust,state){return {...trust,deviceId:connection.deviceId,platform:'darwin',arch:process.arch,highestSequence:state.highestSequence,highestDigest:state.highestDigest};}
function verifiedStrandedStage(state,connection,trust,old){
 if(state.transition===null)return null;
 const staged=verifyRetainedReleaseOffer(state.transition.to.input.envelope,context(connection,trust,state),state.transition.to.digest);
 if(staged.manifest.sequence!==state.highestSequence||staged.digest!==state.highestDigest||staged.manifest.sequence<=old.manifest.sequence||staged.manifest.sourceCommit===old.manifest.sourceCommit||staged.artifact.platform!=='darwin')fail('MAC_REPAIR_PRIOR_TRANSITION_INVALID');
 return staged;
}
function connectionIdentity(c){if(!uuid(c?.deviceId)||typeof c.url!=='string'||typeof c.token!=='string'||c.token.length<24)fail('MAC_REPAIR_IDENTITY_INVALID');return digest({deviceId:c.deviceId,url:c.url,tokenHash:sha256(c.token)});}
function inside(root,file){return file===root||file.startsWith(root+path.sep);}

// A signed, exact-device recovery can preserve old, irrecoverably unknown
// dispatches as historical tombstones. This does not claim effect completion,
// permit replay, or establish current runtime custody.
export const macUnknownRecoveryPrefix='targeted-v1-mac-unknown-';
function validateUnknownRows(rows){
 if(!Array.isArray(rows)||rows.length>64||rows.some((r,i)=>!exact(r,['name','sha256'])||
    !/^[a-f0-9]{64}\.json$/.test(r.name)||!hex(r.sha256)||i>0&&rows[i-1].name>=r.name))fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
 return rows;
}
function validDispatch(r,n){
 return r.version===1&&r.jobSha256+'.json'===n&&hex(r.jobSha256)&&hex(r.dispatchSha256)&&Number.isSafeInteger(r.generation)&&r.generation>=1&&
  (r.resultSha256===undefined||hex(r.resultSha256))&&Object.keys(r).every(k=>['version','jobSha256','dispatchSha256','generation','state','resultSha256'].includes(k));
}
export async function inspectMacHistoricalUnknown(stateDir){
 const unknown=[];
 await snapshotFiles(path.join(stateDir,'runtime-dispatch'),(r,n,sha)=>{
  if(!validDispatch(r,n))fail('MAC_REPAIR_RPC_UNCONFIRMED');
  if(r.state==='completed')return;
  if(r.state!=='unknown'||r.resultSha256!==undefined)fail('MAC_REPAIR_RPC_UNCONFIRMED');
  unknown.push({name:n,sha256:sha});
 },{required:true});
 return validateUnknownRows(unknown);
}
export function macUnknownRecoveryId(rows){
 validateUnknownRows(rows);
 if(!rows.length)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
 return macUnknownRecoveryPrefix+digest(rows);
}
function checkUnknownDisposition(target,rows,deviceId){
 validateUnknownRows(rows);
 const scoped=target.manifest.releaseId.startsWith(macUnknownRecoveryPrefix);
 if(!scoped&&rows.length===0)return rows;
 if(!scoped||!rows.length||deviceId!==macColdRepairDeviceId||target.manifest.channel!=='owner-development'||
    target.manifest.deviceIds.length!==1||target.manifest.deviceIds[0]!==deviceId||
    target.manifest.artifacts.length!==1||target.artifact.platform!=='darwin'||
    target.manifest.releaseId!==macUnknownRecoveryId(rows))fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
 return rows;
}
function recordUnknownDisposition(record,target,connection){
 const rows=checkUnknownDisposition(target,record.historicalUnknown??[],connection.deviceId);
 if(rows.some(row=>!record.history?.dispatch?.some(r=>r.name===row.name&&r.sha256===row.sha256)))fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
 return rows;
}

export async function inspectMacColdHistory(config,stateDir,{historical=inspectColdMacHistoricalReadiness,historicalUnknown=[]}={}){
 role(config);
 if(!(await readLocalControl(config.stateDir)).enabled)fail('MAC_REPAIR_FULL_CONTROL_REQUIRED');
 const controlFiles=[config.killSwitchFile,...[config.stateDir,stateDir].flatMap(root=>['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED','PRIVATE_REMOTE.json','full-control.json','owner-settings.json','clients.json','clients.json.initialized'].map(name=>path.join(root,name)))];
 const controls=[];
 for(const file of new Set(controlFiles)){
  const b=await bytes(file,{optional:true,max:262144});controls.push({file,sha256:b===null?null:sha256(b)});
  if(b!==null&&(file===config.killSwitchFile||['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'].includes(path.basename(file))))fail('MAC_REPAIR_OWNER_CONTROL_ACTIVE');
  if(b!==null&&path.basename(file)==='PRIVATE_REMOTE.json'){
   let r;try{r=JSON.parse(b);}catch{fail('MAC_REPAIR_OWNER_CONTROL_ACTIVE');}
   if(r.version!==1||r.active!==false||!Number.isSafeInteger(r.epoch)||r.epoch<0)fail('MAC_REPAIR_OWNER_CONTROL_ACTIVE');
  }
 }
 const frozen=await historical({stateDir:config.stateDir,idempotencyFile:config.idempotencyFile??path.join(config.stateDir,'idempotency.jsonl')});
 if(!frozen.safe||!hex(frozen.fingerprint))fail('MAC_REPAIR_HISTORICAL_OPERATION_UNCONFIRMED');
 const allowed=new Map(validateUnknownRows(historicalUnknown).map(r=>[r.name,r.sha256])),seen=new Set();
 const dispatch=await snapshotFiles(path.join(stateDir,'runtime-dispatch'),(r,n,sha)=>{
  if(!validDispatch(r,n))fail('MAC_REPAIR_RPC_UNCONFIRMED');
  if(allowed.has(n)){
   if(r.state!=='unknown'||r.resultSha256!==undefined||allowed.get(n)!==sha)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
   seen.add(n);return;
  }
  if(r.state!=='completed')fail('MAC_REPAIR_RPC_UNCONFIRMED');
 },{required:true});
 if(seen.size!==allowed.size)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
 const custody=await snapshotFiles(path.join(stateDir,'runtime-custody'),(r,n)=>{
  if(n.endsWith('.hold.json')){
   if(r.version!==1||r.custodyId+'.json.hold.json'!==n||!uuid(r.custodyId)||!hex(r.releaseDigest)||!Array.isArray(r.processes)||r.processes.length>32)fail('MAC_REPAIR_CUSTODY_INVALID');
   for(const p of r.processes){if(!Number.isSafeInteger(p.pid)||p.pid<1)fail('MAC_REPAIR_CUSTODY_INVALID');try{process.kill(p.pid,0);fail('MAC_REPAIR_CUSTODY_PROCESS_ALIVE');}catch(e){if(e.code==='MAC_REPAIR_CUSTODY_PROCESS_ALIVE')throw e;if(e.code!=='ESRCH')fail('MAC_REPAIR_CUSTODY_PROCESS_UNCERTAIN');}}
  }else if(r.version!==1||r.custodyId+'.json'!==n||!uuid(r.custodyId)||!hex(r.releaseDigest)||r.clean!==true)fail('MAC_REPAIR_CUSTODY_INVALID');
 },{required:true});
 const browsers=await snapshotFiles(path.join(config.stateDir,'managed-browser','receipts'),(r,n)=>{
  if(!uuid(r.sessionId)||r.sessionId+'.json'!==n||r.state!=='closed'||!Array.isArray(r.operations)||!Array.isArray(r.downloads)||r.operations.some(o=>o?.state==='dispatched'||o?.state==='inProgress')||r.downloads.some(d=>d?.state==='inProgress'))fail('MAC_REPAIR_BROWSER_NOT_CLOSED');
 });
 for(const row of browsers){
  const r=await json(path.join(config.stateDir,'managed-browser','receipts',row.name));
  if(typeof r.owner!=='string'||typeof r.profileId!=='string'||!/^[a-zA-Z0-9][\w-]{0,79}$/.test(r.profileId))fail('MAC_REPAIR_BROWSER_NOT_CLOSED');
  const base=path.join(config.stateDir,'managed-browser',sha256(r.owner+'\0'+r.profileId));
  const owner=await json(path.join(base,'process.json'),{optional:true,max:16384});
  if(owner){if(!Number.isSafeInteger(owner.pid)||owner.pid<1)fail('MAC_REPAIR_BROWSER_OWNER_UNCONFIRMED');try{process.kill(owner.pid,0);fail('MAC_REPAIR_BROWSER_PROCESS_ALIVE');}catch(e){if(e.code==='MAC_REPAIR_BROWSER_PROCESS_ALIVE')throw e;if(e.code!=='ESRCH')fail('MAC_REPAIR_BROWSER_OWNER_UNCONFIRMED');}}
  const lock=path.join(base,'profile','SingletonLock');let st;try{st=await fs.lstat(lock);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(st){if(!st.isSymbolicLink())fail('MAC_REPAIR_BROWSER_OWNER_UNCONFIRMED');const match=(await fs.readlink(lock)).match(/-(\d+)$/);if(!match)fail('MAC_REPAIR_BROWSER_OWNER_UNCONFIRMED');try{process.kill(Number(match[1]),0);fail('MAC_REPAIR_BROWSER_PROCESS_ALIVE');}catch(e){if(e.code==='MAC_REPAIR_BROWSER_PROCESS_ALIVE')throw e;if(e.code!=='ESRCH')fail('MAC_REPAIR_BROWSER_OWNER_UNCONFIRMED');}}
 }
 const downloads=await snapshotFiles(path.join(config.stateDir,'downloads'),(r,n)=>{if(r.id+'.json'!==n||!uuid(r.id)||!['completed','failed','cancelled'].includes(r.status))fail('MAC_REPAIR_DOWNLOAD_NOT_TERMINAL');});
 const routines=await bytes(path.join(config.stateDir,'routines.json'),{optional:true,max:2*1024*1024});
 if(routines){let r;try{r=JSON.parse(routines);}catch{fail('MAC_REPAIR_ROUTINES_INVALID');}if(r.version!==1||!Array.isArray(r.routines)||!Array.isArray(r.runs)||r.runs.some(x=>!['completed','failed'].includes(x.status)))fail('MAC_REPAIR_ROUTINES_NOT_IDLE');}
 for(const folder of ['maintenance','admin','native-requests','process-launch'])if((await names(path.join(config.stateDir,folder))).length)fail('MAC_REPAIR_UNSUPPORTED_ACTIVE_RESOURCE');
 return {controls,frozenFingerprint:frozen.fingerprint,dispatch,custody,browsers,downloads,routinesSha256:routines?sha256(routines):null};
}

export async function verifyMacColdBoundary({oldRoot,oldLauncherRoot,targetRoot,expectedEnvFile=path.join(oldLauncherRoot??'','.env'),home=os.homedir(),managedStateDir=path.join(home,'.komlan-agent'),oldPids=[],startup=false,plistRoot=startup?'target':'old',run=execFile,uid=process.getuid?.()}={}){
 if(process.platform!=='darwin'||!Number.isSafeInteger(uid)||!path.isAbsolute(oldRoot??'')||!path.isAbsolute(oldLauncherRoot??'')||!path.isAbsolute(targetRoot??'')||!path.isAbsolute(expectedEnvFile??'')||!path.isAbsolute(managedStateDir??'')||!Array.isArray(oldPids)||oldPids.length<1||oldPids.length>16||oldPids.some(p=>!Number.isSafeInteger(p)||p<2))fail('MAC_REPAIR_COLD_PROOF_REQUIRED');
 const plist=plistFile(home),raw=await bytes(plist,{max:65536,uid});
 let object;try{object=JSON.parse((await run('/usr/bin/plutil',['-convert','json','-o','-',plist],{timeout:5000,maxBuffer:65536})).stdout);}catch{fail('MAC_REPAIR_SERVICE_INVALID');}
 const args=object.ProgramArguments;
 if(object.Label!=='com.komlan.computer-agent'||!Array.isArray(args)||args.length!==2||typeof object.WorkingDirectory!=='string'||!path.isAbsolute(object.WorkingDirectory)||!path.isAbsolute(args[0])||!path.isAbsolute(args[1]))fail('MAC_REPAIR_SERVICE_INVALID');
 if(!['old','target'].includes(plistRoot))fail('MAC_REPAIR_COLD_PROOF_REQUIRED');
 const expectedRoot=plistRoot==='target'?targetRoot:oldLauncherRoot;
 if(plistRoot==='old'&&(!path.isAbsolute(args[0])||args[1]!==path.join(expectedRoot,'apps/mcp-http/src/index.mjs'))||plistRoot==='target'&&(args[0]!==path.join(expectedRoot,'runtime/node')||args[1]!==path.join(expectedRoot,'apps/mcp-http/src/index.mjs')))fail('MAC_REPAIR_SERVICE_CHANGED');
 if(object.WorkingDirectory!==(plistRoot==='target'?targetRoot:oldLauncherRoot))fail('MAC_REPAIR_WORKING_DIRECTORY_CHANGED');
 if(plistRoot==='target'&&object.EnvironmentVariables?.PERSONAL_COMMANDS_ENV_FILE!==expectedEnvFile||plistRoot==='old'&&object.EnvironmentVariables?.PERSONAL_COMMANDS_ENV_FILE!==undefined&&object.EnvironmentVariables.PERSONAL_COMMANDS_ENV_FILE!==expectedEnvFile)fail('MAC_REPAIR_ENV_FILE_CHANGED');
 if(!startup){
  try{await run('/bin/launchctl',['print',`gui/${uid}/com.komlan.computer-agent`],{timeout:5000,maxBuffer:65536});fail('MAC_REPAIR_SERVICE_ACTIVE');}
  catch(e){if(e.code==='MAC_REPAIR_SERVICE_ACTIVE')throw e;if(e.code!==113||!String(e.stderr??'').includes('Could not find service "com.komlan.computer-agent"'))fail('MAC_REPAIR_SERVICE_UNCERTAIN');}
 }
 for(const pid of oldPids)try{process.kill(pid,0);fail('MAC_REPAIR_OLD_PROCESS_ALIVE');}catch(e){if(e.code==='MAC_REPAIR_OLD_PROCESS_ALIVE')throw e;if(e.code!=='ESRCH')fail('MAC_REPAIR_PROCESS_UNCERTAIN');}
 let ps;try{ps=(await run('/bin/ps',['-axo','uid=,pid=,ppid=,command='],{timeout:5000,maxBuffer:4*1024*1024})).stdout;}catch{fail('MAC_REPAIR_PROCESS_UNCERTAIN');}
 if(!ps.endsWith('\n'))fail('MAC_REPAIR_PROCESS_UNCERTAIN');
 const releaseBases=[path.join(home,'Library','Application Support','PersonalCommandsReleases','releases'),path.join(managedStateDir,'fleet-updater','staging','releases')];
 const releaseEntrypoints=['runtime/node','src/devices/runtime-child.mjs','src/companion/supervisor-entry.mjs','apps/mcp-http/src/index.mjs'];
 const otherReleaseRuntime=cmd=>releaseBases.some(base=>{
  const prefix=base+path.sep;let index=cmd.indexOf(prefix);
  while(index>=0){
   const slug=cmd.slice(index+prefix.length).match(/^([a-f0-9-]{32,130})\//)?.[1];
   if(slug){const root=path.join(base,slug);if(releaseEntrypoints.some(entry=>cmd.includes(path.join(root,entry)))&&(!startup||root!==targetRoot))return true;}
   index=cmd.indexOf(prefix,index+prefix.length);
  }
  return false;
 });
 let observedSelf=false;
 for(const line of ps.slice(0,-1).split('\n')){
  const m=line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S.*)$/);if(!m)fail('MAC_REPAIR_PROCESS_UNCERTAIN');
  if(Number(m[2])===process.pid){if(Number(m[1])!==uid)fail('MAC_REPAIR_PROCESS_UNCERTAIN');observedSelf=true;continue;}
  const pid=Number(m[2]),cmd=m[4];
  // A shell that invoked this exact local CLI may echo its root arguments in
  // argv. It is not an owned release process; no other ancestor is exempted.
  if(pid===process.ppid&&/^\S*(?:\/|^)(?:zsh|bash|sh)(?:\s|$)/.test(cmd)&&cmd.includes('mac-repair-offline-fleet.mjs'))continue;
  if(Number(m[1])===uid&&(cmd.includes(oldRoot)||cmd.includes(oldLauncherRoot)||!startup&&cmd.includes(targetRoot)||otherReleaseRuntime(cmd)))fail('MAC_REPAIR_OWNED_PROCESS_ALIVE');
 }
 if(!observedSelf)fail('MAC_REPAIR_PROCESS_UNCERTAIN');
 return {plistSha256:sha256(raw),plist:raw.toString('base64'),workingDirectory:object.WorkingDirectory,oldPids,oldRoot,targetRoot};
}

export async function prepareMacLaunchAgent({home,oldSha256,newRoot,expectedOldRoot,expectedEnvFile=path.join(expectedOldRoot??'','.env'),originalPlist,uid=process.getuid?.(),run=execFile}){
 if(!path.isAbsolute(expectedEnvFile??''))fail('MAC_REPAIR_ENV_FILE_CHANGED');
 const file=plistFile(home),old=originalPlist??await bytes(file,{max:65536,uid});if(sha256(old)!==oldSha256)fail('MAC_REPAIR_SERVICE_CHANGED');
 const temp=file+'.mac-repair-'+randomUUID()+'.tmp';
 try{
  const h=await fs.open(temp,'wx',0o600);try{await h.writeFile(old);await h.sync();}finally{await h.close();}
  const args=JSON.stringify([path.join(newRoot,'runtime/node'),path.join(newRoot,'apps/mcp-http/src/index.mjs')]);
  const before=JSON.parse((await run('/usr/bin/plutil',['-convert','json','-o','-',temp],{timeout:5000,maxBuffer:65536})).stdout);
  if(before.WorkingDirectory!==expectedOldRoot||before.Label!=='com.komlan.computer-agent'||!(exact(before.EnvironmentVariables,['PATH'])||exact(before.EnvironmentVariables,['PATH','PERSONAL_COMMANDS_ENV_FILE']))||before.EnvironmentVariables.PERSONAL_COMMANDS_ENV_FILE!==undefined&&before.EnvironmentVariables.PERSONAL_COMMANDS_ENV_FILE!==expectedEnvFile)fail('MAC_REPAIR_SERVICE_CHANGED');
  await run('/usr/bin/plutil',['-replace','ProgramArguments','-json',args,temp],{timeout:5000,maxBuffer:65536});
  await run('/usr/bin/plutil',['-replace','WorkingDirectory','-string',newRoot,temp],{timeout:5000,maxBuffer:65536});
  await run('/usr/bin/plutil',['-replace','EnvironmentVariables','-json',JSON.stringify({...before.EnvironmentVariables,PERSONAL_COMMANDS_ENV_FILE:expectedEnvFile}),temp],{timeout:5000,maxBuffer:65536});
  const transformed=await bytes(temp,{max:65536,uid});
  const parsed=JSON.parse((await run('/usr/bin/plutil',['-convert','json','-o','-',temp],{timeout:5000,maxBuffer:65536})).stdout);
  if(parsed.Label!=='com.komlan.computer-agent'||parsed.WorkingDirectory!==newRoot||parsed.EnvironmentVariables?.PERSONAL_COMMANDS_ENV_FILE!==expectedEnvFile||digest(parsed.ProgramArguments)!==digest(JSON.parse(args)))fail('MAC_REPAIR_SERVICE_CHANGED');
  const {ProgramArguments:_a,WorkingDirectory:_b,EnvironmentVariables:_c,...baseline}=before;
  const {ProgramArguments:_d,WorkingDirectory:_e,EnvironmentVariables:environment,...changed}=parsed;
  const {PERSONAL_COMMANDS_ENV_FILE:_f,...priorEnvironment}=environment;
  const {PERSONAL_COMMANDS_ENV_FILE:_priorEnv,...oldEnvironment}=before.EnvironmentVariables;
  if(digest(baseline)!==digest(changed)||digest(oldEnvironment)!==digest(priorEnvironment))fail('MAC_REPAIR_SERVICE_CHANGED');
  return {bytes:transformed,sha256:sha256(transformed)};
 }finally{await fs.rm(temp,{force:true});}
}

async function createRecord(file,body){const serialized=JSON.stringify({...body,checksum:digest(body)})+'\n';if(Buffer.byteLength(serialized)>1024*1024)fail('MAC_REPAIR_RECORD_TOO_LARGE');const h=await fs.open(file,'wx',0o600);try{await h.writeFile(serialized);await h.sync();}finally{await h.close();}await syncDirectory(path.dirname(file));}

// The first reviewed Mac repair retained the original private environment
// while changing the signed launcher. Later ordinary activation consumes its
// operator marker into a custody ID. Prove the exact historical marker and
// launcher bytes again; never treat missing custody as a clean retirement.
function consumedMacRepairPredecessor(prior,old){
 return old.manifest.sourceCommit===macColdRepairSeq13Source&&old.manifest.sequence===13&&
  prior.transition===null&&exact(prior.selected,['input','digest','custodyId'])&&uuid(prior.selected.custodyId)&&
  prior.highestSequence>=old.manifest.sequence&&(prior.highestSequence!==old.manifest.sequence||prior.highestDigest===old.digest);
}

async function inheritedEnvironment({prior,old,strandedStage=null,connection,releaseTrust,stateDir,oldLauncherRoot,currentPlist}){
 if(old.manifest.sourceCommit===macColdRepairPreviousSource){
  if(!exact(prior.selected,['input','digest','custodyId'])||!uuid(prior.selected.custodyId))fail('MAC_REPAIR_PRIOR_SELECTION_INVALID');
  return path.join(oldLauncherRoot,'.env');
 }
 const unadvanced=prior.highestSequence===13&&prior.highestDigest===old.digest&&prior.transition===null;
 const staged=prior.highestSequence===14&&strandedStage?.manifest.sequence===14&&prior.highestDigest===strandedStage.digest&&prior.transition?.phase==='staged';
 const consumed=consumedMacRepairPredecessor(prior,old);
 if(old.manifest.sourceCommit!==macColdRepairSeq13Source||old.manifest.sequence!==13||
    (!consumed&&(!(unadvanced||staged)||!exact(prior.selected,['input','digest','operatorRepairId'])||!uuid(prior.selected.operatorRepairId)))||
    oldLauncherRoot!==prior.selected.input.root)fail('MAC_REPAIR_PRIOR_SELECTION_INVALID');
 await ensureRecordDir(stateDir);
 let record;
 if(consumed){
  const entries=(await names(recordDir(stateDir))).filter(name=>name.endsWith('.json')&&uuid(name.slice(0,-5)));
  if(entries.length>64)fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');
  for(const name of entries){
   const candidate=await json(path.join(recordDir(stateDir),name),{max:1024*1024});
   if(candidate?.phase!=='target'||candidate.target?.digest!==prior.selected.digest||!candidate.target.input||digest(candidate.target.input)!==digest(prior.selected.input))continue;
   if(record||candidate.repairId+'.json'!==name)fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');
   record=candidate;
  }
 }else record=await json(recordFile(stateDir,prior.selected.operatorRepairId),{max:1024*1024});
 const {checksum,...body}=record??{};
 const marker=consumed?{input:prior.selected.input,digest:prior.selected.digest,operatorRepairId:record?.repairId}:prior.selected;
 if(!record||checksum!==digest(body)||record.kind!=='mac-operator-cold-fleet-repair-v1'||record.schemaVersion!==1||
    record.phase!=='target'||!uuid(record.repairId)||record.repairId!==marker.operatorRepairId||
    record.deviceId!==connection.deviceId||record.accountId!==prior.accountId||record.channel!==prior.channel||
    record.connectionIdentity!==connectionIdentity(connection)||record.oldSourceCommit!==macColdRepairPreviousSource||
    !path.isAbsolute(record.oldLauncherRoot??'')||record.targetPlistSha256!==sha256(currentPlist)||
    digest(record.target)!==digest(marker)||record.cleanRuntimeCustodyClaimed!==false)fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');
 const previous=Buffer.from(record.previousChannel??'','base64'),previousPlist=Buffer.from(record.previousPlist??'','base64');
 if(sha256(previous)!==record.previousChannelSha256||sha256(previousPlist)!==record.previousPlistSha256)fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');
 let oldState;try{oldState=channel(JSON.parse(previous),{allowStrandedStage:true});}catch{fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');}
 if(digest(oldState.selected)!==digest(record.oldSelected)||oldState.accountId!==prior.accountId||oldState.deviceId!==prior.deviceId||oldState.channel!==prior.channel)fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');
 let predecessor;try{predecessor=verifyRetainedReleaseOffer(oldState.selected.input.envelope,context(connection,releaseTrust,oldState),oldState.selected.digest);}catch{fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');}
 if(predecessor.manifest.sourceCommit!==macColdRepairPreviousSource||predecessor.manifest.sequence>=old.manifest.sequence||predecessor.manifest.sequence>oldState.highestSequence||predecessor.manifest.sequence===oldState.highestSequence&&predecessor.digest!==oldState.highestDigest||oldState.highestSequence>old.manifest.sequence||oldState.highestSequence===old.manifest.sequence&&oldState.highestDigest!==old.digest)fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');
 const markerState={...oldState,highestSequence:old.manifest.sequence,highestDigest:old.digest,selected:marker,transition:null};
 if(record.currentStateDigest!==digest(markerState))fail('MAC_REPAIR_PRIOR_OPERATOR_INVALID');
 const expected=path.join(record.oldLauncherRoot,'.env');
 if(record.expectedEnvFile!==undefined&&record.expectedEnvFile!==expected)fail('MAC_REPAIR_ENV_FILE_CHANGED');
 return expected;
}

// Resolve only the owner's existing private LaunchAgent configuration pin.
// A caller-supplied environment must match this path and the signed prior
// repair's verified pin before any commit or rollback.
async function readMacLaunchConfiguration({home=os.homedir(),run=execFile}={}){
 const file=plistFile(home),raw=await bytes(file,{max:65536});
 const plist=JSON.parse((await run('/usr/bin/plutil',['-convert','json','-o','-',file],{timeout:5000,maxBuffer:65536})).stdout);
 if(!raw.equals(await bytes(file,{max:65536}))||plist.Label!=='com.komlan.computer-agent'||
    !path.isAbsolute(plist.WorkingDirectory??'')||!Array.isArray(plist.ProgramArguments)||plist.ProgramArguments.length!==2||
    !path.isAbsolute(plist.ProgramArguments[0]??'')||plist.ProgramArguments[1]!==path.join(plist.WorkingDirectory,'apps/mcp-http/src/index.mjs'))fail('MAC_REPAIR_SERVICE_CHANGED');
 const envFile=plist.EnvironmentVariables?.PERSONAL_COMMANDS_ENV_FILE??path.join(plist.WorkingDirectory,'.env');
 if(typeof envFile!=='string'||!path.isAbsolute(envFile)||path.basename(envFile)!=='.env')fail('MAC_REPAIR_ENV_FILE_CHANGED');
 return {raw,plist,envFile};
}
export async function readMacPinnedEnvironment(options){return (await readMacLaunchConfiguration(options)).envFile;}

// Bounded read-only proof for a stopped Mac. Reports the predecessor and
// whether a consumed marker can be re-used, not readiness for new effects.
export async function inspectMacRepairPredecessor({config,stateDir,connection,releaseTrust,home=os.homedir(),run=execFile}={}){
 role(config);
 const prior=channel(await json(path.join(stateDir,'release-channel.json'),{max:262144}),{allowStrandedStage:true});
 if(connection.deviceId!==macColdRepairDeviceId||prior.deviceId!==connection.deviceId||prior.accountId!==releaseTrust.accountId||prior.channel!==releaseTrust.channel)fail('MAC_REPAIR_IDENTITY_INVALID');
 const old=verifyRetainedReleaseOffer(prior.selected.input.envelope,context(connection,releaseTrust,prior),prior.selected.digest);
 if(old.manifest.sequence>prior.highestSequence||old.manifest.sequence===prior.highestSequence&&old.digest!==prior.highestDigest)fail('MAC_REPAIR_PRIOR_SELECTION_INVALID');
 const strandedStage=verifiedStrandedStage(prior,connection,releaseTrust,old);
 const {raw:currentPlist,plist,envFile}=await readMacLaunchConfiguration({home,run});
 const expectedEnvFile=await inheritedEnvironment({prior,old,strandedStage,connection,releaseTrust,stateDir,oldLauncherRoot:plist.WorkingDirectory,currentPlist});
 if(envFile!==expectedEnvFile)fail('MAC_REPAIR_ENV_FILE_CHANGED');
 const bootstrap=await loadInstalledHostConfig({...config,deviceConnectionStateDir:stateDir},{readConnection:async()=>connection});
 if(!bootstrap||bootstrap.releaseTrust.accountId!==releaseTrust.accountId)fail('MAC_REPAIR_BOOTSTRAP_INVALID');
 await verifyExecutableReleaseTree(prior.selected.input.root,old,{nativePins:bootstrap.nativePins});
 return {sourceCommit:old.manifest.sourceCommit,selectedSequence:old.manifest.sequence,highestSequence:prior.highestSequence,consumedOperatorMarker:consumedMacRepairPredecessor(prior,old),environmentPinVerified:true,signedTreeVerified:true,readiness:'not_probed'};
}

export async function repairMacOfflineFleet({config,stateDir,installedRoot,oldLauncherRoot,envelope,releaseTrust,readConnection,expectedChannelSha256,expectedPlistSha256,repairId,oldPids,envFile,home=os.homedir(),verifyTree=verifyExecutableReleaseTree,verifyBoundary=verifyMacColdBoundary,inspectHistory=inspectMacColdHistory,prepareService=prepareMacLaunchAgent,authorityFactory=x=>new DeviceAuthority(x)}={}){
 role(config);if(!uuid(repairId)||!hex(expectedChannelSha256)||!hex(expectedPlistSha256)||!path.isAbsolute(stateDir??'')||!path.isAbsolute(installedRoot??'')||!path.isAbsolute(oldLauncherRoot??'')||typeof readConnection!=='function')fail('MAC_REPAIR_INPUT_INVALID');
 const authority=authorityFactory(config);await authority.acquire();
 try{
  authority.assertHeld();const channelFile=path.join(stateDir,'release-channel.json'),original=await bytes(channelFile,{max:262144});
  await ensureRecordDir(stateDir).catch(e=>{if(e.code!=='ENOENT')throw e;});const existing=await json(recordFile(stateDir,repairId),{optional:true,max:1024*1024});
  if(sha256(original)!==expectedChannelSha256){
   if(!existing||existing.previousChannelSha256!==expectedChannelSha256||existing.repairId!==repairId||existing.target?.input?.root!==installedRoot)fail('MAC_REPAIR_CHANNEL_CHANGED');
   const state=channel(JSON.parse(original)),connection=await readConnection();
   if(state.selected?.operatorRepairId!==repairId||digest(state.selected)!==digest(existing.target))fail('MAC_REPAIR_CHANNEL_CHANGED');
   if(envFile!==undefined&&envFile!==(existing.expectedEnvFile??path.join(existing.oldLauncherRoot,'.env')))fail('MAC_REPAIR_ENV_FILE_CHANGED');
   await validateMacOfflineRepairStartup({config,connection,stateDir,releaseTrust,state,verifyTree,inspectHistory,verifyBoundary});
   if(sha256(await bytes(plistFile(home),{max:65536}))!==existing.targetPlistSha256)fail('MAC_REPAIR_SERVICE_CHANGED');
   return {repaired:true,alreadyRepaired:true,repairId,deviceId:connection.deviceId,sourceCommit:verifyRetainedReleaseOffer(envelope,context(connection,releaseTrust,state),state.selected.digest).manifest.sourceCommit,releaseDigest:state.selected.digest,highestSequence:state.highestSequence,operationHistoryPreserved:true,serviceStarted:false};
  }
  const prior=channel(JSON.parse(original),{allowStrandedStage:true});if(!hex(prior.selected.digest))fail('MAC_REPAIR_PRIOR_SELECTION_INVALID');
  const connection=await readConnection();if(connection.deviceId!==prior.deviceId||prior.accountId!==releaseTrust.accountId||prior.channel!==releaseTrust.channel)fail('MAC_REPAIR_IDENTITY_INVALID');
  const old=verifyRetainedReleaseOffer(prior.selected.input.envelope,context(connection,releaseTrust,prior),prior.selected.digest),strandedStage=verifiedStrandedStage(prior,connection,releaseTrust,old),target=verifyReleaseOffer(envelope,context(connection,releaseTrust,prior));
  if(connection.deviceId!==macColdRepairDeviceId||old.artifact.platform!=='darwin'||!knownPreviousSource(old.manifest.sourceCommit)||target.manifest.sequence<=old.manifest.sequence||old.manifest.sourceCommit===macColdRepairSeq13Source&&(consumedMacRepairPredecessor(prior,old)?target.manifest.sequence<=prior.highestSequence||target.manifest.deviceIds.length!==1:target.manifest.sequence!==14)||!target.manifest.deviceIds.includes(connection.deviceId)||target.manifest.sourceCommit===old.manifest.sourceCommit)fail('MAC_REPAIR_TARGET_INVALID');
  const currentPlist=await bytes(plistFile(home),{max:65536});
  let originalPlist=currentPlist;
  if(existing){
   const {checksum,...body}=existing;
   if(checksum!==digest(body)||existing.repairId!==repairId||existing.previousPlistSha256!==expectedPlistSha256)fail('MAC_REPAIR_INTENT_CHANGED');
   originalPlist=Buffer.from(existing.previousPlist??'','base64');
  }
  if(sha256(originalPlist)!==expectedPlistSha256)fail('MAC_REPAIR_SERVICE_CHANGED');
  const expectedEnvFile=await inheritedEnvironment({prior,old,strandedStage,connection,releaseTrust,stateDir,oldLauncherRoot,currentPlist:originalPlist});
  if(envFile!==undefined&&envFile!==expectedEnvFile)fail('MAC_REPAIR_ENV_FILE_CHANGED');
  const bootstrap=await loadInstalledHostConfig({...config,deviceConnectionStateDir:stateDir},{readConnection:async()=>connection});if(!bootstrap||bootstrap.runtimeRole!=='desktop'||bootstrap.releaseTrust.accountId!==releaseTrust.accountId)fail('MAC_REPAIR_BOOTSTRAP_INVALID');
  await verifyTree(prior.selected.input.root,old,{nativePins:bootstrap.nativePins});if(strandedStage)await verifyTree(prior.transition.to.input.root,strandedStage,{nativePins:bootstrap.nativePins});await verifyTree(installedRoot,target,{nativePins:bootstrap.nativePins});
  const prepared=await prepareService({home,oldSha256:expectedPlistSha256,newRoot:installedRoot,expectedOldRoot:oldLauncherRoot,expectedEnvFile,originalPlist});
  const plistRoot=sha256(currentPlist)===expectedPlistSha256?'old':sha256(currentPlist)===prepared.sha256?'target':null;
  if(!plistRoot)fail('MAC_REPAIR_SERVICE_CHANGED');
  const boundary=await verifyBoundary({oldRoot:prior.selected.input.root,oldLauncherRoot,targetRoot:installedRoot,expectedEnvFile,managedStateDir:config.stateDir,oldPids,home,plistRoot});
  if(boundary.plistSha256!==sha256(currentPlist))fail('MAC_REPAIR_SERVICE_CHANGED');
  const historicalUnknown=target.manifest.releaseId.startsWith(macUnknownRecoveryPrefix)?
   checkUnknownDisposition(target,await inspectMacHistoricalUnknown(stateDir),connection.deviceId):[];
  if(historicalUnknown.length&&!consumedMacRepairPredecessor(prior,old))fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  const history=await inspectHistory(config,stateDir,{historicalUnknown}),identity=connectionIdentity(connection);
  const selection={input:{root:installedRoot,envelope:target.envelope},digest:target.digest,operatorRepairId:repairId};
  const next={...prior,highestSequence:target.manifest.sequence,highestDigest:target.digest,selected:selection,transition:null};
  const body={schemaVersion:1,kind:'mac-operator-cold-fleet-repair-v1',repairId,accountId:prior.accountId,deviceId:prior.deviceId,channel:prior.channel,previousChannel:original.toString('base64'),previousChannelSha256:expectedChannelSha256,previousPlist:(existing?existing.previousPlist:currentPlist.toString('base64')),previousPlistSha256:expectedPlistSha256,targetPlistSha256:prepared.sha256,oldSourceCommit:old.manifest.sourceCommit,oldSelected:prior.selected,oldLauncherRoot,expectedEnvFile,target:selection,currentStateDigest:digest(next),connectionIdentity:identity,history,...(historicalUnknown.length?{historicalUnknown}:{}),oldPids,workingDirectory:oldLauncherRoot,phase:'target',cleanRuntimeCustodyClaimed:false};
  await ensureRecordDir(stateDir,{create:true});
  if(existing){const {checksum,...saved}=existing;if(checksum!==digest(saved)||digest(saved)!==digest(body))fail('MAC_REPAIR_INTENT_CHANGED');}
  else await createRecord(recordFile(stateDir,repairId),body);
  const repeat=await verifyBoundary({oldRoot:prior.selected.input.root,oldLauncherRoot,targetRoot:installedRoot,expectedEnvFile,managedStateDir:config.stateDir,oldPids,home,plistRoot});
  if(repeat.plistSha256!==sha256(currentPlist)||digest(await inspectHistory(config,stateDir,{historicalUnknown}))!==digest(history)||connectionIdentity(await readConnection())!==identity||sha256(await bytes(channelFile,{max:262144}))!==expectedChannelSha256)fail('MAC_REPAIR_STATE_CHANGED');
  authority.assertHeld();if(plistRoot==='old'){await atomicPrivateWrite(plistFile(home),prepared.bytes);await syncDirectory(path.dirname(plistFile(home)));}
  if(sha256(await bytes(plistFile(home),{max:65536}))!==prepared.sha256)fail('MAC_REPAIR_SERVICE_CHANGED');
  try{await atomicPrivateWrite(channelFile,wire(next));await syncDirectory(stateDir);}catch(error){
   if(sha256(await bytes(channelFile,{max:262144}))===expectedChannelSha256)await atomicPrivateWrite(plistFile(home),Buffer.from(body.previousPlist,'base64'));
   throw error;
  }
  authority.assertHeld();if(sha256(await bytes(channelFile,{max:262144}))!==sha256(Buffer.from(wire(next))))fail('MAC_REPAIR_COMMIT_UNCONFIRMED');
  return {repaired:true,alreadyRepaired:false,repairId,deviceId:connection.deviceId,sourceCommit:target.manifest.sourceCommit,releaseDigest:target.digest,highestSequence:next.highestSequence,newPlistSha256:prepared.sha256,operationHistoryPreserved:true,serviceStarted:false};
 }finally{await authority.release();}
}

export async function validateMacOfflineRepairStartup({config,connection,stateDir,releaseTrust,state,verifyTree=verifyExecutableReleaseTree,verifyBoundary=verifyMacColdBoundary,inspectHistory=inspectMacColdHistory,returnSupervisorInput=false,cleanTransitionCustody=null}={}){
 const selected=state?.selected;if(!selected?.operatorRepairId)return false;role(config);
 if(!uuid(selected.operatorRepairId)||!exact(selected,['input','digest','operatorRepairId']))fail('MAC_REPAIR_STARTUP_INVALID');
 await ensureRecordDir(stateDir);const record=await json(recordFile(stateDir,selected.operatorRepairId),{max:1024*1024}),{checksum,...body}=record??{};
 if(checksum!==digest(body)||record.kind!=='mac-operator-cold-fleet-repair-v1'||record.schemaVersion!==1||record.repairId!==selected.operatorRepairId||record.deviceId!==connection.deviceId||record.deviceId!==macColdRepairDeviceId||record.accountId!==state.accountId||record.channel!==state.channel||!knownPreviousSource(record.oldSourceCommit)||record.cleanRuntimeCustodyClaimed!==false||connectionIdentity(connection)!==record.connectionIdentity)fail('MAC_REPAIR_STARTUP_INVALID');
 const oldBytes=Buffer.from(record.previousChannel,'base64');if(sha256(oldBytes)!==record.previousChannelSha256||sha256(Buffer.from(record.previousPlist,'base64'))!==record.previousPlistSha256)fail('MAC_REPAIR_STARTUP_INVALID');
 const old=channel(JSON.parse(oldBytes),{allowStrandedStage:true});if(digest(old.selected)!==digest(record.oldSelected))fail('MAC_REPAIR_STARTUP_INVALID');
 const oldOffer=verifyRetainedReleaseOffer(old.selected.input.envelope,context(connection,releaseTrust,old),old.selected.digest),strandedStage=verifiedStrandedStage(old,connection,releaseTrust,oldOffer);if(oldOffer.manifest.sourceCommit!==record.oldSourceCommit)fail('MAC_REPAIR_STARTUP_INVALID');
 const expectedEnvFile=await inheritedEnvironment({prior:old,old:oldOffer,strandedStage,connection,releaseTrust,stateDir,oldLauncherRoot:record.oldLauncherRoot,currentPlist:Buffer.from(record.previousPlist,'base64')});
 if(record.expectedEnvFile!==undefined&&record.expectedEnvFile!==expectedEnvFile)fail('MAC_REPAIR_ENV_FILE_CHANGED');
 const current={...state,transition:null};delete current.checksum;if(digest(current)!==record.currentStateDigest)fail('MAC_REPAIR_STARTUP_CHANGED');
 if(state.transition!==null&&digest(state.transition)!==digest({from:selected,to:{input:selected.input,digest:selected.digest},phase:'staged'}))fail('MAC_REPAIR_STARTUP_TRANSITION_INVALID');
 if(!['target','rolled_back'].includes(record.phase)||digest(selected)!==digest(record.phase==='target'?record.target:record.rollbackSelection))fail('MAC_REPAIR_STARTUP_INVALID');
 const target=verifyRetainedReleaseOffer(record.target.input.envelope,context(connection,releaseTrust,state),record.target.digest);
 if(target.manifest.sequence!==state.highestSequence||target.manifest.sourceCommit===record.oldSourceCommit)fail('MAC_REPAIR_TARGET_INVALID');
 const bootstrap=await loadInstalledHostConfig({...config,deviceConnectionStateDir:stateDir},{readConnection:async()=>connection});
 await verifyTree(record.target.input.root,target,{nativePins:bootstrap.nativePins});
 if(record.phase==='rolled_back'){
  if(selected.digest!==old.selected.digest||digest(selected.input)!==digest(old.selected.input))fail('MAC_REPAIR_STARTUP_INVALID');
  await verifyTree(selected.input.root,oldOffer,{nativePins:bootstrap.nativePins});
 }
 const boundary=await verifyBoundary({oldRoot:old.selected.input.root,oldLauncherRoot:record.oldLauncherRoot,targetRoot:record.target.input.root,expectedEnvFile,managedStateDir:config.stateDir,oldPids:record.oldPids,startup:true});if(boundary.workingDirectory!==record.target.input.root||boundary.plistSha256!==record.targetPlistSha256)fail('MAC_REPAIR_SERVICE_CHANGED');
 const historicalUnknown=recordUnknownDisposition(record,target,connection);
 if(historicalUnknown.length&&!consumedMacRepairPredecessor(old,oldOffer))fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
 const history=await inspectHistory(config,stateDir,{historicalUnknown});
 if(cleanTransitionCustody){
  if(!uuid(cleanTransitionCustody.custodyId)||!hex(cleanTransitionCustody.digest)||!Array.isArray(history.custody)||!Array.isArray(record.history.custody))fail('MAC_REPAIR_HISTORY_CHANGED');
  const {custody:currentCustody,...currentHistory}=history,{custody:oldCustody,...oldHistory}=record.history;
  const expectedName=cleanTransitionCustody.custodyId+'.json',remaining=currentCustody.filter(row=>row.name!==expectedName);
  if(digest(currentHistory)!==digest(oldHistory)||digest(remaining)!==digest(oldCustody)||currentCustody.length!==oldCustody.length+1)fail('MAC_REPAIR_HISTORY_CHANGED');
  const added=currentCustody.find(row=>row.name===expectedName);
  if(added?.name!==expectedName||!hex(added.sha256))fail('MAC_REPAIR_HISTORY_CHANGED');
  const receipt=await bytes(path.join(stateDir,'runtime-custody',expectedName),{max:2048});
  if(sha256(receipt)!==added.sha256)fail('MAC_REPAIR_HISTORY_CHANGED');
  let parsed;try{parsed=JSON.parse(receipt);}catch{fail('MAC_REPAIR_HISTORY_CHANGED');}
  if(parsed.version!==1||parsed.clean!==true||parsed.custodyId!==cleanTransitionCustody.custodyId||parsed.releaseDigest!==cleanTransitionCustody.digest)fail('MAC_REPAIR_HISTORY_CHANGED');
 }else if(digest(history)!==digest(record.history))fail('MAC_REPAIR_HISTORY_CHANGED');
 return returnSupervisorInput&&record.phase==='rolled_back'?{input:structuredClone(record.target.input),digest:record.target.digest}:true;
}

// Re-verify the signed historical disposition on every normal startup.
// This is only the replay tombstone inventory; callers must separately prove
// current custody (or validate an unconsumed cold repair marker).
export async function readMacHistoricalUnknownRecovery({config,stateDir,connection,releaseTrust,state}){
 if(config.platform!=='darwin'||connection.deviceId!==macColdRepairDeviceId)return [];
 role(config);
 try{await ensureRecordDir(stateDir);}catch(error){if(error.code==='ENOENT')return [];throw error;}
 const entries=(await names(recordDir(stateDir))).filter(name=>name.endsWith('.json')&&uuid(name.slice(0,-5)));
 if(entries.length>64)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
 if(!state.selected)return [];
 const selected=verifyRetainedReleaseOffer(state.selected.input.envelope,context(connection,releaseTrust,state),state.selected.digest);
 let retained=[];
 for(const name of entries){
  const record=await json(path.join(recordDir(stateDir),name),{max:1024*1024});
  if(!Object.hasOwn(record,'historicalUnknown'))continue;
  const {checksum,...body}=record;
  if(checksum!==digest(body)||record.kind!=='mac-operator-cold-fleet-repair-v1'||record.schemaVersion!==1||
     record.repairId+'.json'!==name||record.deviceId!==connection.deviceId||record.accountId!==state.accountId||record.channel!==state.channel||
     record.connectionIdentity!==connectionIdentity(connection)||record.cleanRuntimeCustodyClaimed!==false||
     !['target','rolled_back'].includes(record.phase)||record.target?.operatorRepairId!==record.repairId)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  const target=verifyRetainedReleaseOffer(record.target.input.envelope,context(connection,releaseTrust,state),record.target.digest);
  const oldBytes=Buffer.from(record.previousChannel??'','base64');
  if(sha256(oldBytes)!==record.previousChannelSha256||sha256(Buffer.from(record.previousPlist??'','base64'))!==record.previousPlistSha256)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  const old=channel(JSON.parse(oldBytes),{allowStrandedStage:true});
  const predecessor=verifyRetainedReleaseOffer(old.selected.input.envelope,context(connection,releaseTrust,old),old.selected.digest);
  if(old.deviceId!==state.deviceId||old.accountId!==state.accountId||old.channel!==state.channel||digest(old.selected)!==digest(record.oldSelected)||
     predecessor.manifest.sourceCommit!==record.oldSourceCommit||!consumedMacRepairPredecessor(old,predecessor)||
     target.manifest.sequence<=old.highestSequence||target.manifest.sourceCommit===predecessor.manifest.sourceCommit)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  const recordedSelection=record.phase==='target'?record.target:record.rollbackSelection;
  if(!recordedSelection||recordedSelection.operatorRepairId!==record.repairId||
     record.phase==='rolled_back'&&(recordedSelection.digest!==old.selected.digest||digest(recordedSelection.input)!==digest(old.selected.input))||
     digest({...old,highestSequence:target.manifest.sequence,highestDigest:target.digest,selected:recordedSelection,transition:null})!==record.currentStateDigest)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  const rows=recordUnknownDisposition(record,target,connection);
  if(!rows.length)fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  // An intent written before the channel commit is not an admitted recovery.
  if(target.manifest.sequence>state.highestSequence||
     target.manifest.sequence===state.highestSequence&&target.digest!==state.highestDigest)continue;
  if(selected.manifest.sequence<target.manifest.sequence&&!(record.phase==='rolled_back'&&
     state.selected.digest===recordedSelection.digest&&digest(state.selected.input)===digest(recordedSelection.input)))continue;
  if(selected.manifest.sequence===target.manifest.sequence&&selected.digest!==target.digest)continue;
  if(retained.length&&digest(retained)!==digest(rows))fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  retained=rows;
 }
 return retained;
}

// Rollback is invoked by the retained signed target package even when the
// channel has already selected the old runtime. This verifies the exact
// target package rather than trusting selected's now-older root.
export async function verifyMacRollbackCliPackage({stateDir,repairId,root,execPath,connection,releaseTrust,nativePins,verifyTree=verifyExecutableReleaseTree}={}){
 if(!uuid(repairId)||!path.isAbsolute(stateDir??'')||!path.isAbsolute(root??'')||!path.isAbsolute(execPath??''))fail('MAC_REPAIR_VERIFIED_PACKAGE_REQUIRED');
 await ensureRecordDir(stateDir);
 const record=await json(recordFile(stateDir,repairId),{max:1024*1024}),{checksum,...body}=record??{};
 const raw=await json(path.join(stateDir,'release-channel.json'),{max:262144}),state=channel(raw);
 if(checksum!==digest(body)||record.kind!=='mac-operator-cold-fleet-repair-v1'||record.repairId!==repairId||!['target','rolled_back'].includes(record.phase)||record.accountId!==state.accountId||record.deviceId!==state.deviceId||record.channel!==state.channel||record.deviceId!==connection?.deviceId||record.target?.input?.root!==root||execPath!==path.join(root,'runtime','node'))fail('MAC_REPAIR_VERIFIED_PACKAGE_REQUIRED');
 const accepted=verifyRetainedReleaseOffer(record.target.input.envelope,context(connection,releaseTrust,state),record.target.digest);
 if(accepted.manifest.sequence!==state.highestSequence||accepted.digest!==state.highestDigest)fail('MAC_REPAIR_VERIFIED_PACKAGE_REQUIRED');
 const verified=await verifyTree(root,accepted,{nativePins});
 if(verified.runtimeRoot!==root)fail('MAC_REPAIR_VERIFIED_PACKAGE_REQUIRED');
 return {sourceCommit:accepted.manifest.sourceCommit,digest:accepted.digest};
}

// After the operator marker is consumed, the record continues to pin an exact
// failed release. Keep its new supervisor and prevent only that release from
// being re-applied by an unchanged cloud assignment. A later signed sequence
// can still advance normally. This never changes local owner controls.
export async function inspectMacRollbackHold({config,connection,stateDir,releaseTrust,state,home=os.homedir(),run=execFile,pointerOverride=null,recoverMissingPointer=true}={}){
 if(config?.platform!=='darwin'||connection?.deviceId!==macColdRepairDeviceId)return null;
 role(config);
 const current=state??await json(path.join(stateDir,'release-channel.json'),{max:262144});
 const {checksum,...body}=current??{};
 if(checksum!==undefined&&checksum!==digest(body))fail('MAC_REPAIR_HOLD_INVALID');
 if(!exact(body,['schemaVersion','accountId','deviceId','channel','highestSequence','highestDigest','selected','transition'])||body.schemaVersion!==1||body.deviceId!==connection.deviceId||body.accountId!==releaseTrust.accountId||body.channel!==releaseTrust.channel||!Number.isSafeInteger(body.highestSequence)||!hex(body.highestDigest)||body.transition!==null||!selectedShape(body.selected))return null;
 const uncertainActiveHold=async()=>{
  let old;try{old=verifyRetainedReleaseOffer(body.selected.input.envelope,context(connection,releaseTrust,body),body.selected.digest);}catch{return null;}
  if(!knownPreviousSource(old.manifest.sourceCommit)||body.highestSequence<=old.manifest.sequence)return null;
  let launcher;try{launcher=JSON.parse((await run('/usr/bin/plutil',['-convert','json','-o','-',plistFile(home)],{timeout:5000,maxBuffer:65536})).stdout);}catch{return null;}
  const root=launcher.WorkingDirectory,base=path.join(home,'Library','Application Support','PersonalCommandsReleases','releases');
  if(typeof root==='string'&&root.startsWith(base+path.sep)&&root!==body.selected.input.root&&launcher.ProgramArguments?.[0]===path.join(root,'runtime','node')&&launcher.ProgramArguments?.[1]===path.join(root,'apps','mcp-http','src','index.mjs'))fail('MAC_REPAIR_HOLD_INVALID');
  return null;
 };
 const recoverPointer=async()=>{
  if(!recoverMissingPointer)return uncertainActiveHold();
  const files=(await names(recordDir(stateDir))).filter(name=>name.endsWith('.json')&&uuid(name.slice(0,-5)));
  if(files.length>64)return uncertainActiveHold();
  let match=null;
  for(const name of files){
   let record;try{record=await json(path.join(recordDir(stateDir),name),{max:1024*1024});}catch{continue;}
   if(record?.phase!=='rolled_back'||record.deviceId!==connection.deviceId||record.accountId!==body.accountId||record.channel!==body.channel)continue;
   let targetSequence;try{targetSequence=JSON.parse(Buffer.from(record.target.input.envelope.payload,'base64')).sequence;}catch{continue;}
   const candidate={schemaVersion:1,repairId:record.repairId,accountId:record.accountId,deviceId:record.deviceId,channel:record.channel,oldDigest:record.rollbackSelection?.digest,targetDigest:record.target?.digest,highestSequence:targetSequence};
   try{const found=await inspectMacRollbackHold({config,connection,stateDir,releaseTrust,state:body,home,run,pointerOverride:JSON.parse(wire(candidate)),recoverMissingPointer:false});if(found){if(match)return uncertainActiveHold();match=found;}}catch{/* An unrelated or partial intent is not an active hold. */}
  }
  return match??uncertainActiveHold();
 };
 // An explicit pointer distinguishes the active rollback from unrelated or
 // interrupted intent files. A damaged referenced record blocks this exact
 // old-selection/HWM pair rather than silently reapplying the failed target.
 let pointer=pointerOverride;try{pointer??=await json(activeHoldFile(stateDir),{optional:true,max:2048});}catch{return recoverPointer();}
 if(!pointer)return recoverPointer();
 const {checksum:pointerChecksum,...pointerBody}=pointer;
 if(pointerChecksum!==digest(pointerBody)||!exact(pointerBody,['schemaVersion','repairId','accountId','deviceId','channel','oldDigest','targetDigest','highestSequence'])||pointer.schemaVersion!==1||!uuid(pointer.repairId)||!hex(pointer.oldDigest)||!hex(pointer.targetDigest)||!Number.isSafeInteger(pointer.highestSequence)||pointer.highestSequence<1)return recoverPointer();
 if(pointer.accountId!==body.accountId||pointer.deviceId!==body.deviceId||pointer.channel!==body.channel||pointer.oldDigest!==body.selected.digest)return recoverPointer();
 // A newer signed offer may advance the watermark before activation. Retain
 // this supervisor/hold until a different runtime is actually selected, while
 // allowing the poller to stage an offer whose digest differs from the hold.
 if(body.highestSequence<pointer.highestSequence||body.highestSequence===pointer.highestSequence&&pointer.targetDigest!==body.highestDigest)return recoverPointer();
 let record;try{record=await json(recordFile(stateDir,pointer.repairId),{max:1024*1024});}catch{fail('MAC_REPAIR_HOLD_INVALID');}
 const {checksum:recordChecksum,...data}=record??{};
 if(recordChecksum!==digest(data)||record.schemaVersion!==1||record.repairId!==pointer.repairId||record.kind!=='mac-operator-cold-fleet-repair-v1'||record.phase!=='rolled_back'||record.accountId!==body.accountId||record.deviceId!==body.deviceId||record.channel!==body.channel||record.connectionIdentity!==connectionIdentity(connection)||record.cleanRuntimeCustodyClaimed!==false)fail('MAC_REPAIR_HOLD_INVALID');
 const previous=Buffer.from(record.previousChannel??'','base64');if(sha256(previous)!==record.previousChannelSha256)fail('MAC_REPAIR_HOLD_INVALID');
 let old;try{old=channel(JSON.parse(previous),{allowStrandedStage:true});}catch{fail('MAC_REPAIR_HOLD_INVALID');}
 if(digest(old.selected)!==digest(record.oldSelected)||!knownPreviousSource(record.oldSourceCommit)||!exact(record.rollbackSelection,['input','digest','operatorRepairId'])||record.rollbackSelection.operatorRepairId!==record.repairId)fail('MAC_REPAIR_HOLD_INVALID');
 const markerState={...body,highestSequence:pointer.highestSequence,highestDigest:pointer.targetDigest,selected:record.rollbackSelection,transition:null};
 if(record.currentStateDigest!==digest(markerState)||body.selected.digest!==record.rollbackSelection.digest||digest(body.selected.input)!==digest(record.rollbackSelection.input))fail('MAC_REPAIR_HOLD_INVALID');
 const oldOffer=verifyRetainedReleaseOffer(old.selected.input.envelope,context(connection,releaseTrust,body),old.selected.digest);
 const target=verifyRetainedReleaseOffer(record.target.input.envelope,context(connection,releaseTrust,body),record.target.digest);
 try{verifiedStrandedStage(old,connection,releaseTrust,oldOffer);}catch{fail('MAC_REPAIR_HOLD_INVALID');}
 if(oldOffer.manifest.sourceCommit!==record.oldSourceCommit||target.manifest.sequence!==pointer.highestSequence||target.digest!==pointer.targetDigest||old.selected.digest!==body.selected.digest||digest(old.selected.input)!==digest(body.selected.input))fail('MAC_REPAIR_HOLD_INVALID');
 return {repairId:record.repairId,targetDigest:target.digest,targetInput:structuredClone(record.target.input)};
}

// Roll back only before the target has produced new journal/custody history.
// The signed target's anti-downgrade watermark remains; the new launcher reads
// the retained old signed worker through a separately checked repair marker.
export async function rollbackMacOfflineFleet({config,stateDir,repairId,expectedChannelSha256,releaseTrust,readConnection,envFile,home=os.homedir(),verifyTree=verifyExecutableReleaseTree,verifyBoundary=verifyMacColdBoundary,inspectHistory=inspectMacColdHistory,authorityFactory=x=>new DeviceAuthority(x)}={}){
 role(config);if(!uuid(repairId)||!hex(expectedChannelSha256)||!path.isAbsolute(stateDir??'')||typeof readConnection!=='function')fail('MAC_REPAIR_INPUT_INVALID');
 const authority=authorityFactory(config);await authority.acquire();
 try{
  authority.assertHeld();const file=path.join(stateDir,'release-channel.json'),raw=await bytes(file,{max:262144});if(sha256(raw)!==expectedChannelSha256)fail('MAC_REPAIR_CHANNEL_CHANGED');
  await ensureRecordDir(stateDir);const state=channel(JSON.parse(raw)),record=await json(recordFile(stateDir,repairId),{max:1024*1024}),{checksum,...body}=record??{};
  if(checksum!==digest(body)||record.kind!=='mac-operator-cold-fleet-repair-v1'||record.repairId!==repairId||!['target','rolled_back'].includes(record.phase)||state.highestSequence!==verifyRetainedReleaseOffer(record.target.input.envelope,context(await readConnection(),releaseTrust,state),record.target.digest).manifest.sequence)fail('MAC_REPAIR_ROLLBACK_INVALID');
  const previous=Buffer.from(record.previousChannel,'base64');if(sha256(previous)!==record.previousChannelSha256)fail('MAC_REPAIR_ROLLBACK_INVALID');const old=channel(JSON.parse(previous),{allowStrandedStage:true});
  if(envFile!==undefined&&envFile!==(record.expectedEnvFile??path.join(record.oldLauncherRoot,'.env')))fail('MAC_REPAIR_ENV_FILE_CHANGED');
  const connection=await readConnection();if(connectionIdentity(connection)!==record.connectionIdentity||state.deviceId!==old.deviceId||state.accountId!==old.accountId||state.channel!==old.channel)fail('MAC_REPAIR_IDENTITY_INVALID');
  const retained=verifyRetainedReleaseOffer(old.selected.input.envelope,context(connection,releaseTrust,state),old.selected.digest);verifiedStrandedStage(old,connection,releaseTrust,retained);
  const bootstrap=await loadInstalledHostConfig({...config,deviceConnectionStateDir:stateDir},{readConnection:async()=>connection});await verifyTree(old.selected.input.root,retained,{nativePins:bootstrap.nativePins});
  const boundary=await verifyBoundary({oldRoot:old.selected.input.root,oldLauncherRoot:record.oldLauncherRoot,targetRoot:record.target.input.root,expectedEnvFile:record.expectedEnvFile??path.join(record.oldLauncherRoot,'.env'),managedStateDir:config.stateDir,oldPids:record.oldPids,home,plistRoot:'target'});
  const target=verifyRetainedReleaseOffer(record.target.input.envelope,context(connection,releaseTrust,state),record.target.digest);
  const historicalUnknown=recordUnknownDisposition(record,target,connection);
  if(historicalUnknown.length&&!consumedMacRepairPredecessor(old,retained))fail('MAC_REPAIR_UNKNOWN_DISPOSITION_INVALID');
  if(boundary.plistSha256!==record.targetPlistSha256||digest(await inspectHistory(config,stateDir,{historicalUnknown}))!==digest(record.history))fail('MAC_REPAIR_ROLLBACK_UNSAFE');
  const selection={input:old.selected.input,digest:old.selected.digest,operatorRepairId:repairId};
  const next={...state,selected:selection,transition:null};
  const updated={...body,phase:'rolled_back',rollbackSelection:selection,currentStateDigest:digest(next)};
  const hold={schemaVersion:1,repairId,accountId:state.accountId,deviceId:state.deviceId,channel:state.channel,oldDigest:old.selected.digest,targetDigest:record.target.digest,highestSequence:state.highestSequence};
  const holdRaw=wire(hold),existingHold=await bytes(activeHoldFile(stateDir),{optional:true,max:2048});
  if(state.selected?.digest===old.selected.digest&&record.phase==='rolled_back'){
   if(digest(state.selected)!==digest(record.rollbackSelection)||!existingHold||!existingHold.equals(Buffer.from(holdRaw))||await validateMacOfflineRepairStartup({config,connection,stateDir,releaseTrust,state,verifyTree,verifyBoundary,inspectHistory})!==true)fail('MAC_REPAIR_ROLLBACK_INVALID');
   return {rolledBack:true,alreadyRolledBack:true,repairId,deviceId:connection.deviceId,selectedSourceCommit:retained.manifest.sourceCommit,highestSequence:state.highestSequence,highestDigest:state.highestDigest,serviceStarted:false};
  }
  if(digest(state.selected)!==digest(record.target)||record.phase==='rolled_back'&&(digest(record.rollbackSelection)!==digest(selection)||record.currentStateDigest!==digest(next)))fail('MAC_REPAIR_ROLLBACK_INVALID');
  if(sha256(await bytes(file,{max:262144}))!==expectedChannelSha256)fail('MAC_REPAIR_CHANNEL_CHANGED');
  if(record.phase==='rolled_back'&&(!existingHold||!existingHold.equals(Buffer.from(holdRaw))))fail('MAC_REPAIR_HOLD_INVALID');
  authority.assertHeld();if(record.phase==='target'){await atomicPrivateWrite(activeHoldFile(stateDir),holdRaw);await syncDirectory(recordDir(stateDir));await atomicPrivateWrite(recordFile(stateDir,repairId),JSON.stringify({...updated,checksum:digest(updated)})+'\n');await syncDirectory(recordDir(stateDir));}
  await atomicPrivateWrite(file,wire(next));await syncDirectory(stateDir);authority.assertHeld();
  return {rolledBack:true,repairId,deviceId:connection.deviceId,selectedSourceCommit:retained.manifest.sourceCommit,highestSequence:next.highestSequence,highestDigest:next.highestDigest,serviceStarted:false};
 }finally{await authority.release();}
}
