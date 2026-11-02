import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';import {setTimeout as delay} from 'node:timers/promises';
import {DeviceWorker} from './worker.mjs';import {hubRequest} from './transport.mjs';
import extraCatalog from '../../protocol/device-extra-tools.json' with {type:'json'};
const running=new WeakMap();
export function cloudClientId(owner,principal){
 const expected=createHash('sha256').update(owner.token).digest('hex');
 // An explicit local migration keeps the existing owner's process/task/routine
 // namespace. It grants no human actor or policy bypass to the cloud caller.
 return owner.legacyClientId==='legacy-mcp'&&principal===expected?'legacy-mcp':'hub-'+principal;
}
export const extraTools=['agent.capabilities','task.run','task.resume','task.status','task.cancel','workflow.run',...['save','list','history','run','set_enabled','remove','emit'].map(x=>'routine.'+x)];
export function dispatchRuntime(runtime,tool,args,invocation){
 if(tool==='agent.capabilities')return runtime.call('system.health',{},invocation).then(async()=>{await runtime.assertAiMetadataAccess();return {tools:runtime.describeTools?await runtime.describeTools():runtime.listTools()};});
 if(tool==='task.run')return runtime.runTask(args,invocation);
 if(tool==='task.resume')return runtime.resumeTask(args,invocation);
 if(tool==='task.status')return runtime.taskStatus(args.operationId,invocation);
 if(tool==='task.cancel')return runtime.cancelTask(args.operationId,invocation);
 if(tool==='workflow.run')return runtime.workflow(args,invocation);
 if(tool.startsWith('routine.'))return runtime.routine(tool.slice(8),args,invocation);
 return runtime.call(tool,args,invocation);
}
export function startRuntimeCloudWorker(runtime){
 if(runtime?.installedHost)return Promise.resolve();
 if(typeof runtime?.config?.stateDir!=='string')return Promise.resolve();
 if(running.has(runtime))return running.get(runtime);
 const promise=(async()=>{let failures=0;while(!runtime.closed){try{
  const dir=path.join(runtime.config.stateDir,'devices/cloud');const owner=await fs.readFile(path.join(dir,'owner.json'),'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(!owner)return;
  await fs.mkdir(dir,{recursive:true,mode:0o700});const tools=[...runtime.listTools().filter(t=>t.availability.supported),...extraCatalog],capabilities=tools.map(t=>t.name);
  const file=path.join(dir,'device.json');let connection=await fs.readFile(file,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(!connection){const invitation=await hubRequest(owner,'/admin/invite',{body:{label:'Komlan’s Mac',platform:process.platform}});const enrolled=await hubRequest({url:owner.url,token:'pairing'},'/enroll',{body:{...invitation,hostname:os.hostname(),platform:process.platform,capabilities,tools}});connection={url:owner.url,...enrolled};await fs.writeFile(file,JSON.stringify(connection),{mode:0o600,flag:'wx'});}
  const worker=new DeviceWorker({config:connection,stateDir:dir,runtime:{call:(...a)=>dispatchRuntime(runtime,...a)},clientIdForPrincipal:p=>cloudClientId(owner,p),isStopped:()=>runtime.closed,heartbeat:session=>hubRequest(connection,`/devices/${connection.deviceId}/heartbeat`,{body:{session}})});
  await hubRequest(connection,`/devices/${connection.deviceId}/announce`,{body:{hostname:os.hostname(),capabilities,tools,session:worker.session}});worker.announced=true;await worker.run();return;
 }catch(e){await fs.writeFile(path.join(runtime.config.stateDir,'devices/cloud/startup-error.json'),JSON.stringify({at:new Date().toISOString(),code:e.code??'CLOUD_STARTUP_FAILED'})).catch(()=>{});await delay(Math.min(30000,1000*2**Math.min(++failures,5)));}}})();
 running.set(runtime,promise);return promise;
}
