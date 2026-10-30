// The HTTP listener can finish before the runtime's browser journal, input
// release and transport detach. Neither that callback nor a deadline proves
// runtime completion. Keep one referenced deadline and one exit decision.
export function httpShutdownTimeoutMs(config,hostPlatform=process.platform){
 // GUI preservation only detaches; finish/fail before the existing service
 // stop and launchd deadlines. Browser-closing workers retain the longer bound.
 return hostPlatform==='darwin'&&(config.platform??hostPlatform)==='darwin'&&config.managedBrowserHeadless!==true?8000:30000;
}
export function createHttpShutdown({runtime,server,exit=code=>process.exit(code),report=message=>console.error(message),timeoutMs=30000}){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1)throw new TypeError('Invalid HTTP shutdown timeout.');
 let closing;
 return ()=>closing??=Promise.resolve().then(()=>new Promise((resolve,reject)=>{
  const stages={http:'pending',runtime:'pending'};let finished=false;
  const finish=(exitCode,reasonCode)=>{
   if(finished)return;finished=true;clearTimeout(timer);
   const outcome={exitCode,reasonCode,stages:{...stages}};
   if(exitCode!==0)try{report('[komlan-agent] '+JSON.stringify(outcome));}catch{}
   try{exit(exitCode);}catch(error){reject(error);return;}resolve(outcome);
  };
  const installedHost=runtime.installedHost;
  const timer=setTimeout(()=>{
   // An installed host can still own an active command or browser. A deadline
   // is telemetry, never authority to kill it or report a completed retirement.
   if(installedHost){try{report('[komlan-agent] '+JSON.stringify({reasonCode:'HTTP_SHUTDOWN_WAITING_FOR_IDLE',stages:{...stages}}));}catch{}return;}
   finish(1,'HTTP_SHUTDOWN_TIMEOUT');
  },timeoutMs);
  const observe=(name,fn)=>Promise.resolve().then(fn).then(()=>{stages[name]='fulfilled';},()=>{stages[name]='rejected';});
  const closeHttp=()=>new Promise((done,fail)=>{try{server.close(error=>error?fail(error):done());}catch(error){fail(error);}});
  const closeRuntime=async()=>{const result=await (installedHost?installedHost.retireOrphanedSupervisor():runtime.close());if(result?.closed===false||installedHost&&result?.closed!==true)throw Error('Runtime retirement is unconfirmed.');};
  Promise.all([observe('http',closeHttp),observe('runtime',closeRuntime)]).then(()=>finish(Object.values(stages).includes('rejected')?1:0,Object.values(stages).includes('rejected')?'HTTP_SHUTDOWN_FAILED':'HTTP_SHUTDOWN_COMPLETE'));
 }));
}
