import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DeviceHub} from '../src/devices/hub.mjs';
import {createDeviceHubServer} from '../src/devices/hub-server.mjs';
import {hubRequest} from '../src/devices/transport.mjs';
import {registerDeviceTools} from '../src/devices/mcp.mjs';

test('real TLS enrollment, dispatch, completion, invalid trust and revocation',async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-tls-'));const hub=await new DeviceHub({stateDir}).init();
 const cert=await fs.readFile(new URL('./fixtures/device-tls/test.crt',import.meta.url),'utf8'),key=await fs.readFile(new URL('./fixtures/device-tls/test.key',import.meta.url));
 const server=createDeviceHubServer(hub,{cert,key,adminToken:'synthetic-admin-only'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{hub.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(stateDir,{recursive:true,force:true});});
 const config={url:'https://127.0.0.1:'+server.address().port,ca:cert,token:'synthetic-admin-only'};
 await assert.rejects(hubRequest({...config,ca:undefined},'/admin/devices'));
 await assert.rejects(hubRequest({...config,token:'wrong'},'/admin/devices'),{code:'HUB_ADMIN_REQUIRED'});
 const invite=await hubRequest(config,'/admin/invite',{body:{label:'Windows',platform:'win32'}});
 const paired=await hubRequest(config,'/enroll',{body:{...invite,platform:'win32',hostname:'fixture',capabilities:['system.info']}});
 const remote={...config,token:paired.token};
 const poll=hubRequest(remote,`/devices/${paired.deviceId}/poll?session=fixture-session`);
 // Wait for actual registered long-poll, not an arbitrary fixed delay.
 for(let i=0;i<100&&!hub.polls.has(paired.deviceId);i++)await new Promise(r=>setTimeout(r,5));
 const called=hubRequest(config,'/admin/call',{body:{deviceId:paired.deviceId,tool:'system.info',principal:'a'.repeat(64),args:{}}});
 const {job}=await poll;assert.equal(job.tool,'system.info');
 await hubRequest(remote,`/devices/${paired.deviceId}/result`,{body:{id:job.id,session:'fixture-session',result:{platform:'win32'}}});
 assert.deepEqual(await called,{platform:'win32'});
 assert.equal((await hubRequest(config,'/admin/devices')).devices[0].status,'online');
 await hubRequest(config,'/admin/revoke',{body:{deviceId:paired.deviceId}});
 await assert.rejects(hubRequest(remote,`/devices/${paired.deviceId}/poll?session=fixture-session`),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
});

test('device MCP tools keep explicit targets and original tool policy',async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-mcp-'));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 const tools=new Map(),calls=[];let privateNow=false;
 const runtime={config:{hostname:'mac',platform:'darwin',stateDir},assertAiMetadataAccess:async()=>{if(privateNow)throw Object.assign(Error('private'),{code:'PRIVATE_HUMAN_ACTIVE'});},listTools:()=>[{name:'system.info',availability:{supported:true}}]};
 const client={call:async(name,args)=>{calls.push(name);return name==='system.info'?{platform:'darwin'}:{ok:true};}};
 registerDeviceTools({registerTool:(name,meta,fn)=>tools.set(name,{meta,fn})},runtime,client,(name,value)=>[{type:'text',text:JSON.stringify(value)}]);
 const listed=JSON.parse((await tools.get('devices.list').fn({})).content[0].text);const id=listed.devices[0].id;
 const selected=await tools.get('devices.select').fn({deviceId:id});assert.equal(selected.isError,undefined);
 assert.equal(tools.get('devices.call').meta.annotations.idempotentHint,false);
 const result=await tools.get('devices.call').fn({deviceId:id,tool:'system.info'});assert.equal(result.isError,undefined);assert(calls.includes('system.info'));
 const before=calls.filter(x=>x==='system.info').length;
 assert.equal((await tools.get('devices.call').fn({deviceId:'unknown',tool:'system.info'})).isError,true);
 assert.equal(calls.filter(x=>x==='system.info').length,before);
 privateNow=true;assert.equal((await tools.get('devices.list').fn({})).isError,true);
});
