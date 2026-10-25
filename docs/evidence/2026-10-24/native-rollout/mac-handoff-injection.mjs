
let initialServiceStopped=false;
async function stopService() {
  if(initialServiceStopped)return standardStopService();
  const selected=process.argv[3],records=path.join(releaseBase(),'rollouts');
  const plan=JSON.parse(await fs.readFile(path.join(records,path.basename(selected)+'.plan.json'),'utf8'));
  const {config,url,token}=await readPrivateConfig(plan.originalInstallRoot);
  let current,stable=0;
  for(let i=0;i<50&&stable<3;i++){
    const response=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(1500)});
    current=await response.json();
    if(!response.ok||current.ok!==true||current.release?.sourceCommit!==path.basename(plan.originalInstallRoot)||current.killSwitchActive===true)fail('HANDOFF_CURRENT_AGENT_UNVERIFIED');
    stable=current.connectionDiagnostics?.status?.activeCommands===0?stable+1:0;
    if(stable<3)await new Promise(r=>setTimeout(r,100));
  }
  if(stable!==3)fail('HANDOFF_AGENT_COMMANDS_BUSY');
  const alive=pid=>{try{process.kill(pid,0);return true;}catch(e){if(e.code==='ESRCH')return false;throw e;}};
  const command=pid=>execFileSync('/bin/ps',['-p',String(pid),'-o','command='],{encoding:'utf8',timeout:2000});
  const workerPid=current.processId,workerPath=path.join(plan.originalInstallRoot,'apps/mcp-http/src/index.mjs');
  if(!Number.isSafeInteger(workerPid)||!command(workerPid).includes(workerPath))fail('HANDOFF_PROCESS_IDENTITY_CHANGED');
  const browserRoot=path.join(config.stateDir,'managed-browser'),before=[];
  for(const filename of await fs.readdir(path.join(browserRoot,'receipts'))){
    if(!/^[a-f0-9-]{36}\.json$/.test(filename))continue;
    const row=JSON.parse(await fs.readFile(path.join(browserRoot,'receipts',filename),'utf8'));
    if(row.state==='closed')continue;
    const directory=path.join(browserRoot,sha256(row.owner+'\0'+row.profileId));
    const processRecord=JSON.parse(await fs.readFile(path.join(directory,'process.json'),'utf8'));
    if(!Number.isSafeInteger(processRecord.pid)||!alive(processRecord.pid)||!command(processRecord.pid).includes('--user-data-dir='+path.join(directory,'profile')))fail('HANDOFF_BROWSER_IDENTITY_CHANGED');
    before.push({sessionId:row.sessionId,profileId:row.profileId,state:row.state,controller:row.controller,pageId:row.pageId,pid:processRecord.pid,directory});
  }
  initialServiceStopped=true;
  let suspended=false;
  try{
    process.kill(workerPid,'SIGSTOP');suspended=true;
    await standardStopService();
  }finally{
    if(suspended&&alive(workerPid))process.kill(workerPid,'SIGKILL');
  }
  for(let i=0;i<30&&alive(workerPid);i++)await new Promise(r=>setTimeout(r,100));
  if(alive(workerPid))fail('HANDOFF_WORKER_STOP_UNCONFIRMED');
  const target='gui/'+process.getuid()+'/com.komlan.computer-agent';
  let serviceGone=false;
  for(let i=0;i<100;i++){
    try{execFileSync('/bin/launchctl',['print',target],{stdio:'pipe',timeout:2000});}
    catch(e){if(![3,113].includes(e.status))throw e;serviceGone=true;break;}
    await new Promise(r=>setTimeout(r,100));
  }
  if(!serviceGone)fail('HANDOFF_SERVICE_UNLOAD_UNCONFIRMED');
  for(const row of before){if(!alive(row.pid)||!command(row.pid).includes('--user-data-dir='+path.join(row.directory,'profile')))fail('HANDOFF_BROWSER_PROCESS_CHANGED');delete row.directory;}
  await atomicPrivateWrite(path.join(records,path.basename(selected)+'.browser-handoff.json'),JSON.stringify({schemaVersion:1,at:new Date().toISOString(),sourceCommit:path.basename(selected),previousSource:current.release.sourceCommit,previousWorkerPid:workerPid,sequence:'suspend-unload-kill',agentCommandsQuiescent:true,browsers:before,browserProcessesPreserved:true,websiteActionsReplayed:false,permissionsChanged:false},null,2)+'\n');
}
