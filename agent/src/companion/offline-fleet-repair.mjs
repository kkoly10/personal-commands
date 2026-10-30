import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {DeviceAuthority} from '../device-authority.mjs';
import {verifyReleaseOffer,verifyRetainedReleaseOffer} from '../updates/release-offer.mjs';
import {verifyExecutableReleaseTree} from '../updates/executable-release.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {assertExistingFleetDirectories} from './existing-fleet-bootstrap.mjs';
import {validCommandOutcome} from '../command-outcome.mjs';

// Owner-operated Linux browser service recovery for the first installed host's
// closed-browser readiness defect. This is not a cloud/MCP force-update route.
export const offlineRepairSource='07a1aa112e822bdd1e599314246e841522ea9aea';
export const offlineRepairRecordLimit=1024*1024;
const supportedCgroup='/sys/fs/cgroup/system.slice/pc-browser-worker.service';
const fail=code=>{throw updateError(code);};
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const digest=v=>sha256(canonical(v));
const repairDirectory=state=>path.join(state,'operator-cold-repairs');
const recordFile=(state,id)=>path.join(repairDirectory(state),id+'.json');
const within=(root,file)=>file===root||file.startsWith(root+path.sep);
function assertRecordedProcessGone(pid){if(!Number.isSafeInteger(pid)||pid<1)fail('OFFLINE_REPAIR_PROFILE_OWNER_UNCONFIRMED');try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH')return;fail('OFFLINE_REPAIR_PROFILE_OWNER_UNCONFIRMED');}fail('OFFLINE_REPAIR_PROFILE_OWNER_ALIVE');}
async function bytes(file,{optional=false,max=16*1024*1024}={}){
 let h;try{for(let dir=path.dirname(path.resolve(file));;dir=path.dirname(dir)){const s=await fs.lstat(dir);if(!s.isDirectory()||s.isSymbolicLink())fail('OFFLINE_REPAIR_DIRECTORY_INVALID');if(path.dirname(dir)===dir)break;}const a=await fs.lstat(file);if(!a.isFile()||a.isSymbolicLink()||!ownerModeMatches(a)||a.size>max)fail('OFFLINE_REPAIR_FILE_INVALID');h=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));const b=await h.stat();if(a.dev!==b.dev||a.ino!==b.ino||a.size!==b.size||a.mtimeMs!==b.mtimeMs)fail('OFFLINE_REPAIR_FILE_CHANGED');const value=await h.readFile(),c=await h.stat(),p=await fs.lstat(file);if(c.size!==b.size||c.mtimeMs!==b.mtimeMs||c.ctimeMs!==b.ctimeMs||p.ino!==b.ino||p.dev!==b.dev||p.isSymbolicLink())fail('OFFLINE_REPAIR_FILE_CHANGED');return value;}catch(e){if(optional&&e.code==='ENOENT')return null;throw e;}finally{await h?.close();}
}
async function json(file,options){const value=await bytes(file,options);if(value===null)return null;try{return JSON.parse(value);}catch{fail('OFFLINE_REPAIR_FILE_INVALID');}}
async function ownedDirectory(directory,{create=false}={}){
 if(create)await fs.mkdir(directory,{recursive:true,mode:0o700});
 for(let current=directory;;current=path.dirname(current)){const s=await fs.lstat(current);if(!s.isDirectory()||s.isSymbolicLink()||current===directory&&!ownerModeMatches(s))fail('OFFLINE_REPAIR_DIRECTORY_INVALID');if(path.dirname(current)===current)break;}
}
function assertRole(config){if(config?.platform!=='linux'||(config.arch??process.arch)!=='x64'||config.runtimeRole!=='browser-only-worker'||![config.stateDir,config.killSwitchFile].every(v=>typeof v==='string'&&path.isAbsolute(v)))fail('OFFLINE_REPAIR_LINUX_BROWSER_ONLY');}
function stateValue(value){const {checksum,...body}=value??{};if(!exact(body,['schemaVersion','accountId','deviceId','channel','highestSequence','highestDigest','selected','transition'])||checksum!==digest(body)||body.schemaVersion!==1||!hex(body.accountId)||!uuid(body.deviceId)||body.channel!=='owner-development'||!Number.isSafeInteger(body.highestSequence)||body.highestSequence<1||!hex(body.highestDigest)||!body.selected)fail('OFFLINE_REPAIR_CHANNEL_INVALID');return body;}
function wireState(value){return JSON.stringify({...value,checksum:digest(value)})+'\n';}
async function newFile(file,value){const h=await fs.open(file,'wx',0o600);try{await h.writeFile(value);await h.sync();}finally{await h.close();}await syncDirectory(path.dirname(file));}
async function inventory(directory,validate,{optional=true}={}){
 let names;try{await ownedDirectory(directory);names=(await fs.readdir(directory)).sort();}catch(e){if(optional&&e.code==='ENOENT')return [];throw e;}
 const rows=[];for(const name of names){if(!uuid(name.slice(0,-5))&&!/^[a-f0-9]{64}\.json$/.test(name)&&!(name.endsWith('.hold.json')&&uuid(name.slice(0,-10))))fail('OFFLINE_REPAIR_HISTORY_INVALID');const value=await bytes(path.join(directory,name));let parsed;try{parsed=JSON.parse(value);}catch{fail('OFFLINE_REPAIR_HISTORY_INVALID');}await validate?.(parsed,name);rows.push({name,sha256:sha256(value),bytes:value.length});}return rows;
}
export async function inspectOfflineRepairHistory(config,stateDir){
 assertRole(config);const controls=[];
 for(const file of new Set([config.killSwitchFile,...[config.stateDir,stateDir].flatMap(root=>['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED','PRIVATE_REMOTE.json','full-control.json','owner-settings.json'].map(name=>path.join(root,name)))])){
  const value=await bytes(file,{optional:true});controls.push({file,sha256:value===null?null:sha256(value)});
  if(value!==null&&['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'].includes(path.basename(file)))fail('OFFLINE_REPAIR_OWNER_CONTROL_ACTIVE');
  if(file===config.killSwitchFile&&value!==null)fail('OFFLINE_REPAIR_OWNER_CONTROL_ACTIVE');
  if(path.basename(file)==='PRIVATE_REMOTE.json'&&value!==null){let r;try{r=JSON.parse(value);}catch{fail('OFFLINE_REPAIR_OWNER_CONTROL_ACTIVE');}if(r.version!==1||r.active!==false||!Number.isSafeInteger(r.epoch)||r.epoch<0)fail('OFFLINE_REPAIR_OWNER_CONTROL_ACTIVE');}
 }
 const dispatch=await inventory(path.join(stateDir,'runtime-dispatch'),(r,name)=>{if(r.version!==1||r.jobSha256+'.json'!==name||!hex(r.dispatchSha256)||!Number.isSafeInteger(r.generation)||r.generation<1||r.state!=='completed'||r.resultSha256!==undefined&&!hex(r.resultSha256)||Object.keys(r).some(k=>!['version','jobSha256','dispatchSha256','generation','state','resultSha256'].includes(k)))fail('OFFLINE_REPAIR_RPC_UNCONFIRMED');},{optional:false});
 const browsers=await inventory(path.join(config.stateDir,'managed-browser','receipts'),async(r,name)=>{
  if(!uuid(r.sessionId)||r.sessionId+'.json'!==name||r.state!=='closed'||typeof r.owner!=='string'||!r.owner||!['profileId','openOperationId'].every(k=>typeof r[k]==='string'&&/^[a-zA-Z0-9][\w-]{0,79}$/.test(r[k]))||!['agent','human','paused','transitioning'].includes(r.controller)||!Array.isArray(r.operations)||!Array.isArray(r.downloads)||r.operations.length>2000||r.downloads.length>2000||r.operations.some(o=>!['not_started','observed','unknown'].includes(o?.state))||r.downloads.some(d=>!['unknown','completed','canceled','size_limit'].includes(d?.state)))fail('OFFLINE_REPAIR_BROWSER_NOT_CLOSED');
  const directory=path.join(config.stateDir,'managed-browser',sha256(r.owner+'\0'+r.profileId)),profile=path.join(directory,'profile');
  try{await ownedDirectory(directory);const owner=await json(path.join(directory,'process.json'),{optional:true,max:16384});if(owner!==null)assertRecordedProcessGone(owner.pid);}catch(e){if(e.code!=='ENOENT')throw e;}
  try{await ownedDirectory(profile);const lock=path.join(profile,'SingletonLock');let stat;try{stat=await fs.lstat(lock);}catch(e){if(e.code!=='ENOENT')throw e;}if(stat){if(!stat.isSymbolicLink())fail('OFFLINE_REPAIR_PROFILE_OWNER_UNCONFIRMED');const target=await fs.readlink(lock);assertRecordedProcessGone(Number(target.slice(target.lastIndexOf('-')+1)));}}catch(e){if(e.code!=='ENOENT')throw e;}
 });
 if(browsers.length>256)fail('OFFLINE_REPAIR_BROWSER_HISTORY_CAPACITY');
 const custody=await inventory(path.join(stateDir,'runtime-custody'),null,{optional:false});
 const idempotency=await bytes(config.idempotencyFile??path.join(config.stateDir,'idempotency.jsonl'),{optional:true});
 if(idempotency){const last=new Map();for(const line of idempotency.toString('utf8').split('\n'))if(line.trim()){let r;try{r=JSON.parse(line);}catch{fail('OFFLINE_REPAIR_IDEMPOTENCY_INVALID');}if(typeof r?.operationId!=='string'||typeof r.tool!=='string'||typeof r.fingerprint!=='string'||!Number.isFinite(Date.parse(r.ts))||!['reserved','completed','failed_or_uncertain'].includes(r.status)||r.executionOutcome!==undefined&&!validCommandOutcome(r.executionOutcome))fail('OFFLINE_REPAIR_IDEMPOTENCY_INVALID');last.set(r.operationId,r);}for(const r of last.values())if(r.status!=='completed'||r.executionOutcome&&(r.executionOutcome.pending||r.executionOutcome.status==='running'||r.executionOutcome.exitCode===null))fail('OFFLINE_REPAIR_OPERATION_UNCONFIRMED');}
 const routines=await bytes(path.join(config.stateDir,'routines.json'),{optional:true});
 if(routines){let r;try{r=JSON.parse(routines);}catch{fail('OFFLINE_REPAIR_ROUTINES_INVALID');}if(r.version!==1||!Array.isArray(r.routines)||r.routines.some(v=>v.deleted!==true)||!Array.isArray(r.runs)||r.runs.some(v=>!['completed','failed'].includes(v.status)))fail('OFFLINE_REPAIR_ROUTINES_NOT_IDLE');}
 for(const name of ['documents','downloads','searches','tasks','maintenance','admin']){const folder=path.join(config.stateDir,name);try{await ownedDirectory(folder);if((await fs.readdir(folder)).length)fail('OFFLINE_REPAIR_UNSUPPORTED_HISTORY');}catch(e){if(e.code!=='ENOENT')throw e;}}
 return {controls,dispatch,browsers,custody,idempotencySha256:idempotency===null?null:sha256(idempotency),routinesSha256:routines===null?null:sha256(routines)};
}
// This default verifier observes the actual Linux process table/cgroup. An
// injected verifier is used only by source tests, never selected by CLI input.
export async function verifyLinuxColdBoundary({oldRoot,targetRoot,cgroup,retiredProcesses,startup=false}){
 if(process.platform!=='linux'||cgroup!==supportedCgroup||await fs.realpath(cgroup)!==cgroup||!Array.isArray(retiredProcesses)||retiredProcesses.length<2||retiredProcesses.length>16)fail('OFFLINE_REPAIR_COLD_PROOF_REQUIRED');
 if(await fs.readlink('/proc/self/exe')!==path.join(targetRoot,'runtime/node')||(await fs.stat('/proc/self')).uid!==process.getuid())fail('OFFLINE_REPAIR_EXECUTABLE_NOT_VERIFIED');
 if(!(await fs.readFile('/proc/self/cgroup','utf8')).split('\n').includes('0::'+cgroup.slice('/sys/fs/cgroup'.length)))fail('OFFLINE_REPAIR_SERVICE_IDENTITY_REQUIRED');
 const allowed=new Set([process.pid]);if(startup){const args=(await fs.readFile('/proc/'+process.ppid+'/cmdline','utf8')).split('\0').filter(Boolean);if(!args.includes(path.join(targetRoot,'scripts/start-browser-device.mjs'))||await fs.readlink('/proc/'+process.ppid+'/exe')!==path.join(targetRoot,'runtime/node')||(await fs.stat('/proc/'+process.ppid)).uid!==process.getuid())fail('OFFLINE_REPAIR_PARENT_NOT_VERIFIED');allowed.add(process.ppid);}
 const members=(await fs.readFile(path.join(cgroup,'cgroup.procs'),'utf8')).trim().split(/\s+/).filter(Boolean).map(Number);if(!members.includes(process.pid)||members.some(pid=>!allowed.has(pid)))fail('OFFLINE_REPAIR_SERVICE_STILL_ACTIVE');
 for(const row of retiredProcesses){if(!exact(row,['pid','startTicks'])||!Number.isSafeInteger(row.pid)||row.pid<1||typeof row.startTicks!=='string'||!/^\d+$/.test(row.startTicks))fail('OFFLINE_REPAIR_COLD_PROOF_REQUIRED');try{const stat=await fs.readFile('/proc/'+row.pid+'/stat','utf8'),ticks=stat.slice(stat.lastIndexOf(')')+2).split(' ')[19];if(ticks===row.startTicks)fail('OFFLINE_REPAIR_OLD_PROCESS_ALIVE');}catch(e){if(e.code!=='ENOENT')throw e;}}
 for(const name of await fs.readdir('/proc'))if(/^\d+$/.test(name)){
  const pid=Number(name);if(allowed.has(pid))continue;let comm,args;try{comm=(await fs.readFile('/proc/'+name+'/comm','utf8')).trim();args=(await fs.readFile('/proc/'+name+'/cmdline','utf8')).split('\0').filter(Boolean);}catch(e){if(e.code==='ENOENT'||e.code==='ESRCH')continue;fail('OFFLINE_REPAIR_PROCESS_OBSERVATION_UNAVAILABLE');}
  if(/chrome|chromium/i.test(comm))fail('OFFLINE_REPAIR_BROWSER_PROCESS_ALIVE');
  let executable;try{executable=await fs.readlink('/proc/'+name+'/exe');}catch(e){if(!['ENOENT','ESRCH','EACCES','EPERM','EINVAL'].includes(e.code))throw e;}
  if(/chrome|chromium/i.test(path.basename(executable??'')))fail('OFFLINE_REPAIR_BROWSER_PROCESS_ALIVE');
  if(executable&&(within(oldRoot,executable)||within(targetRoot,executable))||args.some(arg=>path.isAbsolute(arg)&&(within(oldRoot,arg)||within(targetRoot,arg))))fail('OFFLINE_REPAIR_OWNED_PROCESS_ALIVE');
 }
 return {kind:'observed-linux-cold-boundary',cgroup,retiredProcesses,observedAt:new Date().toISOString(),oldOwnedProcesses:0,browserProcesses:0};
}
function context(config,connection,trust,state){return {...trust,deviceId:connection.deviceId,platform:'linux',arch:'x64',highestSequence:state.highestSequence,highestDigest:state.highestDigest};}
function connectionDigest(c){if(!uuid(c?.deviceId)||typeof c.url!=='string'||typeof c.token!=='string'||c.token.length<24)fail('OFFLINE_REPAIR_IDENTITY_MISMATCH');return digest({url:c.url,deviceId:c.deviceId,tokenHash:sha256(c.token)});}

export async function repairOfflineFleet({config,stateDir,installedRoot,envelope,releaseTrust,readConnection,expectedChannelSha256,repairId,cgroup,retiredProcesses,verifyBoundary=verifyLinuxColdBoundary,verifyTree=verifyExecutableReleaseTree,authorityFactory=value=>new DeviceAuthority(value)}={}){
 assertRole(config);if(!uuid(repairId)||!hex(expectedChannelSha256)||typeof stateDir!=='string'||!path.isAbsolute(stateDir)||typeof installedRoot!=='string'||!path.isAbsolute(installedRoot)||typeof readConnection!=='function')fail('OFFLINE_REPAIR_INPUT_INVALID');
 await assertExistingFleetDirectories({stateDir:config.stateDir,connectionStateDir:stateDir,installedRoot});
 const authority=authorityFactory(config);await authority.acquire();
 try{
  authority.assertHeld();const file=path.join(stateDir,'release-channel.json'),original=await bytes(file,{max:262144});
  try{await ownedDirectory(repairDirectory(stateDir));}catch(e){if(e.code!=='ENOENT')throw e;}
  const existingRecord=await json(recordFile(stateDir,repairId),{optional:true,max:offlineRepairRecordLimit});
  if(existingRecord&&sha256(original)!==expectedChannelSha256){
   const current=stateValue(JSON.parse(original)),connection=await readConnection();
   if(existingRecord.previousChannelSha256!==expectedChannelSha256||current.selected?.operatorRepairId!==repairId||path.resolve(current.selected.input?.root??'')!==path.resolve(installedRoot))fail('OFFLINE_REPAIR_CHANNEL_CHANGED');
   const approved=verifyRetainedReleaseOffer(envelope,context(config,connection,releaseTrust,current),current.selected.digest);if(digest(approved.envelope)!==digest(current.selected.input.envelope))fail('OFFLINE_REPAIR_TARGET_INVALID');
   await validateOfflineRepairStartup({config,connection,stateDir,releaseTrust,state:current,verifyTree,verifyBoundary:args=>verifyBoundary({...args,startup:false})});authority.assertHeld();
   return {repaired:true,alreadyRepaired:true,repairId,deviceId:current.deviceId,sourceCommit:approved.manifest.sourceCommit,releaseDigest:approved.digest,highestSequence:current.highestSequence,oldCustodyPreserved:true,operationHistoryPreserved:true,cleanRuntimeCustodyClaimed:false,serviceStarted:false};
  }
  if(sha256(original)!==expectedChannelSha256)fail('OFFLINE_REPAIR_CHANNEL_CHANGED');
  const prior=stateValue(JSON.parse(original));if(prior.transition!==null||!exact(prior.selected,['input','digest','custodyId'])||!uuid(prior.selected.custodyId)||!hex(prior.selected.digest))fail('OFFLINE_REPAIR_PRIOR_SELECTION_INVALID');
  const connection=await readConnection();if(!uuid(connection?.deviceId)||connection.deviceId!==prior.deviceId||prior.accountId!==releaseTrust.accountId||prior.channel!==releaseTrust.channel||typeof connection.token!=='string'||connection.token.length<24)fail('OFFLINE_REPAIR_IDENTITY_MISMATCH');
  const old=verifyRetainedReleaseOffer(prior.selected.input.envelope,context(config,connection,releaseTrust,prior),prior.selected.digest);
  if(old.manifest.sourceCommit!==offlineRepairSource||old.artifact.platform!=='linux'||!path.isAbsolute(prior.selected.input.root))fail('OFFLINE_REPAIR_SOURCE_UNSUPPORTED');
  const accepted=verifyReleaseOffer(envelope,context(config,connection,releaseTrust,prior));
  if(accepted.manifest.sourceCommit===offlineRepairSource||accepted.manifest.sequence<=old.manifest.sequence||accepted.manifest.deviceIds.length!==1||accepted.manifest.deviceIds[0]!==connection.deviceId)fail('OFFLINE_REPAIR_TARGET_INVALID');
  await verifyTree(prior.selected.input.root,old,{nativePins:null});await verifyTree(installedRoot,accepted,{nativePins:null});authority.assertHeld();
  const identity=connectionDigest(connection),history=await inspectOfflineRepairHistory(config,stateDir),boundary=await verifyBoundary({oldRoot:prior.selected.input.root,targetRoot:installedRoot,cgroup,retiredProcesses});
  const selection={input:{root:installedRoot,envelope:accepted.envelope},digest:accepted.digest,operatorRepairId:repairId};
  const next={...prior,highestSequence:Math.max(prior.highestSequence,accepted.manifest.sequence),highestDigest:accepted.digest,selected:selection,transition:null};
  const body={schemaVersion:1,kind:'operator-cold-fleet-repair-v1',repairId,accountId:prior.accountId,deviceId:prior.deviceId,channel:prior.channel,previousChannelSha256:expectedChannelSha256,previousChannel:original.toString('base64'),oldSourceCommit:offlineRepairSource,oldSelected:prior.selected,target:selection,nextStateDigest:digest(next),connectionIdentity:identity,history,boundary,reason:'CLOSED_BROWSER_HISTORY_READINESS_DEFECT',cleanRuntimeCustodyClaimed:false};
  let record={...body,checksum:digest(body)};
  if(existingRecord){const {checksum,...savedBody}=existingRecord;if(checksum!==digest(savedBody)||digest({...savedBody,boundary})!==digest(body))fail('OFFLINE_REPAIR_INTENT_CHANGED');record=existingRecord;}
  const serialized=JSON.stringify(record)+'\n';if(Buffer.byteLength(serialized)>offlineRepairRecordLimit)fail('OFFLINE_REPAIR_RECORD_TOO_LARGE');
  const folder=repairDirectory(stateDir);await ownedDirectory(folder,{create:true});
  // An existing repair ID is not overwritten; reconciliation inspects the exact
  // record/channel after any lost acknowledgement, never increments a release.
  if(!existingRecord)await newFile(recordFile(stateDir,repairId),serialized);
  await verifyBoundary({oldRoot:prior.selected.input.root,targetRoot:installedRoot,cgroup,retiredProcesses});const repeated=await inspectOfflineRepairHistory(config,stateDir);
  if(digest(repeated)!==digest(history)||connectionDigest(await readConnection())!==identity||sha256(await bytes(file,{max:262144}))!==expectedChannelSha256)fail('OFFLINE_REPAIR_STATE_CHANGED');
  authority.assertHeld();await atomicPrivateWrite(file,wireState(next));await syncDirectory(stateDir);authority.assertHeld();
  if(sha256(await bytes(file,{max:262144}))!==sha256(Buffer.from(wireState(next))))fail('OFFLINE_REPAIR_COMMIT_UNCONFIRMED');
  return {repaired:true,alreadyRepaired:false,repairId,deviceId:prior.deviceId,sourceCommit:accepted.manifest.sourceCommit,releaseDigest:accepted.digest,highestSequence:next.highestSequence,oldCustodyPreserved:true,operationHistoryPreserved:true,cleanRuntimeCustodyClaimed:false,serviceStarted:false};
 }finally{await authority.release();}
}

export async function validateOfflineRepairStartup({config,connection,stateDir,releaseTrust,state,verifyBoundary=verifyLinuxColdBoundary,verifyTree=verifyExecutableReleaseTree}={}){
 const selected=state?.selected;if(!selected?.operatorRepairId)return false;assertRole(config);
 if(!uuid(selected.operatorRepairId)||selected.custodyId!==undefined||!exact(selected,['input','digest','operatorRepairId']))fail('OFFLINE_REPAIR_STARTUP_INVALID');
 await ownedDirectory(repairDirectory(stateDir));
 const record=await json(recordFile(stateDir,selected.operatorRepairId),{max:offlineRepairRecordLimit}),{checksum,...body}=record??{};
 if(checksum!==digest(body)||record.schemaVersion!==1||record.kind!=='operator-cold-fleet-repair-v1'||record.repairId!==selected.operatorRepairId||record.accountId!==state.accountId||record.deviceId!==connection.deviceId||record.channel!==state.channel||record.oldSourceCommit!==offlineRepairSource||record.cleanRuntimeCustodyClaimed!==false||digest(record.target)!==digest(selected)||connectionDigest(connection)!==record.connectionIdentity)fail('OFFLINE_REPAIR_STARTUP_INVALID');
 const previous=Buffer.from(record.previousChannel,'base64');if(sha256(previous)!==record.previousChannelSha256)fail('OFFLINE_REPAIR_STARTUP_INVALID');const old=stateValue(JSON.parse(previous));if(digest(old.selected)!==digest(record.oldSelected)||old.accountId!==state.accountId||old.deviceId!==connection.deviceId||old.channel!==state.channel||old.transition!==null)fail('OFFLINE_REPAIR_STARTUP_INVALID');
 const oldAccepted=verifyRetainedReleaseOffer(old.selected.input.envelope,context(config,connection,releaseTrust,old),old.selected.digest);if(oldAccepted.manifest.sourceCommit!==offlineRepairSource)fail('OFFLINE_REPAIR_SOURCE_UNSUPPORTED');
 const current={...state,transition:null};delete current.checksum;if(digest(current)!==record.nextStateDigest)fail('OFFLINE_REPAIR_STARTUP_CHANGED');
 if(state.transition!==null){const expected={from:selected,to:{input:selected.input,digest:selected.digest},phase:'staged'};if(digest(state.transition)!==digest(expected))fail('OFFLINE_REPAIR_STARTUP_TRANSITION_INVALID');}
 const accepted=verifyRetainedReleaseOffer(selected.input.envelope,context(config,connection,releaseTrust,state),selected.digest);if(accepted.manifest.sequence!==state.highestSequence||accepted.manifest.sourceCommit===offlineRepairSource)fail('OFFLINE_REPAIR_TARGET_INVALID');
 await verifyTree(selected.input.root,accepted,{nativePins:null});
 await verifyBoundary({oldRoot:old.selected.input.root,targetRoot:selected.input.root,cgroup:record.boundary.cgroup,retiredProcesses:record.boundary.retiredProcesses,startup:true});
 if(digest(await inspectOfflineRepairHistory(config,stateDir))!==digest(record.history))fail('OFFLINE_REPAIR_HISTORY_CHANGED');
 return true;
}
