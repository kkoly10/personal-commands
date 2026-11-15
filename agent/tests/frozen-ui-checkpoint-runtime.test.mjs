import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
import {jsonStable} from '../src/utils.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
test('cold runtime keeps legacy UI and mail uncertainty, refuses replay and still defers real active work',async t=>{
 const config=await tempConfig({mode:'full'}),uiCalls=[];
 // Synthetic native providers make attempted replay observable on every OS.
 // These tests never send real input or inspect a personal application.
 const capabilityProviders=['ui.type','ui.click_coordinates','ui.click_element','mail.open'].map(tool=>({tool,platform:config.platform??process.platform,execute:async()=>{uiCalls.push(tool);throw Error('Frozen UI or mail effect must never dispatch');}}));
 let runtime=await new AgentRuntime(config,{capabilityProviders}).init();
 t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 // A verified durable terminal journal is mandatory for checkpoint sampling.
 // An absent journal intentionally does not qualify the fallback observer.
 await runtime.call('filesystem.write',{path:path.join(config.__root,'past-effect'),content:'past',operationId:'past-terminal-effect'});
 const saved=[];
 for(const [tool,reasonCode,args] of [['ui.click_coordinates','COORDINATE_CLICK_DISABLED',{expectedApp:'Fixture',x:1,y:1}],['ui.click_element','CONTROL_MISSING',{expectedApp:'Fixture',name:'Frozen control'}],['ui.type','CONTROL_MISSING',{expectedApp:'Fixture',text:'never replay'}],['mail.open','MAIL_WINDOW_UNAVAILABLE',{}]]){
  const request={operationId:'frozen-'+tool,steps:[{tool,args}]},id=sha('legacy-mcp\0'+request.operationId);
  const record={version:1,id,fingerprint:sha(jsonStable(request.steps)),status:'uncertain',steps:1,completedSteps:0,createdAt:'2026-11-01T23:44:40.235Z',updatedAt:'2026-11-01T23:44:40.322Z',reasonCode,inFlight:{index:0,tool,sideEffect:true},stepKeyStrategy:'explicit-or-derived-v1'};
  const file=path.join(runtime.tasks.dir,id+'.json'),bytes=Buffer.from(JSON.stringify(record));
  await fs.writeFile(file,bytes,{mode:0o600});saved.push({file,bytes,request,record});
 }
 const idle=await runtime.updateReadinessSnapshot();
 assert.equal(idle.resourceState,'observed_idle');assert.equal(idle.counts.taskJournal,0);
 assert.equal((await runtime.tryQuiesceForUpdate()).decision,'quiesced');runtime.resumeAfterUpdateDeferral();
 for(const r of saved)assert.deepEqual(await fs.readFile(r.file),r.bytes);
 let entered,release;const began=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const descriptor=runtime.registry.get('filesystem.write'),original=descriptor.handler;
 descriptor.handler=async(...args)=>{entered();await gate;return original(...args);};
 const live=runtime.call('filesystem.write',{path:path.join(config.__root,'actual-live-effect'),content:'one',operationId:'actual-live-effect'});
 try{await began;assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');}finally{release();await live;descriptor.handler=original;}
 await runtime.close();runtime=await new AgentRuntime(config,{capabilityProviders}).init();
 assert.equal((await runtime.updateReadinessSnapshot()).resourceState,'observed_idle');
 for(const r of saved){
  assert.deepEqual(await fs.readFile(r.file),r.bytes);
  await assert.rejects(runtime.runTask(r.request),{code:'TASK_RECONCILIATION_REQUIRED'});
  await assert.rejects(runtime.runTask(r.request,{resume:true}),{code:'TASK_RECONCILIATION_REQUIRED'});
  const after=JSON.parse(await fs.readFile(r.file));
  assert.equal(after.status,'uncertain');assert.deepEqual(after.inFlight,r.record.inFlight);assert.equal(after.completedSteps,0);
 }
 assert.deepEqual(uiCalls,[]);
});
