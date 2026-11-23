import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fork,spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {runSupervisorBootstrap} from '../src/companion/supervisor-bootstrap.mjs';
import {watchWindowsDeviceDrain} from '../src/companion/windows-device-drain.mjs';
import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';

const selection={deviceId:'08808a32-c2cc-40f3-b94b-f1efad99ea75',sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),nodePath:process.execPath};
const markerName='.worker-drain-'+'a'.repeat(32);
const windows=process.platform==='win32';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'pc-windows-drain-owned-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
 return root;
}
function setRequest(t,request){
 const previous=process.env.PC_DEVICE_DRAIN_REQUEST;
 process.env.PC_DEVICE_DRAIN_REQUEST=request;
 t.after(()=>{if(previous===undefined)delete process.env.PC_DEVICE_DRAIN_REQUEST;else process.env.PC_DEVICE_DRAIN_REQUEST=previous;});
}
async function untilFile(file){
 for(let tries=0;tries<180;tries++){
  if(await fs.access(file).then(()=>true,()=>false))return;
  await delay(20);
 }
 throw Error('Timed out waiting for the fixture worker');
}
async function selectedEntry(root,cloudModule){
 const companion=path.join(root,'src','companion'),scripts=path.join(root,'scripts');
 await fs.mkdir(companion,{recursive:true});await fs.mkdir(scripts,{recursive:true});
 const entryPath=path.join(companion,'supervisor-entry.mjs');
 await fs.copyFile(new URL('../src/companion/supervisor-entry.mjs',import.meta.url),entryPath);
 await fs.writeFile(path.join(companion,'supervisor-handoff.mjs'),`export * from ${JSON.stringify(new URL('../src/companion/supervisor-handoff.mjs',import.meta.url).href)};`);
 await fs.writeFile(path.join(scripts,'cloud-device.mjs'),cloudModule);
 return entryPath;
}

test('Windows drain only accepts a regular zero-byte marker in the exact state directory',async t=>{
 const root=await fixture(t),state=path.join(root,'state'),outside=path.join(root,markerName);
 await fs.mkdir(state);await fs.writeFile(outside,'');setRequest(t,outside);
 let hits=0;const rejected=watchWindowsDeviceDrain(state,()=>{hits++;});
 try{assert.equal(await rejected.check(),false);}finally{rejected.close();}
 const marker=path.join(state,markerName);process.env.PC_DEVICE_DRAIN_REQUEST=marker;
 const request=watchWindowsDeviceDrain(state,()=>{hits++;});
 try{
  await fs.mkdir(marker);assert.equal(await request.check(),false);await fs.rmdir(marker);
  await fs.writeFile(marker,'not an empty marker');assert.equal(await request.check(),false);
  await fs.writeFile(marker,'');assert.equal(await request.check(),true);
  assert.equal(await request.check(),true);assert.equal(hits,1);
 }finally{request.close();}
});

test('real selected Windows cloud entry returns recovery-required 79 without logging fault text', {skip:!windows,timeout:10000},async t=>{
 const stateDir=await fixture(t);
 const entryPath=await selectedEntry(stateDir,`throw Object.assign(Error('private fixture fault text'),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});`);
 let child,stderr='';
 t.after(()=>{if(child?.exitCode===null&&child?.signalCode===null)child.kill();});
 const result=await runSupervisorBootstrap({config:{platform:'win32'},bootstrap:{stateDir},kind:'cloud',select:async()=>({...selection,entryPath}),spawnChild:(file,args,options)=>{
  child=fork(file,args,{...options,stdio:['ignore','ignore','pipe','ipc']});child.stderr.on('data',chunk=>stderr+=chunk);return child;
 }});
 assert.deepEqual(result,{handled:true,exitCode:79,reason:'UPDATE_CHANNEL_RECOVERY_REQUIRED',handoffs:0});assert.equal(stderr,'');
});

test('a terminal fault after A→B reports B channel bytes tied to the same native launch', {skip:!windows,timeout:10000},async t=>{
 const stateDir=await fixture(t),channelFile=path.join(stateDir,'release-channel.json');setRequest(t,path.join(stateDir,markerName));
 const a={...selection,root:path.join(stateDir,'a')},b={...selection,root:path.join(stateDir,'b'),sourceCommit:'e'.repeat(40),digest:'e'.repeat(64)};
 const channel=({root,digest})=>{
  const state={deviceId:selection.deviceId,selected:{digest,input:{root}}};
  return JSON.stringify({...state,checksum:sha256(canonical(state))})+'\n';
 };
 const aChannel=channel(a),bChannel=channel(b);
 a.entryPath=await selectedEntry(a.root,`
  import fs from 'node:fs/promises';
  import {supervisorChildContext} from '../src/companion/supervisor-handoff.mjs';
  const {nonce,digest}=supervisorChildContext();
  await fs.writeFile(${JSON.stringify(channelFile)},${JSON.stringify(bChannel)});
  await new Promise((resolve,reject)=>process.send({protocol:1,type:'supervisor-handoff',nonce,fromDigest:digest,toDigest:${JSON.stringify(b.digest)},requestId:'owned-verified-handoff'},error=>error?reject(error):resolve()));
  process.exit(0);
 `);
 b.entryPath=await selectedEntry(b.root,`throw Object.assign(Error('private fixture fault text'),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});`);
 await fs.writeFile(channelFile,aChannel);
 let selections=0,verified=0;
 const result=await runSupervisorBootstrap({config:{platform:'win32'},bootstrap:{stateDir},kind:'cloud',select:async()=>++selections===1?a:b,verifyHandoff:async(_bootstrap,intent)=>{
  verified++;assert.equal(intent.toDigest,b.digest);return {toSourceCommit:b.sourceCommit,toRoot:b.root};
 }});
 assert.equal(verified,1);assert.equal(result.handoffs,1);assert.equal(result.exitCode,79);
 assert.equal(result.drainRequestBasename,markerName);assert.equal(result.releaseChannelSha256,sha256(bChannel));
 assert.notEqual(result.releaseChannelSha256,sha256(aChannel));
});

test('Windows monitor drains actual child IPC without replacing the selected child or claiming an early exit', {skip:!windows,timeout:12000},async t=>{
 const stateDir=await fixture(t),marker=path.join(stateDir,markerName),ready=path.join(stateDir,'ready'),retiring=path.join(stateDir,'retiring'),released=path.join(stateDir,'release');
 setRequest(t,marker);
 const entryPath=await selectedEntry(stateDir,`
  import fs from 'node:fs/promises';
  import {setTimeout as delay} from 'node:timers/promises';
  import {supervisorChildContext} from '../src/companion/supervisor-handoff.mjs';
  if(process.env.PC_DEVICE_DRAIN_REQUEST)throw Error('Marker leaked outside monitor');
  const disconnect=new Promise(resolve=>process.once('disconnect',resolve));
  const {nonce,digest}=supervisorChildContext();
  await new Promise((resolve,reject)=>process.send({protocol:1,type:'supervisor-handoff',nonce,fromDigest:digest,toDigest:'e'.repeat(64),requestId:'owned-pending-handoff'},error=>error?reject(error):resolve()));
  await fs.writeFile(${JSON.stringify(ready)},'');
  await disconnect;
  await fs.writeFile(${JSON.stringify(retiring)},'');
  while(!await fs.access(${JSON.stringify(released)}).then(()=>true,()=>false))await delay(20);
  process.exitCode=1;
 `);
 let child,launches=0,finished=false;
 t.after(()=>{if(child?.exitCode===null&&child?.signalCode===null)child.kill();});
 const running=runSupervisorBootstrap({config:{platform:'win32'},bootstrap:{stateDir},kind:'cloud',select:async()=>({...selection,entryPath}),verifyHandoff:()=>assert.fail('draining must not verify a handoff'),spawnChild:(file,args,options)=>{
  launches++;child=fork(file,args,options);return child;
 }}).finally(()=>{finished=true;});
 try{
  await untilFile(ready);
  await fs.writeFile(marker,'');
  await untilFile(retiring);
  assert.equal(finished,false);assert.equal(child.exitCode,null);
  await fs.writeFile(released,'');
  assert.deepEqual(await running,{handled:true,exitCode:1,reason:'SUPERVISOR_DRAIN_REQUESTED',handoffs:0});assert.equal(launches,1);
 }finally{if(child?.exitCode===null&&child?.signalCode===null)child.kill();await running.catch(()=>{});}
});

test('real legacy start scripts preserve an admitted job receipt and wait for remaining native custody', {skip:!windows,timeout:15000},async t=>{
 const root=await fixture(t),scripts=path.join(root,'scripts'),devices=path.join(root,'src','devices'),companion=path.join(root,'src','companion');
 const platform=path.join(root,'src','platform'),state=path.join(root,'state');
 await Promise.all([fs.mkdir(scripts,{recursive:true}),fs.mkdir(devices,{recursive:true}),fs.mkdir(companion,{recursive:true}),fs.mkdir(platform,{recursive:true}),fs.mkdir(state)]);
 const marker=path.join(state,markerName),entered=path.join(root,'entered'),stopping=path.join(root,'stopping');
 const releaseJob=path.join(root,'release-job'),receipt=path.join(root,'receipt'),releaseCustody=path.join(root,'release-custody'),closed=path.join(root,'closed');
 const preload=path.join(root,'fixture.cjs'),unrelated=path.join(root,'unrelated'),ordinaryClose=path.join(root,'ordinary-close');
 await Promise.all([
  fs.copyFile(new URL('../scripts/start-device.mjs',import.meta.url),path.join(scripts,'start-device.mjs')),
  fs.copyFile(new URL('../scripts/device-worker.mjs',import.meta.url),path.join(scripts,'device-worker.mjs')),
  fs.copyFile(new URL('../src/companion/windows-device-drain.mjs',import.meta.url),path.join(companion,'windows-device-drain.mjs')),
  fs.writeFile(preload,`process.on('SIGINT',()=>require('node:fs').writeFileSync(${JSON.stringify(unrelated)},''));`),
  fs.writeFile(path.join(state,'connection.dpapi'),'owned fixture bytes'),
  fs.writeFile(path.join(root,'src','config.mjs'),`export async function loadConfig(){return {protectedRoots:[]}}`),
  fs.writeFile(path.join(platform,'windows.mjs'),`export function windowsProviders(){return []} export async function windowsHelper(){return JSON.stringify({deviceId:${JSON.stringify(selection.deviceId)}})}`),
  fs.writeFile(path.join(root,'src','runtime.mjs'),`
   import fs from 'node:fs/promises';
   import {setTimeout as delay} from 'node:timers/promises';
   const permit={};
   export class AgentRuntime {
    async init(){return this;}
    async call(){
     await fs.writeFile(${JSON.stringify(entered)},'');
     while(!await fs.access(${JSON.stringify(releaseJob)}).then(()=>true,()=>false))await delay(20);
     return {effect:'completed'};
    }
    async tryQuiesceForShutdown(){
     await fs.access(${JSON.stringify(receipt)});
     return await fs.access(${JSON.stringify(releaseCustody)}).then(()=>({decision:'quiesced',permit}),()=>({decision:'defer'}));
    }
    async retireForShutdown(proof){
     if(proof!==permit)throw Error('Missing shutdown proof');
     await fs.writeFile(${JSON.stringify(closed)},'');
     return {decision:'retired'};
    }
    async close(){await fs.writeFile(${JSON.stringify(ordinaryClose)},'');}
   }
  `),
  fs.writeFile(path.join(devices,'worker.mjs'),`
   import fs from 'node:fs/promises';
   import {writeFileSync} from 'node:fs';
   import {DeviceWorker as Real,terminalWorkerExitCode} from ${JSON.stringify(new URL('../src/devices/worker.mjs',import.meta.url).href)};
   export {terminalWorkerExitCode};
   export class DeviceWorker extends Real {
    constructor(options){
     let polls=0;
     super({...options,maxConcurrent:1,request:async(_connection,url,request)=>{
      if(url.includes('/poll?')){
       if(++polls!==1)throw Error('Unexpected replacement poll');
       return {job:{id:'owned-job',tool:'owned.fixture',args:{},principal:'a'.repeat(64),deadline:Date.now()+10000}};
      }
      if(url.endsWith('/result'))await fs.writeFile(${JSON.stringify(receipt)},JSON.stringify(request.body));
      return {ok:true};
     }});
    }
    stop(reason){super.stop(reason);writeFileSync(${JSON.stringify(stopping)},'');}
   }
  `),
 ]);
 const child=spawn(process.execPath,['--require',preload,path.join(scripts,'start-device.mjs')],{env:{...process.env,PC_DEVICE_STATE:state,PC_DEVICE_DRAIN_REQUEST:marker,NODE_OPTIONS:''},windowsHide:true});
 let stderr='';child.stderr.on('data',chunk=>stderr+=chunk);
 t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 await untilFile(entered);await fs.writeFile(marker,'');await untilFile(stopping);
 await assert.rejects(fs.stat(receipt),{code:'ENOENT'});assert.equal(child.exitCode,null);
 await fs.writeFile(releaseJob,'');await untilFile(receipt);
 const posted=JSON.parse(await fs.readFile(receipt,'utf8'));
 assert.deepEqual(posted.result,{effect:'completed'});assert.equal(posted.id,'owned-job');
 await assert.rejects(fs.stat(closed),{code:'ENOENT'});assert.equal(child.exitCode,null);
 await fs.writeFile(releaseCustody,'');
 await untilFile(closed);
 assert.deepEqual(await exited,{code:0,signal:null},stderr);
 await assert.rejects(fs.stat(unrelated),{code:'ENOENT'});
 await assert.rejects(fs.stat(ordinaryClose),{code:'ENOENT'});
});
