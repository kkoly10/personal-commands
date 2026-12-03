import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {authenticateIntegration,parseIntegrationGrants,isIntegrationCredential,integrationPrincipal,handleIntegrationRequest,handleManagedConsume,integrationFailure} from '../src/managed-enrollment.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const token='pci_v1_'+'x'.repeat(43),organizationId=randomUUID(),enrollmentId=randomUUID(),deviceId=randomUUID();
const definition=()=>({id:'kocre-test',tokenSha256:hash(token),expiresAt:new Date(Date.now()+86400000).toISOString(),policies:['kocre-health-diagnostics-v1']});
const config=integration=>JSON.stringify({version:1,integrations:[integration??definition()]});
const context={organizationId,enrollmentId};
const status=()=>({version:1,integrationId:'kocre-test',...context,phase:'consumed',device:{id:deviceId,capabilities:['system.health','system.info']},grant:{policyId:'kocre-health-diagnostics-v1',revision:1,expiresAt:Date.now()+3600000,active:true}});
function fixture(){
 const events=[],integration=definition(),store={
  rpc:async(action,body,endpoint)=>{events.push({action,body,endpoint});return status();},
  validateCatalog(tools,capabilities){assert(Array.isArray(tools));assert(Array.isArray(capabilities));},
  async call(body){await this.rpc('submit',{id:body.requestId,...body});return this.rpc('result',{id:body.requestId,deviceId:body.deviceId});},
 };
 const request=async(path,body,options={})=>{
  let result;await handleIntegrationRequest({url:path,method:options.method??'POST'},{store,integration,readJson:async()=>body,send:(status,body)=>{result={status,body};}});return result;
 };
 return {events,integration,store,request};
}
test('dedicated integration credentials have a closed namespace and strict bounded templates',()=>{
 assert.equal(isIntegrationCredential(token),true);assert.equal(isIntegrationCredential('pcs_v1_'+token.slice(7)),false);
 assert.equal(authenticateIntegration(token,config()).id,'kocre-test');
 for(const raw of [null,'bad',config({...definition(),policies:['shell.exec']}),config({...definition(),expiresAt:'tomorrow'}),JSON.stringify({version:1,integrations:[definition(),definition()]})])assert.throws(()=>authenticateIntegration(token,raw));
 for(const value of ['pci_v1_short','pci_v1_'+'y'.repeat(43)])assert.throws(()=>authenticateIntegration(value,config()),{code:'INTEGRATION_AUTHENTICATION_REQUIRED'});
 assert.throws(()=>authenticateIntegration(token,config({...definition(),expiresAt:'2000-01-01T00:00:00Z'})),{code:'INTEGRATION_AUTHENTICATION_REQUIRED'});
 assert.equal(parseIntegrationGrants(config()).length,1);
});
test('issue sends only the caller-saved hash and exact scope to the dedicated RPC',async()=>{
 const f=fixture(),body={requestId:randomUUID(),...context,invitationHash:'a'.repeat(64),label:'QA computer',platform:'win32',expiresAt:Date.now()+60000};
 assert.equal((await f.request('/integrations/enrollments/issue',body)).status,200);
 const event=f.events[0];assert.equal(event.endpoint,'pc_integration_dispatch');assert.equal(event.action,'issue');assert.equal(event.body.integrationId,f.integration.id);assert.equal(event.body.invitationHash,body.invitationHash);
 assert(!Object.hasOwn(event.body,'token'));assert(!Object.hasOwn(event.body,'invitation'));
 await assert.rejects(f.request('/integrations/enrollments/issue',{...body,integrationId:'other'}),{code:'INTEGRATION_INPUT_INVALID'});
});
test('status, grant and monotonic revoke use exact identities and no owner route',async()=>{
 const f=fixture();
 await f.request('/integrations/enrollments/status',context);
 await f.request('/integrations/enrollments/grant',{requestId:randomUUID(),...context,deviceId,policyId:'kocre-health-diagnostics-v1',expiresAt:Date.now()+60000,expectedRevision:0});
 await f.request('/integrations/enrollments/revoke',{requestId:randomUUID(),...context});
 assert.deepEqual(f.events.map(event=>event.action),['status','grant','revoke']);
 for(const event of f.events)assert.equal(event.body.enrollmentId,enrollmentId);
});
test('arbitrary devices, commands, policy names, principal selection and argument changes are not an execution surface',async()=>{
 const f=fixture(),body={...context,deviceId,requestId:randomUUID(),tool:'system.health',args:{}};
 for(const patch of [{tool:'process.exec'},{args:{refreshConnections:true}},{principal:'b'.repeat(64)},{organizationId:'not-a-uuid'},{deviceId:'not-a-uuid'}])await assert.rejects(f.request('/integrations/call',{...body,...patch}));
 await assert.rejects(f.request('/integrations/enrollments/grant',{requestId:randomUUID(),...context,deviceId,policyId:'owner-full',expiresAt:Date.now()+60000,expectedRevision:0}));
 assert.equal(f.events.length,0);
});
test('diagnostic call derives stable tenant-bound principal and preserves scoped result lookup',async()=>{
 const f=fixture(),requestId=randomUUID();await f.request('/integrations/call',{...context,deviceId,requestId,tool:'system.info',args:{}});
 assert.deepEqual(f.events.map(e=>e.action),['submit','result']);
 assert.equal(f.events[0].body.principal,integrationPrincipal(f.integration.id,organizationId,enrollmentId));
 assert.notEqual(f.events[0].body.principal,integrationPrincipal(f.integration.id,randomUUID(),enrollmentId));
 assert.equal(f.events[1].body.enrollmentId,enrollmentId);assert.equal(f.events[1].body.deviceId,deviceId);
});
test('receipt reads remain scoped and cannot supply owner principal',async()=>{
 const f=fixture(),body={...context,deviceId,requestId:randomUUID()};
 await f.request('/integrations/receipt',body);assert.equal(f.events[0].action,'result');assert.equal(f.events[0].body.id,body.requestId);
 await assert.rejects(f.request('/integrations/receipt',{...body,principal:hash(token)}));
});
test('capability presentation contains only the two qualified native tools',async()=>{
 const f=fixture();f.store.rpc=async()=>({...status(),tools:['system.health','system.info','process.exec'].map(name=>({name,description:name,inputSchema:{type:'object'}}))});
 const r=await f.request('/integrations/capabilities',{...context,deviceId});assert.equal(r.status,200);
 assert.deepEqual(r.body.tools.map(t=>t.name),['system.health','system.info']);assert.equal(r.body.catalogSource,'DEVICE_ANNOUNCEMENT');assert.equal(r.body.serviceScope.organizationId,organizationId);
 f.store.rpc=async()=>({...status(),tools:[{name:'system.health',description:'health',inputSchema:{}}]});
 await assert.rejects(f.request('/integrations/capabilities',{...context,deviceId}),{code:'INTEGRATION_NATIVE_CATALOG_REQUIRED'});
});
test('owner, static service, browser, public enrollment and query tricks cannot be reached with delegated credential',async()=>{
 const f=fixture();
 for(const path of ['/admin/invite','/admin/call','/admin/revoke','/mcp/hub','/enroll','/enroll/managed','/integrations/call?tools=process.exec','/integrations/enrollments/status?path=other'])await assert.rejects(f.request(path,context));
 await assert.rejects(f.request('/integrations/enrollments/status',context,{method:'GET'}));assert.equal(f.events.length,0);
 await f.request('/integrations/enrollments/status?path=enrollments/status',context);assert.equal(f.events.length,1);
});
test('expiry is checked after body parsing, before effects',async()=>{
 const f=fixture();
 await assert.rejects(handleIntegrationRequest({url:'/integrations/enrollments/status',method:'POST'},{store:f.store,integration:f.integration,readJson:async()=>{f.integration.expiresAt='2000-01-01T00:00:00Z';return context;},send(){}}),{code:'INTEGRATION_AUTHENTICATION_REQUIRED'});
 assert.equal(f.events.length,0);
});
test('protocol2 consume hashes its invitation, retains exact client identity and never returns or forwards raw secret',async()=>{
 const f=fixture(),invitation='z'.repeat(43),body={protocolVersion:2,invitation,...context,attemptId:randomUUID(),deviceId,tokenHash:hash('local-secret'),platform:'win32',hostname:'QA',capabilities:['system.health','system.info'],tools:[]};
 let result;await handleManagedConsume({url:'/enroll/managed',method:'POST'},{store:f.store,rawIntegrations:config(),readJson:async()=>body,send:(status,body)=>{result={status,body};}});
 assert.equal(result.status,200);assert.equal(f.events[0].action,'consume');assert.equal(f.events[0].body.invitationHash,hash(invitation));assert.equal(f.events[0].body.attemptId,body.attemptId);assert.equal(f.events[0].body.tokenHash,body.tokenHash);
 assert(!JSON.stringify(f.events).includes(invitation));assert(!Object.hasOwn(f.events[0].body,'token'));assert.equal(f.events[0].body.allowedIssuers[0].id,'kocre-test');
 for(const patch of [{token:'must-not-be-forwarded'},{tokenHash:'invalid'},{protocolVersion:1},{invitation:'short'},{capabilities:['system.health','system.health']}])await assert.rejects(handleManagedConsume({url:'/enroll/managed',method:'POST'},{store:f.store,rawIntegrations:config(),readJson:async()=>({...body,...patch}),send(){}}));
 assert.equal(f.events.length,1);
});
test('database ambiguity is reported as unknown and exact request survives for reconciliation',async()=>{
 const f=fixture(),requestId=randomUUID();f.store.rpc=async()=>{throw Object.assign(Error('private-backend-detail'),{code:'CONNECTION_DATABASE_TIMEOUT'});};
 let error;try{await f.request('/integrations/enrollments/revoke',{requestId,...context});}catch(value){error=value;}
 assert.equal(error.status,503);assert.equal(error.effectOutcome,'unknown');assert.equal(error.requestId,requestId);assert(!JSON.stringify(integrationFailure(error)).includes('private-backend-detail'));
});
