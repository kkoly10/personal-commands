import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {registerBrowserTools} from './tools.mjs';
import {BrowserSessions} from './sessions.mjs';
import {DeviceWorker} from '../devices/worker.mjs';
import {hubRequest} from '../devices/transport.mjs';
// This existing authenticated transport adapter is OS-independent; its original
// export name is retained for installed Windows compatibility.
import {windowsCloudRuntime as authenticatedDeviceRuntime} from '../devices/windows-cloud-runtime.mjs';
import {browserError} from './chromium.mjs';

const startupAttempt=Symbol('disposable browser startup attempt');
async function probeBrowserWorkerOnce({executable}={}){
  const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-worker-probe-'));
  const manager=new BrowserSessions({stateDir,executable,headless:true});
  const app=http.createServer((_req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end('<title>Personal Commands worker readiness</title><label>Probe <input></label>');});
  let primaryError;
  try{
    await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(0,'127.0.0.1',resolve);});
    const owner={ownerClientId:'worker-probe',actorKind:'ai'};
    let s;
    try{s=await manager.open({profileId:'startup',operationId:'startup-'+randomUUID(),url:'http://127.0.0.1:'+app.address().port},owner);}
    catch(error){if(error&&typeof error==='object'&&Object.isExtensible(error))error[startupAttempt]=true;throw error;}
    const binding={sessionId:s.sessionId},observation=await manager.observe(binding,owner);
    const input=observation.nodes.find(n=>n.role==='textbox');if(!input)throw browserError('BROWSER_WORKER_PROBE_FAILED');
    const marker='Worker café 日本語';
    await manager.act({...binding,operationId:'probe-'+randomUUID(),observationId:observation.observationId,action:{kind:'type',ref:input.ref,text:marker}},owner);
    const actual=await manager.observe(binding,owner),frame=await manager.capture(binding,owner);
    if(actual.nodes.find(n=>n.role==='textbox')?.value!==marker||frame.bytes.length<1000)throw browserError('BROWSER_WORKER_PROBE_FAILED');
    const version=await manager.sessions.get(s.sessionId).connection.send('Browser.getVersion');
    return {at:new Date().toISOString(),platform:process.platform,node:process.version,chromium:version.product,semanticInput:true,viewportCapture:true,frameRecorded:false,cloudMediaQualified:false};
  }catch(error){primaryError=error;throw error;}
  finally{
    const failures=[];
    for(const cleanup of [()=>manager.shutdown(),async()=>{app.closeAllConnections();if(app.listening)await new Promise((resolve,reject)=>app.close(error=>error?reject(error):resolve()));},()=>fs.rm(stateDir,{recursive:true,force:true})])try{await cleanup();}catch(error){failures.push(error);}
    if(failures.length){
      if(primaryError){primaryError.cleanupErrors=failures.map(error=>error.code??'BROWSER_WORKER_CLEANUP_FAILED');}
      else throw new AggregateError(failures,'Browser worker readiness cleanup incomplete');
    }
  }
}

const transientStartupErrors=new Set(['BROWSER_START_TIMEOUT','BROWSER_START_FAILED','BROWSER_CONNECTION_UNAVAILABLE']);
export async function probeBrowserWorker(options={}){
  for(let attempt=0;attempt<2;attempt++){
    try{return await probeBrowserWorkerOnce(options);}
    catch(error){
      // Each attempt owns a new disposable profile. An identity contradiction,
      // missing browser, or incomplete cleanup must remain a hard failure.
      if(attempt===1||error.cleanupErrors?.length||!error[startupAttempt]||!transientStartupErrors.has(error.code))throw error;
      await delay(250);
    }
  }
}

export async function createBrowserCloudWorker({config,connection,stateDir,request=hubRequest,probe=probeBrowserWorker,hostname=os.hostname()}){
  if(config.mode!=='full'||config.enableBrowserControl!==true||config.managedBrowserHeadless!==true)throw browserError('BROWSER_WORKER_CONFIGURATION_INVALID');
  await fs.mkdir(stateDir,{recursive:true,mode:0o700});
  let readiness;
  const registryFactory=cfg=>{
    const registry=new Map();registry.browserSessions=registerBrowserTools(registry,{...cfg,managedBrowserMaxSessions:1});
    registry.set('system.health',{name:'system.health',description:'Browser-only worker liveness and actual startup canary. Cloud media and distributed recovery are separate.',meta:{sideEffect:false,capability:'system',annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},inputSchema:{type:'object',properties:{},additionalProperties:false},handler:async()=>({ok:true,role:'browser-only-worker',readiness,cloudMediaQualified:false,cloudRecoveryQualified:false})});
    return registry;
  };
  const transport=authenticatedDeviceRuntime(config,{deviceToken:connection.token,registryFactory});
  let worker;
  try{
    await transport.agent.init();readiness=await probe({executable:config.managedBrowserExecutable});
    const tools=transport.agent.listTools(),allowed=new Set(tools.map(t=>t.name));
    const runtime={call:(tool,args,invocation)=>{if(!allowed.has(tool))throw browserError('BROWSER_WORKER_TOOL_UNAVAILABLE');return transport.call(tool,args,invocation);}};
    worker=new DeviceWorker({config:connection,runtime,stateDir,request,maxConcurrent:2,isStopped:()=>transport.agent.closed,heartbeat:session=>request(connection,'/devices/'+connection.deviceId+'/heartbeat',{body:{session}})});
    const announce=async()=>{await request(connection,'/devices/'+connection.deviceId+'/announce',{body:{hostname,platform:process.platform,capabilities:[...allowed],tools,session:worker.session}});worker.announced=true;};
    return {worker,agent:transport.agent,readiness,tools,announce,close:async()=>{worker.stop();await transport.close();}};
  }catch(error){worker?.stop();await transport.close();throw error;}
}
