import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import fsSync from 'node:fs';
import {StringDecoder} from 'node:string_decoder';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {killSwitchStatus} from '../policy.mjs';
import {ownerModeMatches} from '../state-file-platform.mjs';
import {validCommandOutcome} from '../command-outcome.mjs';
import {validTaskFailure} from '../tasks/task-execution-evidence.mjs';
import {browserHostedToolNames} from '../devices/browser-hosted-runtime.mjs';
import {observeProtectedMaintenance} from '../platform/windows-maintenance-observer.mjs';
import {loadWindowsFrozenCheckpoint,frozenRowMatches} from './windows-frozen-idempotency.mjs';
import {observeFrozenTaskCheckpoint,recheckFrozenTaskCheckpoints} from './frozen-task-checkpoint.mjs';
import {observeFrozenUnpublishedDocument,recheckFrozenUnpublishedDocuments} from './frozen-document-checkpoint.mjs';

const BYTE_LIMIT=1024*1024;
const pendingTask=new Set(['queued','running','committing','paused','uncertain']);
const taskStates=new Set([...pendingTask,'completed','failed']);
const receiptStates=new Set(['reserved','completed','failed_or_uncertain']);
const downloadStates=new Set(['running','completed','failed','cancelled','interrupted']);
const browserStates=new Set(['opening','ready','recovering','recovery_required','disconnected','closed']);
const metadataTools=new Set(['system.health','policy.status']);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashPattern=/^[a-f0-9]{64}$/;

export function windowsNativePauseDirectory(config){
 const directory=config.deviceConnectionStateDir;
 if((config.platform??process.platform)!=='win32'||typeof directory!=='string'||!path.isAbsolute(directory))return null;
 return path.resolve(directory).toLowerCase()===path.resolve(config.stateDir).toLowerCase()?null:directory;
}

// Observation only: never acquire a manager's authority, invoke a tool handler,
// reconcile an external effect, initialize lazy browsers, or change controls.
// These counts are deliberately not an atomic admission/activation permit.
async function directory(root,parts){
 let dir=root;
 for(const part of ['',...parts]){
  dir=path.join(dir,part);
  try{const s=await fs.lstat(dir);if(!s.isDirectory()||s.isSymbolicLink())throw Error();}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
 }
 const names=(async function*(){const entries=await fs.opendir(dir,{bufferSize:64});for await(const entry of entries)yield entry.name;})();return {dir,names};
}
async function regular(file,maxBytes=65536){
 let h,bytes;
 try{
  const before=fsSync.lstatSync(file);
  if(!before.isFile()||before.isSymbolicLink()||before.size>maxBytes||!ownerModeMatches(before))throw Error();
  // Close within one JS turn. A shadow observer must never retain a Windows
  // metadata handle across an await while its manager atomically replaces it.
  h=fsSync.openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  const a=fsSync.fstatSync(h);if(!a.isFile()||a.dev!==before.dev||a.ino!==before.ino||a.size>maxBytes)throw Error();
  bytes=fsSync.readFileSync(h);const b=fsSync.fstatSync(h);
  if(bytes.length>maxBytes||a.size!==b.size||a.mtimeMs!==b.mtimeMs||bytes.length!==b.size)throw Error();
 }finally{if(h!==undefined)fsSync.closeSync(h);}
 await yieldTurn();return bytes;
}

export async function readIdempotencyHistory(file,maxRecordBytes=BYTE_LIMIT){
 const rows=new Map(),decoder=new StringDecoder('utf8'),buffer=Buffer.alloc(65536);let pending='',position=0,identity;
 const line=text=>{if(!text.trim())return;if(Buffer.byteLength(text)>maxRecordBytes)throw Error();const r=JSON.parse(text);if(typeof r.operationId!=='string'||r.operationId.length>256||typeof r.tool!=='string'||typeof r.fingerprint!=='string'||!Number.isFinite(Date.parse(r.ts))||!receiptStates.has(r.status)||r.executionOutcome!==undefined&&!validCommandOutcome(r.executionOutcome))throw Error();rows.set(r.operationId,r);};
 for(;;){
  let h,n;
  try{
   const before=fsSync.lstatSync(file);if(!before.isFile()||before.isSymbolicLink()||!ownerModeMatches(before))throw Error();
   h=fsSync.openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));const a=fsSync.fstatSync(h);if(!a.isFile()||a.ino!==before.ino||a.dev!==before.dev)throw Error();
   const signature=[a.ino,a.dev,a.size,a.mtimeMs,a.ctimeMs].join(':');if(identity!==undefined&&identity!==signature)throw Error();identity=signature;
   n=fsSync.readSync(h,buffer,0,buffer.length,position);const b=fsSync.fstatSync(h);if([b.ino,b.dev,b.size,b.mtimeMs,b.ctimeMs].join(':')!==identity)throw Error();
   if(!n&&position!==b.size)throw Error();
  }finally{if(h!==undefined)fsSync.closeSync(h);}
  if(!n)break;position+=n;pending+=decoder.write(buffer.subarray(0,n));let at;while((at=pending.indexOf('\n'))>=0){line(pending.slice(0,at));pending=pending.slice(at+1);}if(Buffer.byteLength(pending)>maxRecordBytes)throw Error();await yieldTurn();
 }
 pending+=decoder.end();if(pending)line(pending);return rows;
}

export function idempotencyBlocksUpdate(row){
 if(!row||!receiptStates.has(row.status))throw Error();
 // fail() is appended after the awaited invocation unwinds. It preserves an
 // unknown effect and forbids replay; it is not a still-running invocation.
 return row.status==='reserved';
}
export function terminalAppExecutionUnconfirmed(row){
 return row.tool==='terminal.app_run'&&(row.status!=='completed'||!row.executionOutcome||row.executionOutcome.pending||row.executionOutcome.status==='running'||row.executionOutcome.exitCode===null);
}
export function taskBlocksUpdate(record,receipts){
 if(!record||!taskStates.has(record.status)||!(receipts instanceof Map))throw Error();
 if(!pendingTask.has(record.status))return false;
 const f=record.failure,p=f?.process,step=record.inFlight;
 // A command can finish unsuccessfully while the task still requires human
 // reconciliation. Keep its task state/step/replay fences entirely unchanged.
 if(record.status!=='uncertain'||!['TASK_STEP_FAILED','TASK_RECONCILIATION_REQUIRED','TASK_CANCELLED'].includes(record.reasonCode)||!validTaskFailure(f)||f.reasonCode!=='NONZERO_EXIT'||f.tool!=='process.exec'||!Number.isFinite(Date.parse(f.observedAt))||
  step?.tool!==f.tool||step.index!==f.stepIndex||step.index!==record.completedSteps||step.sideEffect!==true||step.uncertainOutcome!==true||
  p?.status!=='exited'||!Number.isSafeInteger(p.exitCode)||p.exitCode===0||p.timedOut!==false||p.signal!==null)return true;
 const candidates=[...receipts.values()].filter(row=>row.tool==='process.exec'&&row.executionOutcome?.sessionId===p.sessionId);
 if(candidates.length!==1)return true;
 const row=candidates[0],o=row.executionOutcome;
 return !(row.status==='completed'&&hashPattern.test(row.resultHash??'')&&validCommandOutcome(o)&&o.successful===false&&o.status==='exited'&&o.exitCode===p.exitCode&&o.pending===false&&o.timedOut===false&&o.signal===null);
}
const receiptLifetimeMetadata=row=>JSON.stringify([row.operationId,row.tool,row.fingerprint,row.status,row.ts,row.resultHash??null,row.executionOutcome??null]);

export async function runtimeUpdateReadiness(runtime,{observeMaintenance=observeProtectedMaintenance}={}){
 const reasons=new Set(), unknown=new Set(),unsampled=new Set(), counts=Object.fromEntries(['processes','inflight','documents','queued','resourceLeases','activeTasks','taskWrites','idempotency','terminalUnconfirmed','downloads','searches','maintenance','admin','browsers','humanBrowsers','browserEffects','browserDownloads','humanSessions','humanPairings','routines','taskJournal','idempotencyJournal','downloadJournal','browserJournal','documentJournal','maintenanceJournal'].map(k=>[k,null]));
 const read=regular;
 // This role deliberately does not construct desktop download/search managers.
 // Treat them as unsupported only while the actual registry is exactly the
 // browser-only allowlist. A leaked tool or malformed manager stays unknown.
 const browserOnly=runtime.config.runtimeRole==='browser-only-worker'&&runtime.config.platform==='linux'&&runtime.registry instanceof Map&&runtime.registry.size===browserHostedToolNames.length&&browserHostedToolNames.every(name=>runtime.registry.get(name)?.name===name);
 const json=async(file,maxBytes)=>JSON.parse((await read(file,maxBytes)).toString('utf8'));
 const unavailable=name=>{unknown.add(name);};
 const count=(name,value)=>{if(!Number.isSafeInteger(value)||value<0){unavailable(name);counts[name]=null;}else counts[name]=value;};
 const inspect=(name,fn)=>{try{fn();}catch{unavailable(name);counts[name]=null;}};
 const map=(value)=>{if(!(value instanceof Map))throw Error();return value;};
 const states=(value,field,allowed,pending)=>{let n=0;for(const row of map(value).values()){if(!row||!allowed.has(row[field]))throw Error();if(pending.has(row[field]))n++;}return n;};
 const disk=async(name,fn)=>{try{await fn();}catch{unavailable(name);counts[name]=null;}};
 let frozenRows=new Map();
 if((runtime.config.platform??process.platform)==='win32'){try{const checkpoint=await loadWindowsFrozenCheckpoint(runtime.config);if(checkpoint)frozenRows=checkpoint.rows;}catch{unavailable('idempotencyJournal');}}
 const frozen=row=>frozenRowMatches(frozenRows,row);
 const activity=runtime.updateReadinessActivity;
 const before=activity?.generation;
 const controlBefore=runtime.updateControlEpoch,privacyBefore=runtime.privacy?.refresh().generation;
 const admissionBefore=runtime.coordinator?.nextId;
 if(!runtime.initialized||runtime.closed)reasons.add('RUNTIME_INACTIVE');
 let controls={stop:null,privateHuman:null,safetyHold:null,connectionPaused:null};
 try{const s=await killSwitchStatus(runtime.config);controls.stop=s.ownerEmergencyStopActive;controls.safetyHold=s.safetyHoldActive;if(s.active)reasons.add('STOP_OR_SAFETY_HOLD');}catch{unavailable('controls');}
 try{const s=runtime.privacy.refresh();if(typeof s.privateHuman!=='boolean')throw Error();controls.privateHuman=s.privateHuman;if(s.privateHuman)reasons.add('PRIVATE_HUMAN');if(runtime.privacy.faulted)unavailable('controls');}catch{unavailable('controls');}
 inspect('processes',()=>count('processes',states(runtime.processManager.sessions,'status',new Set(['running','exited','error']),new Set(['running']))));
 inspect('inflight',()=>{count('inflight',[...map(activity.active).values()].filter(tool=>!metadataTools.has(tool)).length);count('documents',[...activity.active.values()].filter(tool=>typeof tool==='string'&&tool.startsWith('documents.')).length);});
 inspect('queued',()=>{if(!Array.isArray(runtime.coordinator.waiters))throw Error();count('queued',runtime.coordinator.waiters.length);count('resourceLeases',[...map(runtime.coordinator.active).values()].filter(row=>{if(!Array.isArray(row.resources))throw Error();return row.resources.length>0;}).length);});
 inspect('activeTasks',()=>count('activeTasks',map(runtime.activeTasks).size));
 inspect('taskWrites',()=>count('taskWrites',map(runtime.tasks.queue).size));
 inspect('idempotency',()=>{let n=0;for(const r of map(runtime.idempotency.entries).values())if(idempotencyBlocksUpdate(r)&&!frozen(r))n++;count('idempotency',n);});
 inspect('terminalUnconfirmed',()=>{let n=0;for(const r of map(runtime.idempotency.entries).values())if(terminalAppExecutionUnconfirmed(r)&&!frozen(r))n++;count('terminalUnconfirmed',n);});
 inspect('downloads',()=>{if(browserOnly&&runtime.registry.downloadManager===undefined){count('downloads',0);return;}count('downloads',states(runtime.registry.downloadManager.jobs,'status',downloadStates,new Set(['running','interrupted'])));});
 inspect('searches',()=>{if(browserOnly&&runtime.registry.searches===undefined){count('searches',0);return;}let n=0;for(const s of map(runtime.registry.searches.sessions).values()){if(!['running','completed','limited','failed','timed_out','cancelled'].includes(s.status))throw Error();if(s.status==='running'||s.workerStopped!==true)n++;}count('searches',n);});
 for(const key of ['maintenance','admin'])inspect(key,()=>{
  const manager=runtime.registry[key];if(!manager&&(runtime.config.platform??process.platform)!=='win32'){count(key,0);return;}
  count(key,map(manager.active).size);
 });
 inspect('browsers',()=>{
  let browsers=0,human=0,effects=0,downloads=0;
  for(const s of map(runtime.registry.browserSessions.sessions).values()){
   if(!browserStates.has(s.state)||!['agent','human','paused','transitioning'].includes(s.controller))throw Error();
   if(s.state!=='closed')browsers++;
   if(s.state!=='closed'&&(s.controller==='human'||s.controller==='transitioning'||s.barrierController==='human'))human++;
   // Closing ends the resource lifetime, not the historical outcome of every
   // operation. Validate retained history even when closed, without turning its
   // replay-fenced uncertainty into permanently active work.
   const pendingEffects=states(s.operations,'state',new Set(['not_started','dispatched','observed','unknown']),new Set(['dispatched','unknown']));
   const pendingDownloads=states(s.downloads,'state',new Set(['inProgress','unknown','completed','canceled','size_limit']),new Set(['inProgress','unknown']));
   if(s.state!=='closed'){effects+=pendingEffects;downloads+=pendingDownloads;}
  }
  count('browsers',browsers);count('humanBrowsers',human);count('browserEffects',effects);count('browserDownloads',downloads);
 });
 inspect('humanSessions',()=>{let n=0;const now=runtime.remoteSessions.clock();for(const s of map(runtime.remoteSessions.sessions).values()){if(!Number.isFinite(s.expiresAt))throw Error();if(!s.revokedAt&&s.expiresAt>now)n++;}count('humanSessions',n);});
 inspect('humanPairings',()=>{let n=0;const now=runtime.remoteSessions.clock();for(const pairing of map(runtime.remoteSessions.pairings).values()){if(!Number.isFinite(pairing.expiresAt))throw Error();if(pairing.expiresAt>now)n++;}count('humanPairings',n);});
 inspect('routines',()=>{if(runtime.routines.fault||!Array.isArray(runtime.routines.state.runs))throw Error();const runs=runtime.routines.state.runs;if(runs.length>10000)throw Error();let n=runtime.routines.ticking?1:0;for(const r of runs){if(!['queued','running','submitted','completed','failed','uncertain'].includes(r.status))throw Error();if(['queued','running','submitted','uncertain'].includes(r.status))n++;}count('routines',n);});
 // Inspect durable metadata without calling status handlers (some reconcile or
 // create state). Unknown/oversized/symlinked journals always defer.
 let durableReceipts,durableReceiptsVerified=false;const frozenTaskCheckpoints=[],frozenDocumentCheckpoints=[];
 await disk('idempotencyJournal',async()=>{
  if(counts.inflight>0||[...runtime.idempotency.entries.values()].some(row=>row.status==='reserved'&&!frozen(row))){unsampled.add('idempotencyJournal');count('idempotencyJournal',0);return;}
  let rows;try{rows=await readIdempotencyHistory(runtime.config.idempotencyFile,Math.max(BYTE_LIMIT,(runtime.config.maxToolOutputBytes??0)+65536));}catch(e){if(e.code==='ENOENT'&&runtime.idempotency.entries.size===0){durableReceipts=new Map();count('idempotencyJournal',0);return;}throw e;}
  if(rows.size!==runtime.idempotency.entries.size)throw Error();for(const id of frozenRows.keys())if(!rows.has(id)||!frozen(rows.get(id)))throw Error();
  let n=0;for(const [id,row] of rows){const live=runtime.idempotency.entries.get(id);if(!live||receiptLifetimeMetadata(live)!==receiptLifetimeMetadata(row))throw Error();if((idempotencyBlocksUpdate(row)||terminalAppExecutionUnconfirmed(row))&&!frozen(row))n++;}durableReceipts=rows;durableReceiptsVerified=true;count('idempotencyJournal',n);
 });
 await disk('taskJournal',async()=>{
  const d=await directory(runtime.config.stateDir,['tasks']);if(!d)throw Error();let n=0;
  if(d)for await(const name of d.names){if(!/^[a-f0-9]{64}\.json$/.test(name))throw Error();const key=name.slice(0,-5);if(runtime.tasks.queue.has(key)||runtime.activeTasks.has(key)){unsampled.add('taskJournal');continue;}const file=path.join(d.dir,name),bytes=await read(file),r=await runtime.tasks._read(key,{bytes});if(!r||!taskStates.has(r.status))throw Error();const blocked=!durableReceipts?pendingTask.has(r.status):taskBlocksUpdate(r,durableReceipts);if(blocked){const checkpoint=durableReceiptsVerified?observeFrozenTaskCheckpoint({file,stateDir:runtime.config.stateDir,bytes,receipts:durableReceipts}):null;if(checkpoint)frozenTaskCheckpoints.push(checkpoint);else n++;}}
  count('taskJournal',n);
 });
 await disk('downloadJournal',async()=>{
  const d=await directory(runtime.config.stateDir,['downloads']);let n=0;
  if(d)for await(const name of d.names){if(!/^[a-f0-9-]{36}\.json$/.test(name))throw Error();const jobs=runtime.registry.downloadManager?.jobs,live=jobs?.get(name.slice(0,-5));if(live&&!['completed','failed','cancelled'].includes(live.status)){unsampled.add('downloadJournal');continue;}const r=await json(path.join(d.dir,name));if(r.id+'.json'!==name||!downloadStates.has(r.status))throw Error();if(['running','interrupted'].includes(r.status)&&!jobs?.has(r.id))n++;}count('downloadJournal',n);
 });
 await disk('browserJournal',async()=>{
  const d=await directory(runtime.config.stateDir,['managed-browser','receipts']);let n=0;
  if(d)for await(const name of d.names){
   if(!/^[a-f0-9-]{36}\.json$/.test(name))throw Error();const live=runtime.registry.browserSessions.sessions.get(name.slice(0,-5));if(live&&live.state!=='closed'){unsampled.add('browserJournal');continue;}const r=await json(path.join(d.dir,name),BYTE_LIMIT);
   if(r.sessionId+'.json'!==name||!browserStates.has(r.state)||!Array.isArray(r.operations)||!Array.isArray(r.downloads)||r.operations.length>2000||r.downloads.length>2000)throw Error();
   if(r.operations.some(o=>!['not_started','dispatched','observed','unknown'].includes(o?.state))||r.downloads.some(o=>!['inProgress','unknown','completed','canceled','size_limit'].includes(o?.state)))throw Error();
   // Durable nonclosed state still wins over a contradictory live.closed
   // entry; a failed close must not hide an unfinished persisted resource.
   if(r.state!=='closed')n++;
  }count('browserJournal',n);
 });
 await disk('documentJournal',async()=>{
  if(counts.documents>0){unsampled.add('documentJournal');count('documentJournal',0);return;}
  const d=await directory(runtime.config.stateDir,['documents']);let n=0;
  if(d)for await(const name of d.names){
   const job=path.join(d.dir,name),s=await fs.lstat(job);if(!s.isDirectory()||s.isSymbolicLink())throw Error();
   // documents.read creates this exact six-character mkdtemp scratch name and
   // writes only its private captured source/result there. Its handler removes
   // the directory in finally, but a killed worker can leave it behind. An
   // inactive read has no publishable effect or future automatic resume; keep
   // the bytes untouched while live reads are separately fenced above.
   if(/^read-[A-Za-z0-9]{6}$/.test(name))continue;
   if(!hashPattern.test(name))throw Error();
   let confirmed;try{confirmed=await json(path.join(job,'confirmed.json'));}catch(e){if(e.code==='ENOENT'){const checkpoint=(runtime.config.platform??process.platform)==='darwin'?observeFrozenUnpublishedDocument({job,stateDir:runtime.config.stateDir}):null;if(checkpoint)frozenDocumentCheckpoints.push(checkpoint);else n++;continue;}throw e;}
   const a=confirmed.artifact;
   if(!hashPattern.test(confirmed.commandSha256??'')||a?.version!==1||a.reconciled!==true||!hashPattern.test(a.sha256??'')||!hashPattern.test(a.inputSha256??'')||typeof a.path!=='string'||!Array.isArray(a.files)||a.files.length<1||a.files.length>32||a.files.some(f=>typeof f?.name!=='string'||!hashPattern.test(f.sha256??'')||!Number.isSafeInteger(f.size)||f.size<0))throw Error();
   // confirmed.json is the codec's durable completion proof. Bind it to the
   // exact command bytes; do not inspect source/output document contents or
   // restart a renderer merely to rediscover an already completed operation.
   if(digest(await read(path.join(job,'command.json'),8*BYTE_LIMIT))!==confirmed.commandSha256)throw Error();
  }count('documentJournal',n);
 });
 await disk('maintenanceJournal',async()=>{
  if(counts.maintenance>0||counts.admin>0){unsampled.add('maintenanceJournal');count('maintenanceJournal',0);return;}
  const d=await directory(runtime.config.stateDir,['maintenance']);let n=0;const protectedRequests=[];
  if(d)for await(const name of d.names){
   if(!hashPattern.test(name))throw Error();const job=await directory(d.dir,[name]);if(!job)throw Error();
   const requestBytes=await read(path.join(job.dir,'request.json'),131072),request=JSON.parse(requestBytes.toString('utf8'));
   if(![1,2].includes(request.version)||request.id!==name||!hashPattern.test(request.fingerprint??request.cloudFingerprint??''))throw Error();
   if(runtime.registry.maintenance?.active?.has(name)||runtime.registry.admin?.active?.has(name)){n++;continue;}
   // The existing enrolled executor owns authoritative completion receipts.
   // A local queue result cannot certify privileged lifetime or stop it.
   if(request.executorBasis==='existing_enrolled_executor'){protectedRequests.push({id:name,requestSha256:digest(requestBytes)});continue;}
   let result;try{result=await json(path.join(job.dir,'result.json'));}catch(e){if(e.code==='ENOENT'&&request.executorBasis!=='existing_enrolled_executor'){n++;continue;}throw e;}
   if(result.version!==request.version||result.id!==name||result.fingerprint!==(request.fingerprint??request.cloudFingerprint)||!['submitted','running','completed','failed','cancelled','unknown'].includes(result.state))throw Error();
   if(!['completed','failed','cancelled'].includes(result.state))n++;
  }
  if(protectedRequests.length){const observed=await observeMaintenance({stateDir:runtime.config.stateDir,platform:runtime.config.platform??process.platform,requests:protectedRequests});for(const request of protectedRequests){const row=observed.get(request.id);if(!row||row.requestSha256!==request.requestSha256)throw Error();if(row.executionEnded!==true)n++;}}
  count('maintenanceJournal',n);
 });
 controls.connectionPaused=false;
 const nativePauseDirectory=windowsNativePauseDirectory(runtime.config);
 for(const directory of [runtime.config.stateDir,...(nativePauseDirectory?[nativePauseDirectory]:[])]){
  try{await fs.lstat(path.join(directory,'CONNECTION_PAUSED'));controls.connectionPaused=true;reasons.add('CONNECTION_PAUSED');}
  catch(e){if(e.code!=='ENOENT')unavailable('controls');}
 }
 if(frozenTaskCheckpoints.length)try{recheckFrozenTaskCheckpoints(frozenTaskCheckpoints);}catch{unavailable('taskJournal');counts.taskJournal=null;}
 if(frozenDocumentCheckpoints.length)try{recheckFrozenUnpublishedDocuments(frozenDocumentCheckpoints);}catch{unavailable('documentJournal');counts.documentJournal=null;}
 // Refresh the safe control metadata again after asynchronous disk observation.
 try{const s=await killSwitchStatus(runtime.config);controls.stop=s.ownerEmergencyStopActive;controls.safetyHold=s.safetyHoldActive;if(s.active)reasons.add('STOP_OR_SAFETY_HOLD');const p=runtime.privacy.refresh();controls.privateHuman=p.privateHuman;if(p.privateHuman)reasons.add('PRIVATE_HUMAN');if(runtime.privacy.faulted)unavailable('controls');}catch{unavailable('controls');}
 if(!Number.isSafeInteger(before)||activity?.generation!==before||admissionBefore!==runtime.coordinator?.nextId||controlBefore!==runtime.updateControlEpoch||privacyBefore!==runtime.privacy?.generation)reasons.add('OBSERVATION_CHANGED');
 if(runtime.updateControlFaulted)unavailable('controls');
 for(const [key,value] of Object.entries(counts))if(value>0)reasons.add('RESOURCE_'+key.replace(/[A-Z]/g,c=>'_'+c).toUpperCase());
 if(unknown.size)reasons.add('STATE_UNAVAILABLE');
 if(unsampled.size)reasons.add('LIVE_JOURNAL_UNSAMPLED');
 // The cloud connection and future durable dispatch/admission fence live above
 // AgentRuntime. Until that real integration exists this cannot grant teardown.
 reasons.add('STABLE_TRANSPORT_NOT_INTEGRATED');
 return {version:1,shadowOnly:true,activationAllowed:false,decision:'defer',sampling:'NON_ATOMIC_READ_ONLY',resourceState:unknown.size?'unknown':unsampled.size||Object.values(counts).some(n=>n>0)?'busy':'observed_idle',counts,controls,unsampled:[...unsampled].sort(),unavailable:[...unknown].sort(),reasons:[...reasons].sort()};
}
