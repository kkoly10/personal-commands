import {createHash,timingSafeEqual} from 'node:crypto';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const bearer=/^pci_v1_[A-Za-z0-9_-]{43}$/;
const invitationPattern=/^[A-Za-z0-9_-]{43}$/;
const policy='kocre-health-diagnostics-v1';
const diagnostics=new Set(['system.health','system.info']);
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const keys=(value,required,optional=[])=>object(value)&&required.every(key=>Object.hasOwn(value,key))&&Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const digest=value=>createHash('sha256').update(value).digest('hex');
const stamp=value=>Number.isSafeInteger(value)&&value>0;
export class IntegrationError extends Error {
 constructor(code,status=403,effectOutcome='not_started'){super(code);this.name='IntegrationError';this.code=code;this.status=status;this.effectOutcome=effectOutcome;}
}
const deny=(code='INTEGRATION_SCOPE_DENIED',status=403)=>{throw new IntegrationError(code,status);};
const current=(integration,now=Date.now())=>{if(Date.parse(integration.expiresAt)<=now)deny('INTEGRATION_AUTHENTICATION_REQUIRED',401);};
export const isIntegrationCredential=token=>typeof token==='string'&&token.startsWith('pci_v1_');
export function parseIntegrationGrants(raw){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>65536)deny('INTEGRATION_CONFIG_INVALID',503);
 let config;try{config=JSON.parse(raw);}catch{deny('INTEGRATION_CONFIG_INVALID',503);}
 if(!keys(config,['version','integrations'])||config.version!==1||!Array.isArray(config.integrations)||config.integrations.length>16)deny('INTEGRATION_CONFIG_INVALID',503);
 const ids=new Set(),hashes=new Set();
 for(const integration of config.integrations){
  if(!keys(integration,['id','tokenSha256','expiresAt','policies'])||typeof integration.id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(integration.id)||
   !hex.test(integration.tokenSha256??'')||typeof integration.expiresAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(integration.expiresAt)||!Number.isFinite(Date.parse(integration.expiresAt))||
   !Array.isArray(integration.policies)||integration.policies.length!==1||integration.policies[0]!==policy||ids.has(integration.id)||hashes.has(integration.tokenSha256))deny('INTEGRATION_CONFIG_INVALID',503);
  ids.add(integration.id);hashes.add(integration.tokenSha256);
 }
 return config.integrations;
}
export function authenticateIntegration(token,raw,{now=Date.now()}={}){
 if(!bearer.test(token??''))deny('INTEGRATION_AUTHENTICATION_REQUIRED',401);
 if(!raw)deny('INTEGRATION_AUTHENTICATION_REQUIRED',401);
 const hashed=Buffer.from(digest(token),'hex');
 const integration=parseIntegrationGrants(raw).find(value=>timingSafeEqual(hashed,Buffer.from(value.tokenSha256,'hex')));
 if(!integration)deny('INTEGRATION_AUTHENTICATION_REQUIRED',401);current(integration,now);return integration;
}
export function integrationPrincipal(integrationId,organizationId,enrollmentId){return digest(JSON.stringify(['pc-managed-enrollment-v1',integrationId,organizationId,enrollmentId]));}
function context(body){if(!uuid.test(body.organizationId??'')||!uuid.test(body.enrollmentId??''))deny('INTEGRATION_INPUT_INVALID',400);}
function deviceContext(body){context(body);if(!uuid.test(body.deviceId??''))deny('INTEGRATION_INPUT_INVALID',400);}
function requestContext(body){context(body);if(!uuid.test(body.requestId??''))deny('INTEGRATION_INPUT_INVALID',400);}
function routingQuery(url,pathname){
 const query=new URL(url,'https://connection.invalid').searchParams;
 const capture=pathname.startsWith('/integrations/')?pathname.slice('/integrations/'.length):pathname==='/enroll/managed'?'managed':null;
 if([...query.keys()].some(key=>key!=='path')||query.getAll('path').length>1||query.has('path')&&query.get('path')!==capture)deny();
}
function input(body,required,optional=[]){if(!keys(body,required,optional))deny('INTEGRATION_INPUT_INVALID',400);}
const errorStatuses={INTEGRATION_INPUT_INVALID:400,INTEGRATION_SCOPE_DENIED:403,INTEGRATION_ENROLLMENT_UNKNOWN:404,
 INTEGRATION_REQUEST_CONFLICT:409,INTEGRATION_ENROLLMENT_CONFLICT:409,INTEGRATION_ENROLLMENT_REVOKED:409,
 INTEGRATION_REVISION_CONFLICT:409,INTEGRATION_GRANT_REQUIRED:403,INTEGRATION_GRANT_EXPIRED:403,
 INTEGRATION_INVITATION_MISMATCH:409,INTEGRATION_INVITATION_INVALID:403,INTEGRATION_CONSUME_CONFLICT:409,
 INTEGRATION_DEVICE_EXISTS:409,INTEGRATION_AUTHENTICATION_REQUIRED:401,INTEGRATION_NATIVE_CATALOG_REQUIRED:409};
async function rpc(store,action,body){
 try{return await store.rpc(action,body,'pc_integration_dispatch');}
 catch(error){
  if(errorStatuses[error?.code])throw new IntegrationError(error.code,errorStatuses[error.code]);
  if(['CONNECTION_DATABASE_TIMEOUT','CONNECTION_DATABASE_UNAVAILABLE'].includes(error?.code)){
   const failure=new IntegrationError(error.code,503,['issue','grant','revoke','consume','submit'].includes(action)?'unknown':'not_started');
   if(body.requestId??body.id)failure.requestId=body.requestId??body.id;if(body.deviceId)failure.deviceId=body.deviceId;throw failure;
  }
  throw error;
 }
}
function authorizedBody(integration,body){return {...body,integrationId:integration.id,authorityExpiresAt:Date.parse(integration.expiresAt),allowedPolicies:integration.policies};}
async function authorizedRpc(store,integration,action,body){current(integration);return rpc(store,action,authorizedBody(integration,body));}

// This surface cannot adopt an existing owner endpoint, issue owner credentials,
// change native permissions, or grant arbitrary commands. A fixed diagnostic
// policy is bound to the endpoint created by this enrollment's invitation.
export async function handleIntegrationRequest(req,{store,integration,readJson,send}){
 const pathname=new URL(req.url,'https://connection.invalid').pathname;routingQuery(req.url,pathname);current(integration);
 if(req.method!=='POST')deny();
 const body=await readJson(req,65536);current(integration);
 if(pathname==='/integrations/enrollments/issue'){
  input(body,['requestId','organizationId','enrollmentId','invitationHash','label','platform','expiresAt']);requestContext(body);
  if(!hex.test(body.invitationHash??'')||typeof body.label!=='string'||!body.label.trim()||body.label.length>80||!['win32','darwin'].includes(body.platform)||!stamp(body.expiresAt))deny('INTEGRATION_INPUT_INVALID',400);
  return send(200,await authorizedRpc(store,integration,'issue',body));
 }
 if(pathname==='/integrations/enrollments/status'){
  input(body,['organizationId','enrollmentId'],['invitationHash']);context(body);
  if(body.invitationHash!==undefined&&!hex.test(body.invitationHash))deny('INTEGRATION_INPUT_INVALID',400);
  return send(200,await authorizedRpc(store,integration,'status',body));
 }
 if(pathname==='/integrations/enrollments/grant'){
  input(body,['requestId','organizationId','enrollmentId','deviceId','policyId','expiresAt','expectedRevision']);requestContext(body);deviceContext(body);
  if(body.policyId!==policy||!integration.policies.includes(body.policyId)||!stamp(body.expiresAt)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0)deny('INTEGRATION_INPUT_INVALID',400);
  return send(200,await authorizedRpc(store,integration,'grant',body));
 }
 if(pathname==='/integrations/enrollments/revoke'){
  input(body,['requestId','organizationId','enrollmentId']);requestContext(body);
  return send(200,await authorizedRpc(store,integration,'revoke',body));
 }
 if(pathname==='/integrations/capabilities'){
  input(body,['organizationId','enrollmentId','deviceId']);deviceContext(body);
  const result=await authorizedRpc(store,integration,'capabilities',body),native=result.tools;
  if(!Array.isArray(native)||!native.length||native.length>200||Buffer.byteLength(JSON.stringify(native))>512000||
   native.some(tool=>!object(tool)||typeof tool.name!=='string'||typeof tool.description!=='string'||!object(tool.inputSchema))||new Set(native.map(tool=>tool.name)).size!==native.length)deny('INTEGRATION_NATIVE_CATALOG_REQUIRED',409);
  const tools=native.filter(tool=>diagnostics.has(tool.name)).map(tool=>({name:tool.name,description:tool.description,inputSchema:tool.inputSchema,...(tool.annotations?{annotations:tool.annotations}:{})}));
  if(tools.length!==2)deny('INTEGRATION_NATIVE_CATALOG_REQUIRED',409);
  current(integration);
  return send(200,{device:result.device,tools,catalogSource:'DEVICE_ANNOUNCEMENT',catalogSha256:digest(JSON.stringify(tools)),
   serviceScope:{grantId:'kocre:'+integration.id+':'+body.enrollmentId,expiresAt:new Date(Math.min(result.grant.expiresAt,Date.parse(integration.expiresAt))).toISOString(),deviceId:body.deviceId,
    toolNames:tools.map(tool=>tool.name),organizationId:body.organizationId,enrollmentId:body.enrollmentId,policyId:result.grant.policyId,revision:result.grant.revision}});
 }
 if(pathname==='/integrations/receipt'){
  input(body,['organizationId','enrollmentId','deviceId','requestId']);deviceContext(body);requestContext(body);
  return send(200,await authorizedRpc(store,integration,'result',{...body,id:body.requestId}));
 }
 if(pathname==='/integrations/call'){
  input(body,['organizationId','enrollmentId','deviceId','requestId','tool','args']);deviceContext(body);requestContext(body);
  if(!diagnostics.has(body.tool)||!keys(body.args,[]))deny();
  // Reuse the actual queue, durable receipt and no-blind-retry implementation.
  // Its submit is authorized inside the same SQL transaction as enqueueing.
  const scoped=Object.create(store);
  scoped.rpc=(action,value={},endpoint='pc_connection_dispatch')=>{
   if(endpoint!=='pc_connection_dispatch'||!['submit','result'].includes(action))deny();
   return authorizedRpc(store,integration,action,{...value,organizationId:body.organizationId,enrollmentId:body.enrollmentId,deviceId:body.deviceId});
  };
  return send(200,await scoped.call({deviceId:body.deviceId,requestId:body.requestId,tool:body.tool,args:body.args,
   principal:integrationPrincipal(integration.id,body.organizationId,body.enrollmentId)}));
 }
 deny();
}

export async function handleManagedConsume(req,{store,rawIntegrations,readJson,send}){
 const pathname=new URL(req.url,'https://connection.invalid').pathname;routingQuery(req.url,pathname);
 if(pathname!=='/enroll/managed'||req.method!=='POST')deny();
 const body=await readJson(req,600000);
 input(body,['protocolVersion','invitation','organizationId','enrollmentId','attemptId','deviceId','tokenHash','platform','hostname','capabilities','tools']);deviceContext(body);
 if(body.protocolVersion!==2||!invitationPattern.test(body.invitation??'')||!uuid.test(body.attemptId??'')||!hex.test(body.tokenHash??'')||
  !['win32','darwin'].includes(body.platform)||typeof body.hostname!=='string'||!body.hostname.trim()||body.hostname.length>120)deny('INTEGRATION_INPUT_INVALID',400);
 try{store.validateCatalog(body.tools,body.capabilities);}catch{deny('INTEGRATION_INPUT_INVALID',400);}
 if(new Set(body.capabilities).size!==body.capabilities.length||new Set(body.tools.map(tool=>tool.name)).size!==body.tools.length)deny('INTEGRATION_INPUT_INVALID',400);
 const {invitation,...value}=body;
 const allowedIssuers=parseIntegrationGrants(rawIntegrations).filter(integration=>Date.parse(integration.expiresAt)>Date.now())
  .map(integration=>({id:integration.id,expiresAt:Date.parse(integration.expiresAt)}));
 return send(200,await rpc(store,'consume',{...value,invitationHash:digest(invitation),allowedIssuers}));
}
export function integrationFailure(error){return {error:{code:error.code,message:error.code},effectOutcome:error.effectOutcome??'not_started',
 ...(error.requestId?{requestId:error.requestId}:{}),...(error.deviceId?{deviceId:error.deviceId}:{})};}
