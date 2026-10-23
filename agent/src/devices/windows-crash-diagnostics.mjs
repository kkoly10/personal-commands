// Read only Application Error/WER records correlated with this agent's own
// supervisor exits. No caller chooses a log, XPath, path, process or command.
const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const integer=v=>Number.isSafeInteger(v)&&v>=0?v:undefined;
const hex=(v,max=8)=>typeof v==='string'&&new RegExp('^(?:0x)?[a-f0-9]{1,'+max+'}$','i').test(v)?v.replace(/^0x/i,'').toLowerCase():undefined;
const version=v=>typeof v==='string'&&/^\d+(?:\.\d+){0,4}$/.test(v)&&v.length<=64?v:undefined;
const basename=v=>typeof v==='string'&&/^[a-z0-9_. -]{1,100}\.(?:exe|dll)$/i.test(v)?v:undefined;
const guid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)?v.toLowerCase():undefined;
const present=v=>Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined));
export function supervisedCrashQueries(diagnostics){
 return (diagnostics?.supervisor?.events??[]).filter(e=>e.event==='worker_exited'&&Number.isSafeInteger(e.workerPid)&&e.workerPid>=2&&
  Number.isSafeInteger(e.exitCode)&&![0,1,77,78].includes(e.exitCode)&&stamp(e.at)).slice(-4).map(e=>({pid:e.workerPid,at:stamp(e.at),exitCode:e.exitCode}));
}
export function sanitizeCrashDiagnostics(value,queries){
 const states=new Set(['observed','access_denied','unavailable']);
 if(!value||!states.has(value.state))return {state:'unavailable',reason:'INVALID_NATIVE_RESULT'};
 if(value.state!=='observed')return {state:value.state,reason:value.state==='access_denied'?'WINDOWS_EVENT_LOG_ACCESS_DENIED':'WINDOWS_EVENT_LOG_UNAVAILABLE'};
 const events=[],seen=new Set();
 for(const r of (Array.isArray(value.events)?value.events:[]).slice(0,64)){
  if(![1000,1001].includes(r?.eventId)||!['Application Error','Windows Error Reporting'].includes(r.provider)||!stamp(r.at)||r.application?.toLowerCase()!=='node.exe')continue;
  const query=queries.find(q=>Math.abs(Date.parse(q.at)-Date.parse(r.at))<=120000&&(r.eventId===1001||r.processId===q.pid));
  if(!query)continue;
  const identity=JSON.stringify([r.eventId,integer(r.recordId),stamp(r.at),r.processId,guid(r.reportId)]);
  if(seen.has(identity))continue;seen.add(identity);
  events.push(present({eventId:r.eventId,recordId:integer(r.recordId),provider:r.provider,at:stamp(r.at),application:'node.exe',processId:r.eventId===1000?query.pid:undefined,
   applicationVersion:version(r.applicationVersion),module:basename(r.module),moduleVersion:version(r.moduleVersion),exceptionCode:hex(r.exceptionCode),faultOffset:hex(r.faultOffset,16),reportId:guid(r.reportId),
   matchedWorkerPid:query.pid,matchedWorkerExitAt:query.at,correlation:r.eventId===1000?'application_pid_and_time':'application_and_time_only_not_proven_same_process'}));
 }
 return present({state:'observed',log:'Application',queryCount:queries.length,events,limited:value.limited===true||(Array.isArray(value.events)&&value.events.length>64),scannedEvents:integer(value.scannedEvents),nodeCandidates:integer(value.nodeCandidates),pidMismatches:integer(value.pidMismatches),
  interpretation:'Application Error PID/time matches identify a supervised process. WER application/time-only candidates are not proof of that process or a root cause. Exception codes alone do not identify a fail-fast subcode or stack.'});
}
const caches=new WeakMap();
const nativeRead=async input=>{const {windowsHelper}=await import('../platform/windows.mjs');return JSON.parse(await windowsHelper('system',JSON.stringify({action:'connection_crashes',failures:input})));};
export async function windowsCrashDiagnostics(diagnostics,{read,now=Date.now()}={}){
 const queries=supervisedCrashQueries(diagnostics);
 if(!queries.length)return {state:'no_supervised_crash_in_retained_history'};
 const reader=read??nativeRead,key=JSON.stringify(queries);
 if(!caches.has(reader))caches.set(reader,{cache:new Map(),pending:new Map()});
 const {cache,pending}=caches.get(reader),prior=cache.get(key);
 if(prior&&now-prior.at>=0&&now-prior.at<60000)return prior.value;
 if(pending.has(key))return pending.get(key);
 const task=(async()=>{
  let result;
  try{result=sanitizeCrashDiagnostics(await reader(queries),queries);}
  catch{result={state:'unavailable',reason:'WINDOWS_EVENT_LOG_HELPER_FAILED'};}
  cache.clear();cache.set(key,{at:now,value:result});return result;
 })();
 pending.set(key,task);
 try{return await task;}finally{if(pending.get(key)===task)pending.delete(key);}
}
