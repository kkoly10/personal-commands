// Own only the authenticated loopback listener, never the Mesh Windows service.
// Provider/network failures are not permission changes or completed operations.
const terminal=new Set(['DEVICE_AUTHENTICATION_REQUIRED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED']);
const safeCode=e=>typeof e?.code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(e.code)?e.code:'MESH_RECOVERY_UNAVAILABLE';
export function createMeshRecoveryLifecycle({readCached,provision,createListener,report=async()=>{},isStopped=()=>false,onTerminal=()=>{},schedule=setTimeout,cancel=clearTimeout,retryMs=30000,refreshMs=300000}){
 if(![readCached,provision,createListener,report,isStopped,onTerminal,schedule,cancel].every(x=>typeof x==='function')||!Number.isInteger(retryMs)||retryMs<1000||!Number.isInteger(refreshMs)||refreshMs<retryMs)throw Error('MESH_RECOVERY_LIFECYCLE_INVALID');
 let listener=null,timer=null,closed=false,announced=false,initial=null,pending=null,closing=null;
 const publish=async(code,reasonCode)=>{try{await report({at:new Date().toISOString(),code,listening:!!listener,providerConnectivity:'not_verified',...(reasonCode?{reasonCode}:{})});}catch{}};
 const clearTimer=()=>{if(timer!==null){cancel(timer);timer=null;}};
 const deactivate=async()=>{const old=listener;listener=null;if(old)await old.close();};
 const activate=async credential=>{
  if(!credential||closed||isStopped())return;
  if(listener){listener.rotateCredential(credential);return;}
  const candidate=createListener(credential);
  try{await candidate.start();}catch(error){await candidate.close().catch(()=>{});throw error;}
  if(closed||isStopped()){await candidate.close();return;}
  listener=candidate;
 };
 const start=()=>initial??=(async()=>{
  if(closed||isStopped())return;
  try{await activate(await readCached());await publish(listener?'LISTENING_CACHED':'NOT_PROVISIONED');}
  catch(error){await publish('CACHED_RECOVERY_UNAVAILABLE',safeCode(error));}
 })();
 const plan=ms=>{clearTimer();if(closed)return;timer=schedule(async()=>{timer=null;try{await refresh();}catch{await publish('MESH_RECOVERY_UNAVAILABLE');}},ms);timer?.unref?.();};
 function refresh(){
  if(closed)return Promise.resolve();
  if(isStopped())return close();
  if(!announced)return Promise.resolve();
  if(pending)return pending;
  clearTimer();
  pending=(async()=>{
   await start();if(closed||isStopped())return;
   let next=refreshMs;
   try{await activate(await provision());if(!closed)await publish(listener?'LISTENING':'NOT_PROVISIONED');}
   catch(error){
    const code=safeCode(error);
    if(terminal.has(code)){
     closed=true;clearTimer();onTerminal(code);
     try{await deactivate();await publish('REVOKED_OR_SUPERSEDED',code);}
     catch{await publish('REVOKED_CLOSE_UNVERIFIED',code);}
     return;
    }
    next=retryMs;await publish(listener?'LISTENING_CACHED_REFRESH_FAILED':'PROVISION_RETRY_PENDING',code);
   }finally{if(!closed&&!isStopped())plan(next);}
  })().finally(()=>{pending=null;});
  return pending;
 }
 async function close(){
  if(closing)return closing;
  closed=true;clearTimer();
  closing=(async()=>{await initial;await pending;await deactivate();await publish('STOPPED');})();
  return closing;
 }
 return {start,announced:async()=>{announced=true;await start();return refresh();},refresh,close};
}
