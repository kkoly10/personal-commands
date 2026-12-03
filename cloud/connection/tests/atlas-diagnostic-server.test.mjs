import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {ATLAS_QA_TARGET,atlasPrincipal,canonicalResultSha256,validateAtlasJob,validatePriorQualification,publicAtlasReceipt,serveAtlasDiagnostics} from '../scripts/serve-kocre-managed-diagnostics.mjs';
import {QA_TOOLS,qualificationConfig} from '../scripts/qualify-kocre-managed-runtime.mjs';

const failure=code=>Object.assign(Error(code),{code});
function budget(){return {...ATLAS_QA_TARGET,attemptId:randomUUID(),startedAt:new Date().toISOString(),expiresAt:Date.now()+125000,
 grant:{policyId:ATLAS_QA_TARGET.policyId,revision:1,expiresAt:Date.now()+3600000},priorProbeRequestIds:[randomUUID(),randomUUID()],
 operations:Object.fromEntries(QA_TOOLS.map(tool=>[tool,{tool,stage:'unused'}]))};}
const job=(tool='system.health')=>({id:randomUUID(),tool,args:{},principal:atlasPrincipal(),deadline:Date.now()+60000});

test('Atlas budget rejects foreign principals, direct-probe IDs, extra args, duplicate tools and wrong order',()=>{
 const state=budget(),health=job();assert.equal(validateAtlasJob(health,state).stage,'unused');
 for(const patch of [{principal:'f'.repeat(64)},{tool:'process.exec'},{args:{refresh:true}},{deadline:Date.now()-1},{deadline:state.grant.expiresAt+1},{deviceId:ATLAS_QA_TARGET.deviceId}])
  assert.throws(()=>validateAtlasJob({...health,...patch},state),{code:'QA_ATLAS_JOB_SCOPE_DENIED'});
 assert.throws(()=>validateAtlasJob({...health,id:state.priorProbeRequestIds[0]},state),{code:'QA_ATLAS_PROBE_JOB_DENIED'});
 assert.throws(()=>validateAtlasJob(job('system.info'),state),{code:'QA_ATLAS_JOB_ORDER_INVALID'});
 state.operations['system.health']={tool:'system.health',stage:'claimed',requestId:health.id};
 assert.throws(()=>validateAtlasJob(health,state),{code:'QA_ATLAS_BUDGET_CONSUMED'});
 state.operations['system.health'].stage='acknowledged';state.operations['system.health'].verified=true;
 assert.equal(validateAtlasJob(job('system.info'),state).tool,'system.info');
 assert.throws(()=>validateAtlasJob(job(),state),{code:'QA_ATLAS_BUDGET_CONSUMED'});
});

test('Atlas proof hashes canonical native payloads while excluding private packets and host identity',()=>{
 const left={b:2,a:{z:'hostname-private',a:['x',{y:1,x:2}]}},right={a:{a:['x',{x:2,y:1}],z:'hostname-private'},b:2};
 assert.equal(canonicalResultSha256(left),canonicalResultSha256(right));
 const state=budget();state.phase='completed';state.runtimeClosed=true;
 state.operations['system.health']={tool:'system.health',stage:'acknowledged',requestId:randomUUID(),argsSha256:canonicalResultSha256({}),
  resultSha256:canonicalResultSha256(left),verified:true,summary:{ok:true},packet:{id:randomUUID(),session:randomUUID(),result:left}};
 const proof=publicAtlasReceipt(state);assert(!JSON.stringify(proof).includes('hostname-private'));assert.equal(proof.operations[0].acknowledged,true);
 assert.equal(publicAtlasReceipt(state,{historical:true}).nativeExecutedThisRun,false);
});

test('Atlas serving requires the exact prior direct-probe scope and sufficient existing grant time',()=>{
 const qaDir=path.resolve(os.tmpdir(),'qa-example'),state=budget();
 const manifest={format:'kocre-managed-runtime-qa-v1',qaDir,...ATLAS_QA_TARGET,platform:'darwin',qualificationId:randomUUID(),catalogSha256:'a'.repeat(64),
  invitationHash:'b'.repeat(64),consumedAt:Date.now(),enrollmentVerifiedAt:new Date().toISOString(),probeVerifiedAt:new Date().toISOString(),grant:state.grant,
  requests:Object.fromEntries(QA_TOOLS.map(tool=>[tool,{tool,stage:'completed',requestId:randomUUID(),resultSha256:'c'.repeat(64)}]))};
 assert.equal(validatePriorQualification(manifest,qaDir),manifest);
 for(const patch of [{enrollmentId:randomUUID()},{deviceId:randomUUID()},{integrationId:'other'},{probeVerifiedAt:null},{platform:'win32'}])
  assert.throws(()=>validatePriorQualification({...manifest,...patch},qaDir),{code:'QA_ATLAS_PRIOR_PROOF_REQUIRED'});
 assert.throws(()=>validatePriorQualification({...manifest,grant:{...manifest.grant,expiresAt:Date.now()+1000}},qaDir),{code:'QA_ATLAS_GRANT_WINDOW_REQUIRED'});
});

async function fixture(t,{foreign=false,dropAcknowledgement=false}={}){
 if(process.platform!=='darwin'){t.skip('Requires the actual native Mac AgentRuntime/DeviceWorker; no hosted calls.');return null;}
 const [runtime,companion]=await Promise.all([import('../../../agent/src/runtime.mjs'),import('../../../agent/src/companion/connection.mjs')]);
 const qaDir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-atlas-serve-')));await fs.chmod(qaDir,0o700);
 t.after(()=>fs.rm(qaDir,{recursive:true,force:true}));
 for(const name of ['runtime-state','connection-state','empty-allowed-root'])await fs.mkdir(path.join(qaDir,name),{mode:0o700});
 const config=qualificationConfig(qaDir,'darwin'),catalog=new runtime.AgentRuntime(config),tools=companion.companionTools(catalog);await catalog.close();
 const consumedAt=Date.now(),token=randomBytes(32).toString('base64url'),manifest={format:'kocre-managed-runtime-qa-v1',qaDir,...ATLAS_QA_TARGET,platform:'darwin',
  qualificationId:randomUUID(),catalogSha256:canonicalResultSha256(tools),invitationHash:'a'.repeat(64),consumedAt,
  enrollmentVerifiedAt:new Date().toISOString(),probeVerifiedAt:new Date().toISOString(),grant:{policyId:ATLAS_QA_TARGET.policyId,revision:1,expiresAt:Date.now()+3600000},
  requests:Object.fromEntries(QA_TOOLS.map(tool=>[tool,{tool,stage:'completed',requestId:randomUUID(),resultSha256:'b'.repeat(64)}]))};
 const connection={url:ATLAS_QA_TARGET.url,deviceId:ATLAS_QA_TARGET.deviceId,token,managedEnrollment:{protocolVersion:2,
  ...Object.fromEntries(['organizationId','enrollmentId','deviceId','integrationId'].map(key=>[key,ATLAS_QA_TARGET[key]])),platform:'darwin',attemptId:randomUUID(),consumedAt,invitationHash:manifest.invitationHash}};
 await fs.writeFile(path.join(qaDir,'qualification.json'),JSON.stringify(manifest),{mode:0o600});
 await fs.writeFile(path.join(qaDir,'connection-state','device.json'),JSON.stringify(connection),{mode:0o600});
 const queued=foreign?[{...job(),principal:'f'.repeat(64)}]:[job(),job('system.info')],executed=[],uploads=[],delivered=new Map(),routes=[];
 let closed=0,announcements=0,dropped=false;
 const hubRequest=async(device,route,{body}={})=>{
  routes.push(route);assert.equal(device.token,token);assert.equal(device.deviceId,ATLAS_QA_TARGET.deviceId);
  assert(route.startsWith(`/devices/${ATLAS_QA_TARGET.deviceId}/`),'no integration/owner API is available');
  const action=new URL(route,ATLAS_QA_TARGET.url).pathname.split('/').at(-1);
  if(action==='announce'){announcements++;return {announced:true};}
  if(action==='heartbeat')return {alive:true};
  if(action==='poll'){if(queued.length)return {job:queued.shift()};await delay(10);return {job:null};}
  if(action==='result'){
   uploads.push(structuredClone(body));const saved=delivered.get(body.id);
   if(saved)assert.deepEqual(body,saved,'result recovery must resend the identical packet');else delivered.set(body.id,structuredClone(body));
   if(dropAcknowledgement&&!dropped){dropped=true;throw failure('ECONNRESET');}return {accepted:true};
  }
  assert.fail('Unexpected endpoint API');
 };
 const deps={...runtime,...companion,hubRequest,createCloudCompanion:async args=>{
  const current=await companion.createCloudCompanion(args),call=current.runtime.call,close=current.close;
  current.runtime.call=(...params)=>{executed.push(params[0]);return call(...params);};
  current.close=async()=>{await close();closed++;};return current;
 }};
 const ready=[];
 const run=()=>serveAtlasDiagnostics({qaDir},{dependencies:deps,workBudgetMs:10000,onReady:async value=>{
  ready.push(value);const ledger=JSON.parse(await fs.readFile(path.join(qaDir,'atlas-diagnostic-session.json'),'utf8'));
  assert(QA_TOOLS.every(tool=>ledger.operations[tool].stage==='unused'),'budget exists before polling');
 }});
 return {qaDir,run,ready,executed,uploads,delivered,routes,stats:()=>({closed,announcements})};
}

test('native Atlas server executes one real pair, retransmits only a lost result, closes and never reopens its budget',async t=>{
 const f=await fixture(t,{dropAcknowledgement:true});if(!f)return;
 const proof=await f.run();assert.equal(proof.state,'completed');assert.equal(proof.runtimeClosed,true);
 assert.deepEqual(f.executed,['system.health','system.info']);assert.equal(f.uploads.length,3);assert.equal(f.delivered.size,2);assert.equal(f.stats().closed,1);
 assert.equal(f.ready.length,1);assert.equal(f.ready[0].toolBudget.length,2);
 for(const row of proof.operations)assert.equal(row.resultSha256,canonicalResultSha256(f.delivered.get(row.requestId).result));
 assert(!JSON.stringify(proof).includes(os.hostname()));assert(!JSON.stringify(proof).includes(os.homedir()));
 const replay=await f.run();assert.equal(replay.nativeExecutedThisRun,false);assert.equal(f.stats().announcements,1);assert.equal(f.executed.length,2);
 const artifact=JSON.parse(await fs.readFile(path.join(f.qaDir,'atlas-diagnostic-receipt.json'),'utf8'));assert.deepEqual(artifact,proof);
});

test('native Atlas server rejects a foreign job before execution and retains its failed one-shot budget',async t=>{
 const f=await fixture(t,{foreign:true});if(!f)return;
 await assert.rejects(f.run(),{code:'QA_ATLAS_JOB_SCOPE_DENIED'});assert.deepEqual(f.executed,[]);assert.equal(f.stats().closed,1);
 await assert.rejects(f.run(),{code:'QA_ATLAS_ATTEMPT_ALREADY_STARTED'});assert.equal(f.stats().announcements,1);
 const proof=JSON.parse(await fs.readFile(path.join(f.qaDir,'atlas-diagnostic-receipt.json'),'utf8'));assert.equal(proof.state,'failed');assert.equal(proof.runtimeClosed,true);
});

test('native Atlas server cannot execute a claimed job when its durable ledger publication fails',async t=>{
 const f=await fixture(t);if(!f)return;const originalRename=fs.rename;
 fs.rename=async(source,destination)=>{
  if(destination===path.join(f.qaDir,'atlas-diagnostic-session.json')){
   const state=JSON.parse(await fs.readFile(source,'utf8'));
   if(state.operations['system.health'].stage==='claimed')throw failure('EIO');
  }
  return originalRename(source,destination);
 };
 try{await assert.rejects(f.run(),{code:'EIO'});assert.deepEqual(f.executed,[]);assert.equal(f.stats().closed,1);}
 finally{fs.rename=originalRename;}
});
