import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {launchChromium,browserError} from '../src/browser/chromium.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
async function fixture(t,{state='ready',controller='human'}={}){
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-shutdown-'));
 const manager=new BrowserSessions({stateDir,headless:true});await manager.init();
 const owner='owned-agent',profileId='shutdown-fixture',profileKey=createHash('sha256').update(owner+'\0'+profileId).digest('hex'),directory=path.join(manager.root,profileKey);
 await fs.mkdir(directory,{recursive:true});const calls=[],processState={alive:true,authenticated:true};
 const s={id:randomUUID(),owner,profileId,profileKey,directory,state,controller,humanOwner:'owned-human',barrierController:'human',epoch:7,documentGeneration:4,viewportGeneration:5,pageId:'owned-page',openOperationId:'owned-open-fixture',openFingerprint:'fixture-fingerprint',operations:new Map([['uncertain',{operationId:'uncertain',state:'dispatched'}],['known',{operationId:'known',state:'observed'}]]),downloads:new Map([['inflight',{artifactId:'inflight',state:'inProgress'}]]),observations:new Map([['old',{generation:4,viewportGeneration:5,refs:new Map(),at:Date.now()}]]),tail:Promise.resolve(),inputSequence:9,held:new Set(['Enter','left']),bindingListeners:[()=>calls.push('remove-listener')],connection:{},send:async(method,args)=>{calls.push({method,args});},browser:{pid:1234,close:async()=>{calls.push('browser-close');processState.alive=false;processState.authenticated=false;},detach:async()=>{calls.push('browser-detach');}}};
 manager.sessions.set(s.id,s);manager.profiles.set(profileKey,s);await manager.save(s);
 t.after(async()=>{await manager.shutdown({preserveBrowsers:true}).catch(()=>{});await manager.authority?.release();await fs.rm(stateDir,{recursive:true,force:true});});
 return {manager,s,calls,processState,stateDir};
}

test('preserving shutdown detaches authenticated browser and durably retains human ownership and uncertain effects',async t=>{
 const {manager,s,calls,processState,stateDir}=await fixture(t);
 manager.media={close:async()=>{calls.push('media-close');assert.equal(s.state,'recovery_required');await manager.viewerDisconnected(s.id);}};
 await manager.shutdown({preserveBrowsers:true});
 assert.equal(processState.alive,true);assert.equal(processState.authenticated,true);assert(!calls.includes('browser-close'));assert.equal(calls.filter(c=>c==='browser-detach').length,1);
 assert(calls.indexOf('media-close')<calls.indexOf('browser-detach'));assert(calls.includes('remove-listener'));
 assert.deepEqual(calls.filter(c=>c?.method).map(c=>[c.method,c.args.type]),[['Input.dispatchKeyEvent','keyUp'],['Input.dispatchMouseEvent','mouseReleased']]);
 const journal=JSON.parse(await fs.readFile(path.join(manager.archive,s.id+'.json'),'utf8'));
 assert.equal(journal.state,'recovery_required');assert.equal(journal.controller,'human');assert.equal(journal.humanOwner,'owned-human');assert.equal(journal.barrierController,'human');assert.equal(journal.epoch,8);assert.equal(journal.documentGeneration,5);assert.equal(journal.viewportGeneration,6);assert.deepEqual(journal.held,[]);
 assert.equal(journal.operations.find(o=>o.operationId==='uncertain').state,'unknown');assert.equal(journal.operations.find(o=>o.operationId==='known').state,'observed');assert.equal(journal.downloads[0].state,'unknown');assert.equal(s.observations.size,0);
 await assert.rejects(manager.fence(),{code:'BROWSER_RUNTIME_CLOSED'});
 const restarted=new BrowserSessions({stateDir,headless:true});try{await restarted.init();const restored=restarted.sessions.get(s.id);assert.equal(restored.state,'recovery_required');assert.equal(restored.controller,'human');assert.equal(restored.humanOwner,'owned-human');assert.equal(restored.operations.get('uncertain').state,'unknown');assert.equal(restored.observations.size,0);}finally{await restarted.shutdown({preserveBrowsers:true});}
});

test('preserving shutdown waits owned work, blocks new work and is one idempotent teardown',async t=>{
 const {manager,s,calls}=await fixture(t,{controller:'agent'}),tail=deferred();s.tail=tail.promise.then(()=>{s.operations.get('uncertain').state='observed';calls.push('tail-finished');});
 const first=manager.shutdown({preserveBrowsers:true}),second=manager.shutdown();assert.equal(first,second);assert.equal(calls.includes('browser-detach'),false);
 await assert.rejects(manager.fence(),{code:'BROWSER_RUNTIME_CLOSED'});tail.resolve();await first;
 assert(calls.indexOf('tail-finished')<calls.indexOf('browser-detach'));assert.equal(s.operations.get('uncertain').state,'observed');assert.equal(s.controller,'agent');assert.equal(calls.filter(c=>c==='browser-detach').length,1);assert(!calls.includes('browser-close'));
});

test('preserve shutdown never turns a closing fence in an in-flight open into browser close',async t=>{
 const {manager,calls}=await fixture(t),started=deferred(),finish=deferred(),save=manager.save.bind(manager);let opening,first=true;
 manager.save=async s=>{if(s.profileId==='opening-profile'&&first){first=false;opening=s;s.browser={close:async()=>calls.push('opening-close'),detach:async()=>calls.push('opening-detach')};started.resolve();await finish.promise;throw Object.assign(Error('opening interrupted'),{code:'BROWSER_RUNTIME_CLOSED'});}return save(s);};
 const open=manager.open({profileId:'opening-profile',operationId:'opening-during-shutdown',url:'https://example.invalid/'},{ownerClientId:'owned-agent'});
 const rejected=assert.rejects(open,{code:'BROWSER_RUNTIME_CLOSED'});await started.promise;
 const closing=manager.shutdown({preserveBrowsers:true});finish.resolve();await rejected;await closing;
 assert.equal(opening.state,'recovery_required');assert(!calls.includes('opening-close'));assert.equal(calls.filter(c=>c==='opening-detach').length,1);
 const journal=JSON.parse(await fs.readFile(path.join(manager.archive,opening.id+'.json'),'utf8'));assert.equal(journal.state,'recovery_required');
});

test('preserving save, input, media and detach failures never close browser or strand manager authority',async t=>{
 for(const stage of ['save','input','media','detach'])await t.test(stage,async t=>{
  const {manager,s,calls,processState,stateDir}=await fixture(t);const failure=Object.assign(Error('owned '+stage+' failure'),{code:'OWNED_FIXTURE_FAILURE'});
  if(stage==='save')manager.save=async()=>{throw failure;};
  if(stage==='input')s.send=async()=>{throw failure;};
  if(stage==='media')manager.media={close:async()=>{throw failure;}};
  if(stage==='detach')s.browser.detach=async()=>{calls.push('browser-detach');throw failure;};
  const closing=manager.shutdown({preserveBrowsers:true});await assert.rejects(closing,AggregateError);assert.equal(manager.shutdown(),closing);assert(!calls.includes('browser-close'));assert.equal(processState.alive,true);assert(calls.includes('browser-detach'));assert.equal(s.state,'recovery_required');
  if(stage==='input'){assert.deepEqual([...s.held],['Enter','left']);const journal=JSON.parse(await fs.readFile(path.join(manager.archive,s.id+'.json'),'utf8'));assert.deepEqual(journal.held,['Enter','left']);}
  const restarted=new BrowserSessions({stateDir,headless:true});try{await restarted.init();}finally{await restarted.shutdown({preserveBrowsers:true});}
 });
});

test('default shutdown still deliberately closes its owned browser and retains a closed receipt',async t=>{
 const {manager,s,calls,processState}=await fixture(t);await manager.shutdown();assert.equal(processState.alive,false);assert.equal(s.state,'closed');assert(calls.includes('browser-close'));assert(!calls.includes('browser-detach'));
});
test('unconfirmed Chrome cleanup retains recovery state, process record, and unknown effect history',async t=>{
 const {manager,s,calls}=await fixture(t,{controller:'agent'});
 const processFile=path.join(s.directory,'process.json');
 await fs.writeFile(processFile,JSON.stringify({pid:1234,endpoint:'ws://127.0.0.1:4321/devtools/browser/fixture'}),{mode:0o600});
 s.browser.close=async()=>{calls.push('browser-close');throw browserError('BROWSER_CLEANUP_UNCONFIRMED');};
 await assert.rejects(manager.close({sessionId:s.id},{ownerClientId:s.owner,actorKind:'ai'}),{code:'BROWSER_CLEANUP_UNCONFIRMED'});
 const saved=JSON.parse(await fs.readFile(path.join(manager.archive,s.id+'.json'),'utf8'));
 assert.equal(saved.state,'recovery_required');assert.equal(saved.controller,'agent');
 assert.equal(saved.operations.find(o=>o.operationId==='uncertain').state,'unknown');
 assert.equal(saved.downloads[0].state,'unknown');
 assert.equal((await fs.readFile(processFile,'utf8')).includes('1234'),true);
 assert(calls.includes('browser-detach'));
 assert.equal((await manager.status({sessionId:s.id},{ownerClientId:s.owner})).state,'recovery_required');
});

test('an owned authenticated Chromium page survives preserving shutdown and exact recovery without a navigation replay',{timeout:45000},async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-preserved-auth-')),owner={ownerClientId:'preserved-agent',actorKind:'ai'},human={ownerClientId:'preserved-viewer',actorKind:'human'};
 let visits=0,restarted,directory;
 const server=http.createServer((req,res)=>{if(req.url==='/')visits++;res.setHeader('set-cookie','pc_owned_auth_fixture=authenticated; SameSite=Lax');res.setHeader('content-type','text/html');res.end('<title>Owned preserved login fixture</title><p>Disposable authenticated fixture</p>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const manager=new BrowserSessions({stateDir,headless:true});
 t.after(async()=>{let failure;try{await manager.shutdown({preserveBrowsers:true});await restarted?.shutdown();}catch(error){failure=error;}try{if(directory&&await fs.stat(path.join(directory,'process.json')).catch(()=>null)){const remaining=await launchChromium({directory,headless:true,resume:true});await remaining.close();}}finally{server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(stateDir,{recursive:true,force:true});}if(failure)throw failure;});
 const opened=await manager.open({profileId:'preserved-auth',operationId:'owned-preserved-auth-open',url:'http://127.0.0.1:'+server.address().port+'/'},owner),binding={sessionId:opened.sessionId};directory=manager.sessions.get(opened.sessionId).directory;
 const control=await manager.control({...binding,controller:'human'},human),beforeVisits=visits;
 await manager.shutdown({preserveBrowsers:true});process.kill(opened.pid,0);
 restarted=new BrowserSessions({stateDir,headless:true});const before=await restarted.status(binding,owner);assert.equal(before.state,'recovery_required');assert.equal(before.controller,'human');
 const recovered=await restarted.recover({...binding,operationId:'owned-preserved-auth-recover'},owner);
 assert.equal(recovered.pid,opened.pid);assert.equal(recovered.pageId,opened.pageId);assert.equal(recovered.controller,'human');assert(recovered.leaseEpoch>control.leaseEpoch);assert.equal(recovered.recovery.reconnected,true);assert.equal(recovered.recovery.navigationReplayed,false);
 assert.match(await restarted.evaluate(restarted.sessions.get(opened.sessionId),'document.cookie'),/pc_owned_auth_fixture=authenticated/);assert.equal(visits,beforeVisits);
});

test('runtime preserves only actual Mac GUI sessions, retaining cleanup for Windows and explicit headless workers',async t=>{
 for(const platform of [undefined,'win32','darwin'])for(const headless of [false,true])await t.test(String(platform)+'-'+headless,async()=>{
  const config=await tempConfig({platform,managedBrowserHeadless:headless}),runtime=new AgentRuntime(config),calls=[];
  runtime.registry.browserSessions={media:{close:async()=>calls.push('media-close')},shutdown:async options=>{calls.push(options??'default-shutdown');}};
  try{const first=runtime.close();assert.equal(runtime.close(),first);await first;const preserves=process.platform==='darwin'&&(platform??process.platform)==='darwin'&&!headless;assert.deepEqual(calls,preserves?[{preserveBrowsers:true}]:['media-close','default-shutdown']);}finally{await fs.rm(config.__root,{recursive:true,force:true});}
 });
});
