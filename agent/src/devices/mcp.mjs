import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import * as z from 'zod/v4';
import {hubRequest} from './transport.mjs';
import {deviceError} from './hub.mjs';
import {publicOutput,publicTransportOutput} from '../output-boundary.mjs';
import {startRuntimeCloudWorker} from './runtime-worker.mjs';

export function registerDeviceTools(server,runtime,client,resultContent){
  void startRuntimeCloudWorker(runtime);
  const localId='local-'+createHash('sha256').update(runtime.config.hostname??'local').digest('hex').slice(0,16);
  const guard=async()=>{await client.call('system.health',{});await runtime.assertAiMetadataAccess();};
  const config=async()=>{
    try{return JSON.parse(await fs.readFile(path.join(runtime.config.stateDir,'devices','gateway.json'),'utf8'));}
    catch(e){if(e.code==='ENOENT')return null;throw deviceError('DEVICE_HUB_CONFIG_UNAVAILABLE');}
  };
  const list=async()=>{
    await guard();const c=await config();let remotes=[],hubStatus=c?'online':'not_configured';
    if(c){try{remotes=(await hubRequest(c,'/admin/devices',{timeoutMs:4000})).devices;}catch{hubStatus='unreachable';}}
    await guard();return {hubStatus,connection:'Mac hub; remote devices must be able to reach it',devices:[{id:localId,label:runtime.config.platform==='darwin'?'MacBook Air':runtime.config.hostname,platform:runtime.config.platform,hostname:runtime.config.hostname,status:'online',local:true,capabilities:runtime.listTools().filter(x=>x.availability.supported).map(x=>x.name)},...remotes]};
  };
  const select=async deviceId=>{const found=(await list()).devices.find(d=>d.id===deviceId);if(!found)throw deviceError('DEVICE_UNKNOWN');if(found.status!=='online')throw deviceError('DEVICE_OFFLINE');return {...found,instruction:'Use this exact deviceId for every devices.call. Selection never changes another chat or existing Mac tools.'};};
  const wrap=(name,fn)=>async args=>{
    try{return {content:resultContent(name,publicOutput(await fn(args)))};}
    catch(e){return {isError:true,content:resultContent(name,{error:{code:e.code??'DEVICE_ERROR',message:e.code==='DEVICE_OFFLINE'?'Selected computer is offline. No other computer was used.':'Device request failed; inspect device status before retrying.'}})};}
  };
  const id=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
  const reads={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
  server.registerTool('devices.list',{description:'List Personal Commands computers and live presence. Existing non-device tools always address this connection’s local Mac.',inputSchema:z.strictObject({}),annotations:reads},wrap('devices.list',list));
  server.registerTool('devices.select',{description:'Resolve a computer and return its explicit deviceId and capabilities for devices.call. Does not change other chats or the original Mac tools.',inputSchema:z.strictObject({deviceId:id}),annotations:reads},wrap('devices.select',a=>select(a.deviceId)));
  server.registerTool('devices.capabilities',{description:'Inspect the selected computer’s supported tool schemas before calling it.',inputSchema:z.strictObject({deviceId:id}),annotations:reads},wrap('devices.capabilities',async a=>{
    const d=await select(a.deviceId);return {device:d,tools:runtime.listTools().filter(t=>d.capabilities.includes(t.name))};
  }));
  server.registerTool('devices.call',{description:'Run one Personal Commands tool on an explicit computer. Always supply the deviceId from devices.list/select. Never falls back or automatically retries. Unknown outcomes require reconciliation. Windows supports shared file/process tools and screen capture; Mac-only capabilities remain unavailable.',inputSchema:z.strictObject({deviceId:id,tool:z.string().min(1).max(100),args:z.record(z.string(),z.unknown()).optional()}),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}},async a=>{
    try{
      await guard();const d=await select(a.deviceId);
      if(!d.capabilities.includes(a.tool))throw deviceError('DEVICE_CAPABILITY_UNAVAILABLE');
      let value;
      if(a.deviceId===localId)value=await client.call(a.tool,a.args??{});
      else {
        const c=await config();if(!c)throw deviceError('DEVICE_HUB_NOT_CONFIGURED');
        const principal=createHash('sha256').update((client.identity?.clientId??'legacy-mcp')+':'+(client.identity?.generation??1)).digest('hex');
        value=await hubRequest(c,'/admin/call',{body:{...a,args:a.args??{},principal}});
      }
      await guard();const content=resultContent(a.tool,publicTransportOutput(a.tool,value));
      content.unshift({type:'text',text:JSON.stringify({deviceId:d.id,deviceLabel:d.label,platform:d.platform})});
      return {content,...(value?.error?{isError:true}:{})};
    }catch(e){return wrap('devices.call',()=>{throw e;})({});}
  });
}
