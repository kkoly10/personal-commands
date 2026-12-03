import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import * as crypto from 'node:crypto';
import * as grants from '../src/service-grants.mjs';
import * as integrations from '../src/managed-enrollment.mjs';
import {connectionFailure} from '../src/errors.mjs';

const deviceId='944ba56a-aa36-4e55-90d5-e3c143c5f5d5';
const otherDeviceId='1ab5256d-e1e2-456e-b426-a66132c0d438';
const requestId='22b195b2-74d9-4931-b639-97147209d831';
const jobId='6123eeb4-7c08-4e9e-9aeb-68b27242ce66';
const path='/Users/komlankouhikocrecyolympe/kocre-qa/managed-config.json';
const content='{"mode":"healthy","source":"kocre-qualification"}\n';
const token='pcs_v1_'+'s'.repeat(43);
const ownerToken='synthetic-existing-owner';
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const permission=(name,exactArgs,extra={})=>({name,exactArgs,...extra});
function config(){return {version:1,grants:[{id:'kocre-qualification-mac',tokenSha256:hash(token),expiresAt:'2099-01-01T00:00:00.000Z',devices:[{deviceId,tools:[
 permission('system.health',{}),permission('system.info',{}),permission('filesystem.info',{path}),permission('filesystem.read',{path,encoding:'base64'}),
 permission('filesystem.write',{path,content,overwrite:true},{operationId:'kocre-managed-file-restore-v1'}),
]}]}]};}
const call=(extra={})=>({deviceId,requestId,tool:'filesystem.write',args:{path,content,overwrite:true,operationId:`kocre-${jobId}-managed-file-restore-v1`},...extra});
const capability=(extra={})=>({jsonrpc:'2.0',id:'catalog-request',method:'tools/call',params:{name:'devices.capabilities',arguments:{deviceId}},...extra});

// Exercise the actual HTTP entrypoint and service-scope module. Only its
// unrelated owner services and external persistence/execution are substituted.
// No enrollment token, real endpoint, deployed service or credential is used.
async function fixture(t,{configuration=config(),integrationConfiguration={version:1,integrations:[]},nativeResult,storeError}={}){
 const events=[],receipts=new Map();
 const native=['system.health','system.info','filesystem.info','filesystem.read','filesystem.write','shell.exec','ui.click'].map(name=>({name,description:`Native ${name}`,inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:name!=='filesystem.write'}}));
 const devices=[{id:deviceId,label:'Mac fixture',platform:'darwin',status:'online',lastSeen:123,capabilities:native.map(tool=>tool.name),privateField:'DO_NOT_DISCLOSE'},
  {id:otherDeviceId,label:'Other private computer',platform:'win32',status:'online',capabilities:['shell.exec']}];
 class Store{
  constructor(){events.push({kind:'construct'});}
  async list(){events.push({kind:'list'});return structuredClone(devices);}
  async describe(id){events.push({kind:'describe',deviceId:id});return structuredClone(native);}
  async call(value){events.push({kind:'call',value:structuredClone(value)});if(storeError)throw Object.assign(Error('PRIVATE_BACKEND_DETAIL'),{...storeError,requestId:value.requestId,deviceId:value.deviceId});
   const result=nativeResult??{ok:true};receipts.set(`${value.principal}:${value.deviceId}:${value.requestId}`,result);return {...result,requestId:value.requestId,requestState:'completed'};}
  async receipt(id,request,principal){events.push({kind:'receipt',deviceId:id,requestId:request,principal});const result=receipts.get(`${principal}:${id}:${request}`);if(!result)throw Object.assign(Error('PRIVATE_OTHER_RECEIPT'),{code:'DEVICE_REQUEST_UNKNOWN'});return {deviceId:id,requestId:request,state:'completed',result};}
  async invite(value){events.push({kind:'invite',value});return {invitation:'synthetic-invitation'};}
  async enroll(value){events.push({kind:'enroll',value});return {enrolled:true};}
  async revoke(id){events.push({kind:'revoke',deviceId:id});return {revoked:true};}
  async poll(id,deviceToken,session){events.push({kind:'poll',deviceId:id,session});return {id:'synthetic-job'};}
  validateCatalog(tools,capabilities){if(!Array.isArray(tools)||!Array.isArray(capabilities))throw Object.assign(Error('invalid'),{code:'DEVICE_CATALOG_INVALID'});}
  async rpc(action,value,endpoint){events.push({kind:'integration_rpc',action,value,endpoint});if(storeError)throw Object.assign(Error('PRIVATE_BACKEND_DETAIL'),storeError);return {version:1,integrationId:value.integrationId??value.allowedIssuers?.[0]?.id,organizationId:value.organizationId,enrollmentId:value.enrollmentId,phase:action==='revoke'?'revoked':action==='consume'?'consumed':'invited'};}
 }
 const sendOwner=(res,value)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(value));};
 const ownerMcp=()=>async(_req,res)=>{events.push({kind:'owner_mcp'});sendOwner(res,{ownerMcp:true});};
 const dependencies={
  'node:crypto':crypto,
  '../src/store.mjs':{ConnectionStore:Store},
  '../src/mcp.mjs':{connectionMcpHandler:ownerMcp},
  '../src/errors.mjs':{connectionFailure},
  '../src/bound-mcp.mjs':{boundMcpHandler:async()=>ownerMcp()},
  '../src/web-app.mjs':{handleWebApp:async(_req,res)=>{events.push({kind:'web'});sendOwner(res,{web:true});}},
  '../src/web-hub-store.mjs':{WebHubStore:Store},
  '../src/browser-mcp.mjs':{browserMcpHandler:ownerMcp},
  '../src/browser-entry.mjs':{serveBrowserEntry:async()=>false},
  '../src/workspace-auth.mjs':{WorkspaceAuth:class{}},
  '../src/mesh-recovery.mjs':{MeshControlTransport:class{},createMeshRecoveryService:()=>({}),parseMeshRecoveryConfig:()=>({}),overrideMeshRecoveryNode:x=>x},
  '../src/mesh-recovery-key.mjs':{issueMeshRecoveryKey:()=>{throw Error('Unexpected recovery');},meshRecoveryBootstrapSession:()=>''},
  '../src/mesh-recovery-rpc.mjs':{MeshRpcTransport:class{},createMeshRpcService:()=>({})},
  '../src/remote-control.mjs':{reconciledRemoteControlConfig:()=>({})},
  '../src/fleet-releases.mjs':{FleetReleases:class{},releaseConfigFromEnv:()=>({})},
  '../src/release-sign-prepare.mjs':{prepareCloudFleetRelease:()=>{throw Error('Unexpected signing');}},
  '../src/service-grants.mjs':grants,
  '../src/managed-enrollment.mjs':integrations,
 };
 let source=await fs.readFile(new URL('../api/index.mjs',import.meta.url),'utf8');
 source=source.replace(/^import\s+\{([^}]+)\}\s+from\s+'([^']+)';$/gm,(_all,names,specifier)=>{
  assert.ok(dependencies[specifier],`Uninjected dependency ${specifier}`);return `const {${names}}=__dependencies[${JSON.stringify(specifier)}];`;
 }).replace('export default async function handler','async function handler');
 const context={__dependencies:dependencies,process:{env:{PC_OWNER_TOKEN:ownerToken,PC_DB_TRANSPORT:'synthetic-transport',PC_SERVICE_GRANTS_JSON:typeof configuration==='string'?configuration:JSON.stringify(configuration),PC_INTEGRATION_GRANTS_JSON:typeof integrationConfiguration==='string'?integrationConfiguration:JSON.stringify(integrationConfiguration)}},
  URL,Buffer,AbortController,console:{error(){}},__handler:null};
 vm.createContext(context);new vm.Script(source+'\n__handler=handler;',{}).runInContext(context);
 const server=http.createServer((req,res)=>context.__handler(req,res));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const request=async(url,{method='GET',body,bearer=token}={})=>{
  const response=await fetch(`http://127.0.0.1:${server.address().port}${url}`,{method,headers:{...(bearer?{authorization:`Bearer ${bearer}`}:{}) ,...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json(),cache:response.headers.get('cache-control')};
 };
 return {events,request,receipts,devices,native};
}

test('valid grants select one token principal and reject malformed, ambiguous or unbounded scope',()=>{
 const grant=grants.authenticateServiceGrant(token,JSON.stringify(config()));
 assert.equal(grant.principal,hash(token));assert.equal(grant.devices[0].deviceId,deviceId);
 for(const mutate of [
  value=>{value.version=2;},value=>{value.grants[0].deviceIds=['*'];},value=>{value.grants.push(structuredClone(value.grants[0]));},
  value=>{value.grants[0].devices[0].tools.push(permission('shell.exec',{command:'anything'}));},
  value=>{value.grants[0].devices[0].tools[3].exactArgs.encoding='utf8';},
  value=>{value.grants[0].devices[0].tools[4].operationId='.*';},
  value=>{value.grants[0].devices[0].tools[4].exactArgs.overwrite=false;},
  value=>{value.grants[0].expiresAt='invalid';},
 ]){const value=config();mutate(value);assert.throws(()=>grants.parseServiceGrants(JSON.stringify(value)),{code:'SERVICE_GRANTS_INVALID'});}
 assert.throws(()=>grants.authenticateServiceGrant('pcs_v1_'+'u'.repeat(43),JSON.stringify(config())),{code:'SERVICE_AUTHENTICATION_REQUIRED'});
 const expired=config();expired.grants[0].expiresAt='2000-01-01T00:00:00Z';
 assert.throws(()=>grants.authenticateServiceGrant(token,JSON.stringify(expired)),{code:'SERVICE_GRANT_EXPIRED'});
});

test('service discovery returns only its exact computer and filters private metadata and other tools',async t=>{
 const f=await fixture(t),result=await f.request('/admin/devices');
 assert.equal(result.status,200);assert.equal(result.cache,'no-store');assert.equal(result.body.devices.length,1);
 assert.equal(result.body.devices[0].id,deviceId);assert.equal(result.body.devices[0].capabilities.includes('shell.exec'),false);
 assert.doesNotMatch(JSON.stringify(result.body),/DO_NOT_DISCLOSE|Other private computer/);
});

test('MCP capability discovery returns only approved native schemas without fallback or owner MCP access',async t=>{
 const f=await fixture(t),result=await f.request('/mcp/hub?path=hub',{method:'POST',body:capability()});
 assert.equal(result.status,200);const value=JSON.parse(result.body.result.content[0].text);
 assert.equal(value.device.id,deviceId);assert.equal(value.catalogSource,'DEVICE_ANNOUNCEMENT');assert.equal(value.tools.length,5);
 assert.ok(value.tools.every(tool=>tool.name!=='shell.exec'&&tool.name!=='ui.click'));assert.equal(f.events.some(event=>event.kind==='owner_mcp'),false);
 f.native.splice(0);const missing=await f.request('/mcp/hub',{method:'POST',body:capability()});
 assert.equal(missing.status,409);assert.equal(missing.body.error.code,'SERVICE_NATIVE_CATALOG_REQUIRED');
});

test('the exact bounded restoration dispatches once under the service principal and keeps native receipts',async t=>{
 const f=await fixture(t),result=await f.request('/admin/call',{method:'POST',body:call()});
 assert.equal(result.status,200);assert.equal(result.body.requestId,requestId);assert.equal(result.body.requestState,'completed');
 const dispatched=f.events.filter(event=>event.kind==='call');assert.equal(dispatched.length,1);assert.equal(dispatched[0].value.principal,hash(token));assert.deepEqual(dispatched[0].value.args,call().args);
 const receipt=await f.request('/admin/receipt',{method:'POST',body:{deviceId,requestId}});
 assert.equal(receipt.status,200);assert.equal(receipt.body.result.ok,true);
 assert.equal(f.events.find(event=>event.kind==='receipt').principal,hash(token));assert.equal(f.events.filter(event=>event.kind==='call').length,1);
});

test('wrong device, tool, path, content, overwrite, extra args, operation ID and principal cannot dispatch',async t=>{
 const f=await fixture(t);
 const invalid=[
  call({deviceId:otherDeviceId}),call({tool:'shell.exec',args:{command:'anything'}}),call({principal:hash(ownerToken)}),
  call({args:{...call().args,path:path+'/../other.json'}}),call({args:{...call().args,content:'different'}}),
  call({args:{...call().args,overwrite:false}}),call({args:{...call().args,append:true}}),
  call({args:{...call().args,operationId:'arbitrary'}}),call({args:{path,content,overwrite:true}}),
  call({requestId:'not-a-uuid'}),call({tool:'system.health',args:{refreshConnections:true}}),
  call({tool:'filesystem.read',args:{path,encoding:'utf8'}}),
 ];
 for(const body of invalid){const result=await f.request('/admin/call',{method:'POST',body});assert.equal(result.status,403);assert.equal(result.body.effectOutcome,'not_started');}
 assert.equal(f.events.some(event=>event.kind==='call'),false);
});

test('all approved diagnostic tool inputs dispatch with exact arguments and derived identity',async t=>{
 const f=await fixture(t);
 for(const permission of config().grants[0].devices[0].tools.filter(tool=>tool.name!=='filesystem.write')){
  const result=await f.request('/admin/call',{method:'POST',body:call({tool:permission.name,args:permission.exactArgs,principal:hash(token)})});
  assert.equal(result.status,200);
 }
 assert.equal(f.events.filter(event=>event.kind==='call').length,4);
 assert.ok(f.events.filter(event=>event.kind==='call').every(event=>event.value.principal===hash(token)));
});

test('service credentials cannot enroll, revoke, use owner MCP, browser, recovery or release administration',async t=>{
 const f=await fixture(t);
 for(const url of ['/enroll','/admin/invite','/admin/revoke','/admin/releases/publish','/admin/releases/prepare-sign','/app/api/session','/mcp','/mcp/browser',`/mcp/device/${deviceId}?tools=system.health`,`/devices/${deviceId}/announce`]){
  const result=await f.request(url,{method:'POST',body:{invitation:'synthetic-valid-invitation',deviceId}});assert.equal(result.status,403,url);
 }
 const poll=await f.request(`/devices/${deviceId}/poll?session=synthetic`);assert.equal(poll.status,403);
 assert.ok(!f.events.some(event=>['call','enroll','invite','revoke','owner_mcp','poll','web'].includes(event.kind)));
});

test('MCP method names and query presentation filters never expand service authorization',async t=>{
 const f=await fixture(t);
 for(const body of [
  capability({method:'initialize'}),capability({method:'tools/list'}),capability({params:{name:'devices.call',arguments:call()}}),
  capability({params:{name:'devices.capabilities',arguments:{deviceId:otherDeviceId}}}),capability({params:{name:'devices.capabilities',arguments:{deviceId,tools:'shell.exec'}}}),
 ])assert.equal((await f.request('/mcp/hub',{method:'POST',body})).status,403);
 for(const url of ['/admin/devices?tools=system.health','/admin/call?tools=filesystem.write','/mcp/hub?tools=system.health','/mcp/hub?path=device/'+otherDeviceId])assert.equal((await f.request(url,{method:url.includes('devices')?'GET':'POST',body:url.includes('devices')?undefined:capability()})).status,403);
 assert.equal(f.events.some(event=>['call','describe','owner_mcp'].includes(event.kind)),false);
});

test('expired, unknown and malformed service credentials cannot fall through to enrollment',async t=>{
 const expired=config();expired.grants[0].expiresAt='2000-01-01T00:00:00Z';const f=await fixture(t,{configuration:expired});
 for(const bearer of [token,'pcs_v1_'+'u'.repeat(43),'pcs_v1_incomplete']){
  const result=await f.request('/enroll',{method:'POST',bearer,body:{invitation:'synthetic-valid-invitation'}});assert.equal(result.status,401);
 }
 assert.equal(f.events.some(event=>event.kind==='enroll'),false);
});

test('grant expiration is checked again after reading a body and before dispatch',async()=>{
 const configuration=config(),end=Date.parse(configuration.grants[0].expiresAt);
 const grant=grants.authenticateServiceGrant(token,JSON.stringify(configuration),{now:end-1});let calls=0,clock=end-1;
 await assert.rejects(grants.handleServiceRequest({url:'/admin/call',method:'POST'},{grant,store:{call(){calls++;}},now:()=>clock,readJson:async()=>{clock=end;return call();},send(){}}),{code:'SERVICE_GRANT_EXPIRED'});
 assert.equal(calls,0);
});

test('receipt requests cannot choose another device or another principal',async t=>{
 const f=await fixture(t);
 f.receipts.set(`${hash(ownerToken)}:${deviceId}:${requestId}`,{private:'OWNER_ONLY'});
 const own=await f.request('/admin/receipt',{method:'POST',body:{deviceId,requestId}});assert.equal(own.status,400);assert.doesNotMatch(JSON.stringify(own),/OWNER_ONLY|PRIVATE_OTHER_RECEIPT/);
 for(const body of [{deviceId:otherDeviceId,requestId},{deviceId,requestId,principal:hash(ownerToken)}])assert.equal((await f.request('/admin/receipt',{method:'POST',body})).status,403);
 assert.equal(f.events.filter(event=>event.kind==='receipt').length,1);assert.equal(f.events.find(event=>event.kind==='receipt').principal,hash(token));
});

test('native Stop refusals remain refusals and a lost call is never retried by service auth',async t=>{
 const stopped=await fixture(t,{nativeResult:{error:{code:'KILL_SWITCH_ACTIVE'}}});
 const refusal=await stopped.request('/admin/call',{method:'POST',body:call()});assert.equal(refusal.body.error.code,'KILL_SWITCH_ACTIVE');assert.equal(stopped.events.filter(event=>event.kind==='call').length,1);
 const lost=await fixture(t,{storeError:{code:'CONNECTION_DATABASE_TIMEOUT',effectOutcome:'unknown'}});
 const result=await lost.request('/admin/call',{method:'POST',body:call()});assert.equal(result.status,400);assert.equal(result.body.effectOutcome,'unknown');assert.equal(result.body.requestId,requestId);assert.equal(lost.events.filter(event=>event.kind==='call').length,1);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_BACKEND_DETAIL/);
});

test('existing owner, device enrollment and unauthenticated liveness behavior remain intact',async t=>{
 const f=await fixture(t,{configuration:'malformed service-only configuration'});
 const health=await f.request('/health',{bearer:null});assert.equal(health.status,200);assert.equal(health.body.readiness,'not_checked');
 const devices=await f.request('/admin/devices',{bearer:ownerToken});assert.equal(devices.status,200);assert.equal(devices.body.devices.length,2);
 const invoked=await f.request('/admin/call',{method:'POST',bearer:ownerToken,body:call({tool:'shell.exec',args:{command:'synthetic test only'},principal:hash(ownerToken)})});assert.equal(invoked.status,200);
 const mcp=await f.request('/mcp/hub',{method:'POST',bearer:ownerToken,body:{}});assert.equal(mcp.body.ownerMcp,true);
 const enrolled=await f.request('/enroll',{method:'POST',bearer:null,body:{invitation:'synthetic-valid-invitation'}});assert.equal(enrolled.body.enrolled,true);
 const polled=await f.request(`/devices/${deviceId}/poll?session=synthetic`,{bearer:'synthetic-device-token'});assert.equal(polled.status,200);
 const service=await f.request('/admin/devices');assert.equal(service.status,503);assert.equal(service.body.error.code,'SERVICE_GRANTS_INVALID');
});

const integrationToken='pci_v1_'+'i'.repeat(43);
const integrationConfig=()=>({version:1,integrations:[{id:'kocre-http-test',tokenSha256:hash(integrationToken),expiresAt:'2099-01-01T00:00:00.000Z',policies:['kocre-health-diagnostics-v1']}]});
const enrollmentContext={organizationId:'a9ebc7f9-45b4-4d6d-9b78-8b38b4557bc5',enrollmentId:'5dc2d5b2-ef94-49b7-8509-929152a57bd6'};
test('actual HTTP integration entrypoint routes exact issue context and denies owner/public routes',async t=>{
 const f=await fixture(t,{integrationConfiguration:integrationConfig()}),body={requestId,...enrollmentContext,invitationHash:hash('synthetic managed invite'),label:'QA computer',platform:'win32',expiresAt:Date.now()+60000};
 const r=await f.request('/integrations/enrollments/issue',{method:'POST',bearer:integrationToken,body});assert.equal(r.status,200);assert.equal(r.cache,'no-store');
 assert.equal(f.events.find(e=>e.kind==='integration_rpc').endpoint,'pc_integration_dispatch');
 assert.equal(f.events.find(e=>e.kind==='integration_rpc').value.organizationId,body.organizationId);
 for(const url of ['/admin/invite','/admin/call','/admin/revoke','/mcp/hub','/enroll','/enroll/managed'])assert.equal((await f.request(url,{method:'POST',bearer:integrationToken,body})).status,403,url);
 assert.equal((await f.request('/integrations/enrollments/status',{method:'POST',body:enrollmentContext})).status,403,'static pcs_v1 cannot become an integration issuer');
 assert.ok(!f.events.some(e=>['invite','enroll','call','revoke','owner_mcp'].includes(e.kind)));
});
test('invalid integration credentials never fall through to public enrollment',async t=>{
 const expired=integrationConfig();expired.integrations[0].expiresAt='2000-01-01T00:00:00.000Z';const f=await fixture(t,{integrationConfiguration:expired});
 for(const bearer of [integrationToken,'pci_v1_short','pci_v1_'+'u'.repeat(43)])assert.equal((await f.request('/enroll',{method:'POST',bearer,body:{invitation:'synthetic managed invite'}})).status,401);
 assert.ok(!f.events.some(e=>e.kind==='enroll'||e.kind==='integration_rpc'));
});
test('actual HTTP protocol2 consume hashes handoff and never forwards raw invitation or a new secret',async t=>{
 const f=await fixture(t,{integrationConfiguration:integrationConfig()}),invitation='h'.repeat(43);
 const body={protocolVersion:2,invitation,...enrollmentContext,attemptId:requestId,deviceId,tokenHash:hash('saved-local-device-secret'),platform:'win32',hostname:'QA',capabilities:['system.health','system.info'],tools:[]};
 const r=await f.request('/enroll/managed',{method:'POST',bearer:null,body});assert.equal(r.status,200);
 const event=f.events.find(e=>e.kind==='integration_rpc');assert.equal(event.action,'consume');assert.equal(event.value.invitationHash,hash(invitation));assert.equal(event.value.tokenHash,body.tokenHash);
 assert.ok(!JSON.stringify(event).includes(invitation));assert.ok(!Object.hasOwn(r.body,'token'));assert.ok(!f.events.some(e=>e.kind==='enroll'));
});
test('actual HTTP ambiguous managed write returns503 and exact request identity without backend detail',async t=>{
 const f=await fixture(t,{integrationConfiguration:integrationConfig(),storeError:{code:'CONNECTION_DATABASE_TIMEOUT'}});
 const r=await f.request('/integrations/enrollments/revoke',{method:'POST',bearer:integrationToken,body:{requestId,...enrollmentContext}});
 assert.equal(r.status,503);assert.equal(r.body.effectOutcome,'unknown');assert.equal(r.body.requestId,requestId);assert.ok(!JSON.stringify(r).includes('PRIVATE_BACKEND_DETAIL'));
});
