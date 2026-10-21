import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {DeviceWorker} from '../src/devices/worker.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
const principal='a'.repeat(64);
test('a real managed process does not prevent independent cloud health from completing',async t=>{
 const config=await tempConfig({mode:'full'}),runtime=await new AgentRuntime(config).init();
 t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const marker=path.join(config.__root,'actual-owned-effect.txt'),posted=[],jobs=[
  {id:'long',tool:'process.exec',args:{executable:process.execPath,cwd:config.__root,args:['-e','setTimeout(()=>require("fs").writeFileSync(process.argv[1],"completed exactly once"),350)',marker],timeoutMs:5000},principal,deadline:Date.now()+10000},
  {id:'health',tool:'system.health',args:{},principal,deadline:Date.now()+10000}
 ];
 let healthBeforeEffect=false,worker;
 worker=new DeviceWorker({config:{deviceId:'owned-fixture'},stateDir:config.stateDir,runtime,request:async(_c,route,opts)=>{
  if(route.includes('/poll')){if(jobs.length)return {job:jobs.shift()};await delay(10);if(posted.length===2)worker.stop();return {job:null};}
  posted.push(opts.body);if(opts.body.id==='health')healthBeforeEffect=await fs.stat(marker).then(()=>false,e=>e.code==='ENOENT');return {accepted:true};
 }});
 await worker.run();assert.equal(healthBeforeEffect,true,'Independent health was starved behind a long command.');
 assert.equal(await fs.readFile(marker,'utf8'),'completed exactly once');assert.equal(posted.length,2);assert.equal(posted.find(x=>x.id==='health').result.ok,true);
});
test('dispatch concurrency is bounded and every completion is uploaded once',async t=>{
 const config=await tempConfig(),started=[],posted=[],active=new Set();let peak=0,worker;
 t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
 const jobs=Array.from({length:6},(_,i)=>({id:String(i),tool:'filesystem.write',args:{i},principal,deadline:Date.now()+10000}));
 worker=new DeviceWorker({config:{deviceId:'owned-fixture'},stateDir:config.stateDir,maxConcurrent:2,runtime:{call:async(_t,args)=>{active.add(args.i);started.push(args.i);peak=Math.max(peak,active.size);await delay(20);active.delete(args.i);return {i:args.i};}},request:async(_c,route,opts)=>{
  if(route.includes('/poll')){if(jobs.length)return {job:jobs.shift()};await delay(5);if(posted.length===6)worker.stop();return {job:null};}
  posted.push(opts.body);return {accepted:true};
 }});
 await worker.run();assert.equal(peak,2);assert.equal(started.length,6);assert.equal(new Set(posted.map(x=>x.id)).size,6);
});
test('a stop arriving during a poll prevents new runtime execution',async t=>{
 const config=await tempConfig();t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));let calls=0,posted,worker;
 worker=new DeviceWorker({config:{deviceId:'owned-fixture'},stateDir:config.stateDir,runtime:{call:async()=>{calls++;return {}; }},request:async(_c,route,opts)=>{if(route.includes('/poll')){worker.stop();return {job:{id:'owned',tool:'filesystem.write',args:{},principal,deadline:Date.now()+10000}};}posted=opts.body;return {accepted:true};}});
 await worker.once();assert.equal(calls,0);assert.equal(posted.result.error.outcome,'not_started');
});
test('a lost result ACK is retained as uncertain, never repeats an effect, and does not starve another command',async t=>{
 const config=await tempConfig();t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));const file=path.join(config.__root,'owned-write.txt');let effects=0,posts=0,worker;
 const jobs=[{id:'effect',tool:'filesystem.write',args:{},principal,deadline:Date.now()+10000},{id:'health',tool:'system.health',args:{},principal,deadline:Date.now()+10000}];
 worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:config.stateDir,runtime:{call:async(tool)=>{if(tool==='filesystem.write'){effects++;await fs.writeFile(file,'one real effect',{flag:'wx'});}return {ok:true};}},request:async(_c,route,opts)=>{
  if(route.includes('/poll')){if(jobs.length)return {job:jobs.shift()};await delay(5);if(posts===2)worker.stop();return {job:null};}
  posts++;if(opts.body.id==='effect')throw Object.assign(Error('ACK lost'),{code:'DEVICE_NETWORK_TIMEOUT'});return {accepted:true};
 }});
 await worker.run();assert.equal(effects,1);assert.equal(posts,2);assert.equal(await fs.readFile(file,'utf8'),'one real effect');
 const status=JSON.parse(await fs.readFile(path.join(config.stateDir,'connection-status.json')));assert.equal(status.lastDeliveryFailure.requestId,'effect');assert.equal(status.lastDeliveryFailure.outcome,'delivery_unconfirmed');
});
