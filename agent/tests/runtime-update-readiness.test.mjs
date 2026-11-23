import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {fork} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {RuntimeBridge,currentRuntimeChild} from '../src/devices/runtime-bridge.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
import {jsonStable} from '../src/utils.mjs';
import {tempConfig,directoryAlias} from './helpers.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
async function fixture(t,overrides={}){
 const config=await tempConfig(overrides),runtime=await new AgentRuntime(config).init();
 t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 return {config,runtime};
}
const snapshot=r=>r.updateReadinessSnapshot();
const assertShadow=r=>{assert.equal(r.shadowOnly,true);assert.equal(r.activationAllowed,false);assert.equal(r.decision,'defer');assert.ok(r.reasons.includes('STABLE_TRANSPORT_NOT_INTEGRATED'));};
const sha=value=>createHash('sha256').update(value).digest('hex');
function closedBrowserHistory(sessionId,{owner='legacy-mcp',actionArgs}={}){
 return {sessionId,owner,profileId:'closed-readiness-history',openOperationId:'retained-browser-open',openFingerprint:sha('retained-open'),state:'closed',controller:'agent',epoch:1,pageId:'retained-page',documentGeneration:1,viewportGeneration:1,held:[],
  operations:[{operationId:actionArgs?.operationId??'retained-unknown-operation',fingerprint:sha(actionArgs?jsonStable(actionArgs):'unknown-action'),state:'unknown',result:{effectOutcome:'unknown'}},{operationId:'retained-dispatched-operation',fingerprint:sha('dispatched-action'),state:'dispatched'}],
  downloads:[{artifactId:randomUUID(),state:'unknown'},{artifactId:randomUUID(),state:'inProgress'}]};
}
async function browserReceipt(config,record){const file=path.join(config.stateDir,'managed-browser','receipts',record.sessionId+'.json');await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});const bytes=JSON.stringify(record);await fs.writeFile(file,bytes,{mode:0o600});return {file,bytes};}

test('real health exposes bounded shadow readiness without counting its own observation or acquiring browser authority',async t=>{
 const {config,runtime}=await fixture(t);
 // Keep this test about runtime integration, not OS diagnostics dependencies.
 runtime.registry.get('system.health').handler=async()=>({ok:true});
 const before=await fs.readdir(config.stateDir),health=await runtime.call('system.health',{});
 const r=health.updateReadiness;assertShadow(r);assert.equal(r.resourceState,'observed_idle');assert.deepEqual(r.unavailable,[]);
 assert.equal(r.counts.inflight,0);assert.equal(r.counts.resourceLeases,0);assert.equal(r.counts.queued,0);
 assert.equal(runtime.registry.browserSessions.initPromise,undefined);assert.equal(runtime.registry.browserSessions.authority,undefined);
 assert.deepEqual((await fs.readdir(config.stateDir)).filter(x=>!before.includes(x)),['audit.jsonl']);
 assert.ok(JSON.stringify(r).length<4096);assert.equal(runtime.updateReadinessActivity.active.size,0);
});

test('live handler lifetime and queued conflicting work are observed; the snapshot never waits for or cancels them',async t=>{
 const {config,runtime}=await fixture(t),entered=deferred(),release=deferred();
 const descriptor=runtime.registry.get('filesystem.write'),original=descriptor.handler;
 descriptor.handler=async(a,c)=>{entered.resolve();await release.promise;return original(a,c);};
 const target=path.join(config.__root,'owned.txt');
 const one=runtime.call('filesystem.write',{path:target,content:'private-payload-one',operationId:'readiness-write-one'});
 await entered.promise;
 const two=runtime.call('filesystem.write',{path:target,content:'private-payload-two',overwrite:true,operationId:'readiness-write-two'});
 try{
  const r=await snapshot(runtime);assertShadow(r);assert.equal(r.resourceState,'busy');
  assert.equal(r.counts.inflight,1);assert.equal(r.counts.queued,1);assert.equal(r.counts.resourceLeases,1);
  assert.equal(r.counts.idempotency,1);assert.ok(!JSON.stringify(r).includes('private-payload'));
  assert.equal(runtime.coordinator.active.size,1);assert.equal(runtime.coordinator.waiters.length,1);
  assert.equal((await runtime.tryQuiesceForShutdown()).decision,'defer');
 }finally{release.resolve();await Promise.all([one,two]);}
 const after=await snapshot(runtime);assert.equal(after.counts.inflight,0);assert.equal(after.counts.queued,0);assert.equal(after.counts.idempotency,0);
});

test('real background download remains busy after its dispatch returns with no inflight request',async t=>{
 const {config,runtime}=await fixture(t,{allowInsecureHttpDownloads:true,quarantineDownloads:false});
 const connected=deferred();let response;
 const server=http.createServer((_req,res)=>{response=res;res.writeHead(200,{'content-type':'application/octet-stream'});res.write('first');connected.resolve();});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{response?.end();await new Promise(r=>server.close(r));});
 const job=await runtime.registry.downloadManager.start({url:`http://127.0.0.1:${server.address().port}/owned?private-query=hidden`,destination:path.join(config.__root,'owned.bin')});
 await connected.promise;
 const r=await snapshot(runtime);assertShadow(r);assert.equal(r.counts.inflight,0);assert.equal(r.counts.downloads,1);assert.notEqual(r.resourceState,'observed_idle');
 assert.ok(!JSON.stringify(r).includes('private-query'));assert.ok(!JSON.stringify(r).includes(config.__root));
 response.end('last');
 const deadline=Date.now()+5000;while(runtime.registry.downloadManager.jobs.get(job.id).status==='running'&&Date.now()<deadline)await new Promise(r=>setTimeout(r,10));
 const final=runtime.registry.downloadManager.jobs.get(job.id),published=await fs.stat(path.join(config.__root,'owned.bin')).then(()=>true,()=>false);
 assert.equal(final.status,'completed',`${final.error?.code??'no-error'} destinationPublished=${published}`);assert.equal((await snapshot(runtime)).counts.downloads,0);
});

test('retained process/terminal, human browser, browser uncertainty, maintenance, and routines block even with no inflight requests',async t=>{
 const {runtime}=await fixture(t);const id=randomUUID();
 // Contract fixtures inhabit the actual manager maps. No OS browser, terminal,
 // elevation, or publisher session is opened by this portable test.
 runtime.processManager.sessions.set(id,{status:'running',interactive:true,executable:'private-executable',args:['secret-argument']});
 runtime.registry.browserSessions.sessions.set(id,{state:'ready',controller:'human',humanOwner:'secret-owner',operations:new Map([['secret-operation',{state:'unknown',result:'private-result'}]]),downloads:new Map([['private-download',{state:'inProgress',url:'https://private.example'}]])});
 runtime.registry.maintenance.active.set(id,{ownerClientId:'private-owner'});
 runtime.routines.state.runs.push({status:'uncertain',result:{private:'payload'}});
 runtime.remoteSessions.sessions.set(id,{expiresAt:Date.now()+60000,revokedAt:null,credentialHash:Buffer.from('private-credential')});
 try{const r=await snapshot(runtime);assertShadow(r);assert.equal(r.counts.inflight,0);assert.equal(r.counts.processes,1);assert.equal(r.counts.browsers,1);assert.equal(r.counts.humanBrowsers,1);assert.equal(r.counts.browserEffects,1);assert.equal(r.counts.browserDownloads,1);assert.equal(r.counts.maintenance,1);assert.equal(r.counts.routines,1);assert.equal(r.counts.humanSessions,1);assert.ok(!/private-|secret-/.test(JSON.stringify(r)));}
 finally{runtime.processManager.sessions.delete(id);runtime.registry.browserSessions.sessions.delete(id);runtime.registry.maintenance.active.delete(id);runtime.routines.state.runs=[];runtime.remoteSessions.sessions.delete(id);}
});

test('durable task/effect/document/browser/download records defer after active maps are empty; observation changes no bytes',async t=>{
 const {config,runtime}=await fixture(t);
 const task=await runtime.tasks.begin({clientId:'private-client',operationId:'private-task',fingerprint:'private-fingerprint',steps:1});
 await runtime.tasks.update(task.id,{status:'uncertain'});
 const effect={operationId:'private-effect',text:'private-effect-body'};await runtime.idempotency.reserve('filesystem.write',effect);await runtime.idempotency.fail('filesystem.write',effect,Error('private-error'));
 const browser=randomUUID(),download=randomUUID(),document='a'.repeat(64);
 const files=[['managed-browser','receipts',browser+'.json'],['downloads',download+'.json']];
 const bodies=[{sessionId:browser,state:'recovery_required',owner:'private-owner',operations:[],downloads:[]},{id:download,status:'running',destination:'private-destination'}];
 for(let i=0;i<files.length;i++){const f=path.join(config.stateDir,...files[i]);await fs.mkdir(path.dirname(f),{recursive:true,mode:0o700});await fs.writeFile(f,JSON.stringify(bodies[i]),{mode:0o600});}
 await fs.mkdir(path.join(config.stateDir,'documents',document),{recursive:true,mode:0o700});
 const before=await Promise.all(files.map(p=>fs.readFile(path.join(config.stateDir,...p),'utf8')));
 const r=await snapshot(runtime);assertShadow(r);assert.equal(r.counts.activeTasks,0);for(const key of ['taskJournal','documentJournal','browserJournal','downloadJournal'])assert.equal(r.counts[key],1,key);for(const key of ['idempotency','idempotencyJournal'])assert.equal(r.counts[key],0,key);
 assert.ok(!JSON.stringify(r).includes('private-'));assert.deepEqual(await Promise.all(files.map(p=>fs.readFile(path.join(config.stateDir,...p),'utf8'))),before);
 assert.equal(runtime.registry.browserSessions.initPromise,undefined);assert.equal(runtime.registry.downloadManager.jobs.size,0);
});

test('hash-bound confirmed documents, closed browsers and terminal downloads do not become permanent busy blockers',async t=>{
 const {config,runtime}=await fixture(t),job=path.join(config.stateDir,'documents','a'.repeat(64));
 await fs.mkdir(job,{recursive:true,mode:0o700});
 const command=Buffer.from(JSON.stringify({privateDocumentSpecification:'not-returned'})),hash=createHash('sha256').update(command).digest('hex');
 const confirmed={commandSha256:hash,artifact:{version:1,path:'private-output-manifest',sha256:'b'.repeat(64),inputSha256:'c'.repeat(64),files:[{name:'private-result.pdf',sha256:'d'.repeat(64),size:12}],reconciled:true}};
 await fs.writeFile(path.join(job,'command.json'),command,{mode:0o600});await fs.writeFile(path.join(job,'confirmed.json'),JSON.stringify(confirmed),{mode:0o600});
 const browser=randomUUID(),browserFile=path.join(runtime.registry.browserSessions.archive,browser+'.json');await fs.mkdir(runtime.registry.browserSessions.archive,{recursive:true,mode:0o700});await fs.writeFile(browserFile,JSON.stringify({sessionId:browser,state:'closed',operations:[{state:'observed'}],downloads:[{state:'completed'}]}),{mode:0o600});
 await fs.mkdir(runtime.registry.downloadManager.downloadStateDir,{recursive:true,mode:0o700});for(const status of ['completed','cancelled','failed']){const id=randomUUID();await fs.writeFile(path.join(runtime.registry.downloadManager.downloadStateDir,id+'.json'),JSON.stringify({id,status}),{mode:0o600});}
 let r=await snapshot(runtime);assertShadow(r);assert.equal(r.resourceState,'observed_idle');assert.equal(r.counts.documentJournal,0);assert.equal(r.counts.browserJournal,0);assert.equal(r.counts.downloadJournal,0);assert.ok(!JSON.stringify(r).includes('private-'));
 await fs.writeFile(browserFile,JSON.stringify({sessionId:browser,state:'closed',operations:[{state:'unknown'}],downloads:[]}),{mode:0o600});r=await snapshot(runtime);assert.equal(r.counts.browserJournal,0);assert.equal(r.resourceState,'observed_idle');
 await fs.writeFile(path.join(job,'command.json'),'changed-private-input',{mode:0o600});r=await snapshot(runtime);assert.equal(r.resourceState,'unknown');assert.ok(r.unavailable.includes('documentJournal'));
});

test('abandoned read-only document scratch is preserved but does not block a future swap; a live read still does',async t=>{
 const {config,runtime}=await fixture(t),documents=path.join(config.stateDir,'documents');
 await fs.mkdir(documents,{recursive:true,mode:0o700});
 const job=await fs.mkdtemp(path.join(documents,'read-'));
 const captured=path.join(job,'source.pdf'),bytes=Buffer.from('private captured source');
 await fs.writeFile(captured,bytes,{mode:0o600});
 let r=await snapshot(runtime);assert.equal(r.counts.documentJournal,0);assert.equal(r.resourceState,'observed_idle');
 assert.equal((await runtime.tryQuiesceForUpdate()).decision,'quiesced');runtime.resumeAfterUpdateDeferral();
 const tool=runtime.registry.get('documents.read'),original=tool.handler,entered=deferred(),release=deferred();
 tool.handler=async()=>{entered.resolve();await release.promise;return {read:true};};
 const live=runtime.call('documents.read',{path:path.join(config.__root,'fixture.pdf')});
 try{await entered.promise;r=await snapshot(runtime);assert.equal(r.resourceState,'busy');assert.equal(r.counts.documents,1);assert.ok(r.unsampled.includes('documentJournal'));assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');}
 finally{release.resolve();await live;tool.handler=original;}
 assert.equal((await snapshot(runtime)).resourceState,'observed_idle');assert.deepEqual(await fs.readFile(captured),bytes);
 const unrecognized=path.join(documents,'read-unrecognized');await fs.mkdir(unrecognized,{mode:0o700});
 r=await snapshot(runtime);assert.equal(r.resourceState,'unknown');assert.ok(r.unavailable.includes('documentJournal'));assert.deepEqual(await fs.readFile(captured),bytes);
});

test('closed browser unknown history is idle cold and after actual manager loading without changing any receipt bytes',async t=>{
 const {config,runtime}=await fixture(t),record=closedBrowserHistory(randomUUID()),saved=await browserReceipt(config,record);
 const assertIdle=async()=>{const r=await snapshot(runtime);assert.equal(r.resourceState,'observed_idle');assert.deepEqual(r.unavailable,[]);for(const key of ['browsers','humanBrowsers','browserEffects','browserDownloads','browserJournal'])assert.equal(r.counts[key],0,key);assert.equal(await fs.readFile(saved.file,'utf8'),saved.bytes);const permit=await runtime.tryQuiesceForUpdate();assert.equal(permit.decision,'quiesced');runtime.resumeAfterUpdateDeferral();};
 await assertIdle();assert.equal(runtime.registry.browserSessions.initPromise,undefined);
 await runtime.registry.browserSessions.init();const loaded=runtime.registry.browserSessions.sessions.get(record.sessionId);
 assert.equal(loaded.state,'closed');assert.equal(loaded.operations.get('retained-dispatched-operation').state,'unknown');assert.equal(loaded.downloads.size,2);
 await assertIdle();assert.equal(JSON.parse(await fs.readFile(saved.file,'utf8')).operations[1].state,'dispatched','readiness and manager loading must not rewrite history');
});

test('nonclosed browser resources and durable drift remain busy even when the other observation says closed',async t=>{
 const {config,runtime}=await fixture(t),id=randomUUID(),manager=runtime.registry.browserSessions;
 const closed={state:'closed',controller:'agent',operations:new Map([['op',{state:'unknown'}]]),downloads:new Map([['download',{state:'unknown'}]])};
 for(const state of ['opening','ready','recovering','recovery_required','disconnected']){
  const saved=await browserReceipt(config,{sessionId:id,state,operations:[{state:'unknown'}],downloads:[{state:'unknown'}]});manager.sessions.set(id,closed);
  const r=await snapshot(runtime);assert.equal(r.resourceState,'busy',state);assert.equal(r.counts.browsers,0,state);assert.equal(r.counts.browserEffects,0,state);assert.equal(r.counts.browserDownloads,0,state);assert.equal(r.counts.browserJournal,1,'durable '+state+' cannot be hidden by live.closed');assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');assert.equal(await fs.readFile(saved.file,'utf8'),saved.bytes);
 }
 await browserReceipt(config,{sessionId:id,state:'closed',operations:[{state:'unknown'}],downloads:[]});
 for(const state of ['ready','disconnected','recovery_required']){
  manager.sessions.set(id,{...closed,state,controller:'human'});const r=await snapshot(runtime);assert.equal(r.resourceState,'busy');assert.equal(r.counts.browsers,1);assert.equal(r.counts.humanBrowsers,1);assert.equal(r.counts.browserEffects,1);assert.equal(r.counts.browserDownloads,1);assert.ok(r.unsampled.includes('browserJournal'));assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');
 }
 manager.sessions.delete(id);
});

test('corrupt closed browser operation and download schemas still defer both cold and loaded observations',async t=>{
 const {config,runtime}=await fixture(t),id=randomUUID(),manager=runtime.registry.browserSessions;
 const base={sessionId:id,state:'closed',operations:[],downloads:[]};
 for(const invalid of [{...base,operations:[{state:'future'}]},{...base,downloads:[{state:'future'}]},{...base,operations:null},{...base,downloads:null},{...base,operations:Array.from({length:2001},()=>({state:'unknown'}))},{...base,sessionId:randomUUID()}]){
  const saved=await browserReceipt(config,{...invalid,sessionId:id});await fs.writeFile(saved.file,JSON.stringify(invalid),{mode:0o600});const bytes=await fs.readFile(saved.file,'utf8');
  manager.sessions.set(id,{state:'closed',controller:'agent',operations:new Map(),downloads:new Map()});const r=await snapshot(runtime);assert.equal(r.resourceState,'unknown');assert.ok(r.unavailable.includes('browserJournal'));assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');assert.equal(await fs.readFile(saved.file,'utf8'),bytes);manager.sessions.delete(id);
 }
 await browserReceipt(config,base);
 for(const invalid of [{controller:'future',operations:new Map(),downloads:new Map()},{controller:'agent',operations:new Map([['op',{state:'future'}]]),downloads:new Map()},{controller:'agent',operations:new Map(),downloads:new Map([['download',{state:'future'}]])}]){
  manager.sessions.set(id,{state:'closed',...invalid});const r=await snapshot(runtime);assert.equal(r.resourceState,'unknown');assert.ok(r.unavailable.includes('browsers'));assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');manager.sessions.delete(id);
 }
});

test('real runtime child replacement preserves closed unknown browser replay fences in one DeviceWorker session',{timeout:30000},async t=>{
 const config=await tempConfig({mode:'full',enableBrowserControl:true}),children=[],principal='a'.repeat(64),sessionId=randomUUID();
 const actionArgs={sessionId,operationId:'retained-unknown-browser-action',observationId:randomUUID(),action:{kind:'click',ref:'retained-opaque-ref'}},saved=await browserReceipt(config,closedBrowserHistory(sessionId,{owner:'hub-'+principal,actionArgs}));
 const bridge=await new RuntimeBridge({config,deviceToken:'owned-runtime-fixture-device-token-12345',stateDir:path.join(config.__root,'dispatch-intents'),spawnChild:(...args)=>{const child=fork(...args);children.push(child);return child;},verifyRelease:async version=>({childPath:currentRuntimeChild,runtimeRoot:path.resolve('src'),releaseDigest:sha('fixture-'+version),sourceCommit:String(version).repeat(40),treeDigest:sha('fixture-tree-'+version)})}).init();
 t.after(async()=>{bridge.controlWatcher?.close();for(const child of children)if(child.exitCode===null&&child.signalCode===null)child.kill();await Promise.all(children.map(child=>child.exitCode!==null||child.signalCode!==null?Promise.resolve():new Promise(resolve=>child.once('exit',resolve))));await fs.rm(config.__root,{recursive:true,force:true});});
 // Only release inventory verification is injected. Child processes, runtime,
 // lazy browser metadata loading, receipt replay and the update fence are real.
 assert.equal((await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease(1))).decision,'activated');const firstPid=bridge.childPid,receipts=[];
 const worker=new DeviceWorker({config:{deviceId:randomUUID()},runtime:bridge,stateDir:config.__root,request:async(_config,_url,options)=>{receipts.push(options.body);return {};}}),workerSession=worker.session;
 const run=async(id,tool,args)=>worker.execute({id,principal,deadline:Date.now()+10000,tool,args});
 await run('load-closed-browser-before','browser.profiles',{});assert.equal(receipts.at(-1).result.profiles[0].state,'closed');
 await run('unknown-browser-before','browser.session.act',actionArgs);assert.equal(receipts.at(-1).result.replayed,true);assert.equal(receipts.at(-1).result.effectOutcome,'unknown');
 assert.equal((await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease(2))).decision,'activated');assert.notEqual(bridge.childPid,firstPid);assert.equal(worker.session,workerSession);
 await run('unknown-browser-after','browser.session.act',actionArgs);assert.equal(receipts.at(-1).result.replayed,true);assert.equal(receipts.at(-1).result.effectOutcome,'unknown');
 await run('conflicting-browser-after','browser.session.act',{...actionArgs,action:{kind:'key',key:'Enter'}});assert.equal(receipts.at(-1).result.error.code,'BROWSER_OPERATION_CONFLICT');
 assert.equal(await fs.readFile(saved.file,'utf8'),saved.bytes);assert.equal(JSON.parse(await fs.readFile(saved.file,'utf8')).operations[0].state,'unknown');assert.ok(receipts.every(row=>row.session===workerSession));assert.equal((await bridge.retire()).decision,'retired');
});

test('persisted maintenance requires a bound terminal receipt; unconfirmed protected work and malformed receipts defer',async t=>{
 const {config,runtime}=await fixture(t),id='b'.repeat(64),job=path.join(config.stateDir,'maintenance',id),fingerprint='c'.repeat(64);
 await fs.mkdir(job,{recursive:true,mode:0o700});const request={version:1,id,fingerprint,executorBasis:'existing_elevated_token'};
 await fs.writeFile(path.join(job,'request.json'),JSON.stringify(request),{mode:0o600});
 let r=await snapshot(runtime);assert.equal(r.counts.maintenance,0);assert.equal(r.counts.maintenanceJournal,1);assertShadow(r);
 await fs.writeFile(path.join(job,'result.json'),JSON.stringify({version:1,id,fingerprint,state:'completed',private:'not-returned'}),{mode:0o600});
 r=await snapshot(runtime);assert.equal(r.counts.maintenanceJournal,0);assert.equal(r.resourceState,'observed_idle');assert.ok(!JSON.stringify(r).includes('not-returned'));
 await fs.writeFile(path.join(job,'result.json'),JSON.stringify({version:1,id,fingerprint:'wrong',state:'completed'}),{mode:0o600});r=await snapshot(runtime);assert.ok(r.unavailable.includes('maintenanceJournal'));
 await fs.rm(path.join(job,'result.json'));await fs.writeFile(path.join(job,'request.json'),JSON.stringify({...request,executorBasis:'existing_enrolled_executor'}),{mode:0o600});r=await snapshot(runtime);assert.ok(r.unavailable.includes('maintenanceJournal'));assert.equal(r.resourceState,'unknown');
});

test('corrupt, unknown, oversized, or symlinked state never becomes idle and never leaks diagnostic content',async t=>{
 const {config,runtime}=await fixture(t);
 await fs.writeFile(path.join(config.stateDir,'tasks','not-a-task.json'),'private-invalid-state',{mode:0o600});
 await fs.writeFile(config.idempotencyFile,'private-corrupt-history',{mode:0o600});
 const outside=path.join(config.__root,'outside-documents');await fs.mkdir(outside);await directoryAlias(outside,path.join(config.stateDir,'documents'));
 runtime.registry.downloadManager.jobs.set('unrecognized',{status:'future-private-state'});
 const r=await snapshot(runtime);assertShadow(r);assert.equal(r.resourceState,'unknown');
 for(const key of ['taskJournal','idempotencyJournal','documentJournal','downloads'])assert.ok(r.unavailable.includes(key),key);
 assert.ok(!JSON.stringify(r).includes('private-'));assert.ok(!JSON.stringify(r).includes(outside));
 runtime.registry.downloadManager.jobs.clear();
});

test('Stop, safety hold, Private Human and connection pause defer without clearing owner markers',async t=>{
 const {config,runtime}=await fixture(t);clearInterval(runtime.killWatcher);
 const privateFile=path.join(config.stateDir,'PRIVATE_HUMAN'),paused=path.join(config.stateDir,'CONNECTION_PAUSED');
 const stop=JSON.stringify({version:1,action:'stop_ai_and_automation',initiatedBy:'local_control_ui',confirmedOnDevice:true,createdAt:new Date().toISOString()});
 await fs.writeFile(config.killSwitchFile,stop,{mode:0o600});await fs.writeFile(privateFile,'private-marker',{mode:0o600});await fs.writeFile(paused,'owned-pause',{mode:0o600});
 const r=await snapshot(runtime);assertShadow(r);assert.deepEqual(r.controls,{stop:true,safetyHold:false,privateHuman:true,connectionPaused:true});
 assert.ok(r.reasons.includes('STOP_OR_SAFETY_HOLD'));assert.ok(r.reasons.includes('PRIVATE_HUMAN'));assert.ok(r.reasons.includes('CONNECTION_PAUSED'));
 assert.equal(await fs.readFile(config.killSwitchFile,'utf8'),stop);assert.equal(await fs.readFile(privateFile,'utf8'),'private-marker');assert.equal(await fs.readFile(paused,'utf8'),'owned-pause');
 await fs.writeFile(config.killSwitchFile,'malformed-private-marker',{mode:0o600});const hold=await snapshot(runtime);assert.equal(hold.controls.stop,false);assert.equal(hold.controls.safetyHold,true);
});

test('idle shutdown preserves owner controls and its permit cannot retire for update',async t=>{
 const {config,runtime}=await fixture(t);
 const before=await runtime.tryQuiesceForUpdate();
 assert.equal(before.decision,'quiesced');
 await assert.rejects(runtime.retireForShutdown(before.permit),{code:'RUNTIME_SHUTDOWN_PERMIT_INVALID'});
 runtime.resumeAfterUpdateDeferral();

 const files=new Map([
  [config.killSwitchFile,'owned safety hold bytes'],
  [path.join(config.stateDir,'PRIVATE_HUMAN'),'owned privacy marker'],
  [path.join(config.stateDir,'CONNECTION_PAUSED'),'owned pause marker'],
 ]);
 for(const [file,bytes] of files)await fs.writeFile(file,bytes,{mode:0o600});
 assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');
 const shutdown=await runtime.tryQuiesceForShutdown();
 assert.equal(shutdown.decision,'quiesced');
 assert.equal(shutdown.readiness.resourceState,'observed_idle');
 assert.deepEqual(shutdown.readiness.controls,{stop:false,safetyHold:true,privateHuman:true,connectionPaused:true});
 await assert.rejects(runtime.retireForUpdate(shutdown.permit),{code:'RUNTIME_UPDATE_PERMIT_INVALID'});
 assert.equal(runtime.closed,false);
 assert.equal((await runtime.retireForShutdown(shutdown.permit)).decision,'retired');
 assert.equal(runtime.closed,true);
 for(const [file,bytes] of files)assert.equal(await fs.readFile(file,'utf8'),bytes);
});

test('shutdown still defers unknown durable state while owner control is held',async t=>{
 const {config,runtime}=await fixture(t);
 const marker=path.join(config.stateDir,'PRIVATE_HUMAN');
 await fs.writeFile(marker,'owned privacy marker',{mode:0o600});
 await fs.writeFile(path.join(config.stateDir,'tasks','invalid-task.json'),'owned unresolved bytes',{mode:0o600});
 const shutdown=await runtime.tryQuiesceForShutdown();
 assert.equal(shutdown.decision,'defer');
 assert.equal(shutdown.readiness.resourceState,'unknown');
 assert(shutdown.readiness.unavailable.includes('taskJournal'));
 assert.equal(runtime.closed,false);
 assert.equal(await fs.readFile(marker,'utf8'),'owned privacy marker');
});

test('Windows native pause changes invalidate an update permit even after clearing',async t=>{
 const config=await tempConfig({platform:'win32'});
 config.deviceConnectionStateDir=path.join(config.__root,'native-control');
 await fs.mkdir(config.deviceConnectionStateDir);
 const runtime=await new AgentRuntime(config).init();
 t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const q=await runtime.tryQuiesceForUpdate();
 assert.equal(q.decision,'quiesced');
 const nativePause=path.join(config.deviceConnectionStateDir,'CONNECTION_PAUSED');
 const observe=async previous=>{
  const timeout=Date.now()+2000;
  while(runtime.updateControlEpoch===previous&&Date.now()<timeout)await delay(5);
  assert.notEqual(runtime.updateControlEpoch,previous,'native owner control change was not observed');
 };
 const before=runtime.updateControlEpoch;
 await fs.writeFile(nativePause,'temporary owner pause');
 await observe(before);
 const held=runtime.updateControlEpoch;
 await fs.unlink(nativePause);
 await observe(held);
 assert.equal((await runtime.retireForUpdate(q.permit)).decision,'defer');
 assert.equal(runtime.closed,false);
});

test('bounded journal scans and a concurrent invocation during sampling fail closed',async t=>{
 const {config,runtime}=await fixture(t);
 const original=runtime.tasks._read.bind(runtime.tasks),entered=deferred(),release=deferred();
 const task=await runtime.tasks.begin({clientId:'c',operationId:'sample-task',fingerprint:'f',steps:1});
 runtime.tasks._read=async key=>{entered.resolve();await release.promise;return original(key);};
 const pending=snapshot(runtime);await entered.promise;await runtime.call('filesystem.read',{path:config.auditLogFile}).catch(()=>{});release.resolve();
 const changed=await pending;assert.ok(changed.reasons.includes('OBSERVATION_CHANGED'));assertShadow(changed);
 runtime.tasks._read=original;await fs.rm(path.join(runtime.tasks.dir,task.id+'.json'));
 await Promise.all(Array.from({length:257},(_,i)=>fs.writeFile(path.join(runtime.tasks.dir,i.toString(16).padStart(64,'0')+'.json'),'{}',{mode:0o600})));
 const limited=await snapshot(runtime);assert.ok(limited.unavailable.includes('taskJournal'));assert.equal(limited.counts.taskJournal,null);assertShadow(limited);
});
