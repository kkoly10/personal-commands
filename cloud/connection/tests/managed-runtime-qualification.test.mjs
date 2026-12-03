import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {QA_TARGET,QA_TOOLS,parseArguments,validateInvitation,validateIntegration,validateStatus,qualificationConfig,summarizeResult,runQualification} from '../scripts/qualify-kocre-managed-runtime.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const invitation=(platform='darwin')=>({protocolVersion:2,url:QA_TARGET.url,invitation:randomBytes(32).toString('base64url'),
 organizationId:QA_TARGET.organizationId,enrollmentId:randomUUID(),platform,expiresAt:Date.now()+3600000});
const failure=code=>Object.assign(Error(code),{code});
async function directory(t){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-kocre-qualification-')));await fs.chmod(root,0o700);
 t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;
}
async function write(file,value){await fs.writeFile(file,JSON.stringify(value),{mode:0o600,flag:'wx'});}

test('qualification inputs pin the customer, origin, platform and dedicated integration namespace',()=>{
 const input=invitation(),manifest={enrollmentId:input.enrollmentId};
 assert.deepEqual(validateInvitation(input,'darwin'),input);
 for(const patch of [{url:'https://different.example'},{organizationId:randomUUID()},{platform:'win32'},{protocolVersion:1},{ownerToken:'secret'}])
  assert.throws(()=>validateInvitation({...input,...patch},'darwin'),{code:'QA_HANDOFF_SCOPE_INVALID'});
 const config={version:1,url:QA_TARGET.url,integrationId:QA_TARGET.integrationId,organizationId:QA_TARGET.organizationId,enrollmentId:input.enrollmentId,token:'pci_v1_'+'x'.repeat(43)};
 assert.equal(validateIntegration(config,manifest).integrationId,QA_TARGET.integrationId);
 for(const patch of [{token:'pcs_v1_'+'x'.repeat(43)},{token:'owner-value'},{enrollmentId:randomUUID()},{integrationId:'other'},{ca:'custom-root'}])
  assert.throws(()=>validateIntegration({...config,...patch},manifest),{code:'QA_INTEGRATION_SCOPE_INVALID'});
 assert.throws(()=>parseArguments(['probe','--qa-dir','relative']),{code:'QA_USAGE'});
 assert.throws(()=>parseArguments(['enroll','--qa-dir',path.resolve(os.tmpdir(),'qa'),'--connection',path.resolve(os.tmpdir(),'shared.pcdevice')]),{code:'QA_CONNECTION_PATH_INVALID'});
});

test('isolated Observe configuration blocks broad authority and diagnostic summaries omit host identity',()=>{
 const qaDir=path.resolve(os.tmpdir(),'pc-qa-config-only'),config=qualificationConfig(qaDir,'darwin');
 assert.equal(config.mode,'observe');assert.equal(config.authorizationPolicyEnforced,true);assert.equal(config.controlBasis,'restricted');
 assert.equal(config.deviceAuthorityKey,undefined);assert.equal(config.allowedExecutables.size,0);
 for(const [key,value] of Object.entries(config))if(key.startsWith('enable')||key.startsWith('allow')&&key!=='allowedRoots'&&key!=='allowedExecutables')assert.equal(value,false,key);
 assert.deepEqual(config.protectedRoots,[qaDir]);assert.deepEqual(config.allowedRoots,[path.join(qaDir,'empty-allowed-root')]);
 const summary=summarizeResult('system.info',{platform:'darwin',cpus:8,totalMemoryBytes:10000000,hostname:'PRIVATE_HOSTNAME',home:'/PRIVATE/HOME',arch:'arm64',node:'v24'},'darwin');
 assert.deepEqual(summary,{platformMatches:true,systemInfoShapeVerified:true});assert(!JSON.stringify(summary).includes('PRIVATE'));
 assert.throws(()=>summarizeResult('system.health',{ok:true,mode:'full'},'darwin'),{code:'QA_HEALTH_POLICY_MISMATCH'});
});

test('missing, changed, expired or revoked operator grants cannot become diagnostic authority',()=>{
 const input=invitation(),manifest={...input,integrationId:QA_TARGET.integrationId,invitationHash:sha(input.invitation),invitationExpiresAt:input.expiresAt,consumedAt:Date.now(),deviceId:randomUUID()};
 const status={version:1,integrationId:QA_TARGET.integrationId,organizationId:manifest.organizationId,enrollmentId:manifest.enrollmentId,
  invitationHash:manifest.invitationHash,expiresAt:manifest.invitationExpiresAt,consumedAt:manifest.consumedAt,platform:'darwin',phase:'consumed',
  device:{id:manifest.deviceId,platform:'darwin',status:'offline'},grant:{active:true,policyId:QA_TARGET.policyId,revision:1,expiresAt:Date.now()+3600000,revokedAt:null}};
 assert.equal(validateStatus(status,manifest).revision,1);
 for(const grant of [{...status.grant,active:false},{...status.grant,expiresAt:Date.now()+1000},{...status.grant,revokedAt:Date.now()},{...status.grant,policyId:'owner-full'}])
  assert.throws(()=>validateStatus({...status,grant},manifest),{code:'QA_OPERATOR_DIAGNOSTIC_GRANT_REQUIRED'});
 assert.throws(()=>validateStatus({...status,device:{...status.device,id:randomUUID()}},manifest),{code:'QA_HUB_STATUS_MISMATCH'});
 assert.throws(()=>validateStatus(status,{...manifest,grant:{revision:2,expiresAt:status.grant.expiresAt}}),{code:'QA_GRANT_CHANGED'});
});

test('a shared, aliased or existing runtime directory fails before any network or runtime import',{
 skip:process.platform==='win32'?'POSIX ownership, mode and symlink fixture; Windows private ACL qualification remains pending.':false
},async t=>{
 const qaDir=await directory(t),connectionFile=path.join(qaDir,'connection.pcdevice');await write(connectionFile,invitation());
 const options={mode:'enroll',qaDir,connectionFile},dependencies={hubRequest(){assert.fail('network must not run');},AgentRuntime(){assert.fail('runtime must not initialize');}};
 await fs.chmod(connectionFile,0o644);
 await assert.rejects(runQualification(options,{platform:'darwin',dependencies}),{code:'QA_PRIVATE_PATH_REQUIRED'});
 await fs.chmod(connectionFile,0o600);await fs.mkdir(path.join(qaDir,'existing-endpoint'),{mode:0o700});
 await assert.rejects(runQualification(options,{platform:'darwin',dependencies}),{code:'QA_FRESH_PRIVATE_DIRECTORY_REQUIRED'});
 await fs.rm(path.join(qaDir,'existing-endpoint'),{recursive:true});
 const original=path.join(qaDir,'saved.pcdevice');await fs.rename(connectionFile,original);await fs.symlink(original,connectionFile);
 await assert.rejects(runQualification(options,{platform:'darwin',dependencies}),{code:'QA_PRIVATE_PATH_INVALID'});
});

async function nativeFixture(t){
 if(process.platform!=='darwin'){t.skip('Native Mac AgentRuntime/DeviceWorker qualification fixture; run on the authorized native checkout.');return null;}
 const [runtime,companion,windows]=await Promise.all([import('../../../agent/src/runtime.mjs'),import('../../../agent/src/companion/connection.mjs'),import('../../../agent/src/platform/windows.mjs')]);
 const qaDir=await directory(t),input=invitation(process.platform),connectionFile=path.join(qaDir,'connection.pcdevice');await write(connectionFile,input);
 const token='pci_v1_'+randomBytes(32).toString('base64url');await write(path.join(qaDir,'integration.json'),{version:1,...Object.fromEntries(['url','integrationId','organizationId'].map(key=>[key,QA_TARGET[key]])),enrollmentId:input.enrollmentId,token});
 const grant={active:false,policyId:QA_TARGET.policyId,revision:1,expiresAt:Date.now()+3600000,revokedAt:null},jobs=new Map(),queued=[],calls=[],executed=[];
 let consumed,consumeBody,announced,closed=0,consumeRequests=0;
 const expectedPrincipal=sha(JSON.stringify(['pc-managed-enrollment-v1',QA_TARGET.integrationId,input.organizationId,input.enrollmentId]));
 const hubRequest=async(connection,route,options={})=>{
  const body=options.body;
  if(route==='/enroll/managed'){
   consumeRequests++;
   if(consumeBody)assert.deepEqual(body,consumeBody,'reply loss must replay every original consume field');
   else{consumeBody=structuredClone(body);consumed={protocolVersion:2,integrationId:QA_TARGET.integrationId,organizationId:input.organizationId,enrollmentId:input.enrollmentId,attemptId:body.attemptId,deviceId:body.deviceId,platform:input.platform,consumedAt:Date.now()};}
   return structuredClone(consumed);
  }
  if(route.startsWith('/integrations/')){
   assert.equal(connection.token,token);assert.equal(body.organizationId,input.organizationId);assert.equal(body.enrollmentId,input.enrollmentId);
   if(route==='/integrations/enrollments/status')return {version:1,...consumed,version:1,invitationHash:sha(input.invitation),expiresAt:input.expiresAt,phase:'consumed',device:{id:consumed.deviceId,platform:input.platform,status:'online'},grant};
   assert.equal(body.deviceId,consumed.deviceId);
   if(route==='/integrations/capabilities'){
    const tools=announced.tools.filter(tool=>QA_TOOLS.includes(tool.name)).map(({name,description,inputSchema,annotations})=>({name,description,inputSchema,...(annotations?{annotations}:{})}));
    return {device:{id:consumed.deviceId},tools,catalogSource:'DEVICE_ANNOUNCEMENT',catalogSha256:sha(JSON.stringify(tools)),serviceScope:{grantId:`kocre:${QA_TARGET.integrationId}:${input.enrollmentId}`,expiresAt:new Date(grant.expiresAt).toISOString(),deviceId:consumed.deviceId,toolNames:tools.map(tool=>tool.name),organizationId:input.organizationId,enrollmentId:input.enrollmentId,policyId:QA_TARGET.policyId,revision:1}};
   }
   if(route==='/integrations/call'){
    assert(grant.active);assert(QA_TOOLS.includes(body.tool));assert.deepEqual(body.args,{});assert(!jobs.has(body.requestId),'a request is never resubmitted');
    calls.push(body.requestId);const job={id:body.requestId,tool:body.tool,args:{},principal:expectedPrincipal,deadline:Date.now()+60000};
    jobs.set(job.id,{job,state:'queued',result:null});queued.push(job);return {requestId:job.id,requestState:'queued',pending:true};
   }
   if(route==='/integrations/receipt'){
    const saved=jobs.get(body.requestId);if(!saved)throw failure('DEVICE_REQUEST_UNKNOWN');
    return structuredClone({requestId:body.requestId,state:saved.state,result:saved.result,deadline:saved.job.deadline});
   }
   assert.fail('No grant, owner or unscoped API is permitted');
  }
  assert.equal(connection.deviceId,consumed.deviceId);assert.equal(sha(connection.token),consumeBody.tokenHash);
  const action=new URL(route,QA_TARGET.url).pathname.split('/').at(-1);
  if(action==='announce'){announced=body;return {announced:true};}
  if(action==='heartbeat')return {alive:true};
  if(action==='poll'){const job=queued.shift();if(job){const saved=jobs.get(job.id);if(saved)saved.state='dispatched';return {job};}await delay(10);return {job:null};}
  if(action==='result'){const saved=jobs.get(body.id);assert(saved);saved.state='completed';saved.result=body.result;return {accepted:true};}
  assert.fail('Unexpected endpoint route');
 };
 const deps={...runtime,...companion,...windows,hubRequest,createCloudCompanion:async args=>{
  const active=await companion.createCloudCompanion(args),call=active.runtime.call,close=active.close;
  active.runtime.call=(...params)=>{executed.push(params[0]);return call(...params);};
  active.close=async()=>{await close();closed++;};return active;
 }};
 return {qaDir,input,grant,jobs,queued,calls,executed,stats:()=>({closed,consumeRequests}),
  run:mode=>runQualification({mode,qaDir,connectionFile},{dependencies:deps,workBudgetMs:20000})};
}

test('native real companion recovers a consumed response and worker reconciles actual health/info without secret output',async t=>{
 const f=await nativeFixture(t);if(!f)return;
 const enrolled=await f.run('enroll');assert.equal(enrolled.liveLostResponseRecovery,true);assert.equal(f.stats().consumeRequests,2);
 assert.equal((await f.run('enroll')).deviceId,enrolled.deviceId);assert.equal(f.stats().consumeRequests,2);
 await assert.rejects(f.run('probe'),{code:'QA_OPERATOR_DIAGNOSTIC_GRANT_REQUIRED'});assert.equal(f.calls.length,0);
 f.grant.active=true;const result=await f.run('probe');
 assert.equal(result.qualified,true);assert.deepEqual([...f.executed].sort(),[...QA_TOOLS].sort());assert.equal(f.stats().closed,1);
 assert(result.diagnostics.every(row=>row.nativeExecutedThisRun&&/^[a-f0-9]{64}$/.test(row.resultSha256)));
 assert(!JSON.stringify(result).includes(os.hostname()));assert(!JSON.stringify(result).includes(os.homedir()));assert(!JSON.stringify(result).includes('pci_v1_'));
 const replay=await f.run('probe');assert(replay.diagnostics.every(row=>row.nativeExecutedThisRun===false));assert.equal(f.calls.length,2);assert.equal(f.executed.length,2);
 const manifest=JSON.parse(await fs.readFile(path.join(f.qaDir,'qualification.json'),'utf8'));
 assert.equal(manifest.recovery.requestSha256.length,64);assert(!JSON.stringify(manifest).includes(f.input.invitation));
 assert.equal(manifest.recovery.droppedReceiptSha256,manifest.recovery.replayedReceiptSha256);
});

test('native worker refuses an unrelated principal/job before executing any tool and closes its isolated runtime',async t=>{
 const f=await nativeFixture(t);if(!f)return;await f.run('enroll');f.grant.active=true;
 f.queued.push({id:randomUUID(),tool:'system.info',args:{},principal:'b'.repeat(64),deadline:Date.now()+30000});
 await assert.rejects(f.run('probe'),{code:'QA_UNEXPECTED_JOB'});assert.deepEqual(f.executed,[]);assert.equal(f.stats().closed,1);
});
