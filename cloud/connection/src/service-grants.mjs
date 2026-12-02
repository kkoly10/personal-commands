import {createHash,timingSafeEqual} from 'node:crypto';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const tokenPattern=/^pcs_v1_[A-Za-z0-9_-]{43}$/;
const restoreOperation=/^kocre-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}-managed-file-restore-v1$/;
const names=new Set(['system.health','system.info','filesystem.info','filesystem.read','filesystem.write']);
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const keys=(value,required,optional=[])=>object(value)&&required.every(key=>Object.hasOwn(value,key))&&Object.keys(value).every(key=>required.includes(key)||optional.includes(key));
const sha256=value=>createHash('sha256').update(value).digest('hex');

export class ServiceScopeError extends Error {
 constructor(code,status=403){super(code);this.name='ServiceScopeError';this.code=code;this.status=status;this.effectOutcome='not_started';}
}
const deny=(code='SERVICE_SCOPE_DENIED',status=403)=>{throw new ServiceScopeError(code,status);};
export function serviceScopeFailure(error){return {error:{code:error.code,message:error.code},effectOutcome:'not_started'};}

// A separate credential namespace prevents an expired, unknown or malformed
// service credential from falling through to public enrollment or web routes.
// The existing owner credential is checked first by the entrypoint.
export function isServiceCredential(token){return typeof token==='string'&&token.startsWith('pcs_v1_');}

function validPath(path){
 if(typeof path!=='string'||path.length>4096||/[\u0000-\u001f\u007f]/.test(path)||!(/^(?:\/|[A-Za-z]:[\\/])/.test(path)))return false;
 return !path.split(/[\\/]/).some(segment=>segment==='.'||segment==='..');
}
function validatePermission(permission){
 if(!keys(permission,['name','exactArgs'],['operationId'])||!names.has(permission.name)||!object(permission.exactArgs))deny('SERVICE_GRANTS_INVALID',503);
 const args=permission.exactArgs;
 if(permission.name==='system.health'||permission.name==='system.info'){
  if(!keys(args,[])||permission.operationId!==undefined)deny('SERVICE_GRANTS_INVALID',503);
 }else if(permission.name==='filesystem.info'){
  if(!keys(args,['path'])||!validPath(args.path)||permission.operationId!==undefined)deny('SERVICE_GRANTS_INVALID',503);
 }else if(permission.name==='filesystem.read'){
  if(!keys(args,['path','encoding'])||!validPath(args.path)||args.encoding!=='base64'||permission.operationId!==undefined)deny('SERVICE_GRANTS_INVALID',503);
 }else{
  if(!keys(args,['path','content','overwrite'])||!validPath(args.path)||typeof args.content!=='string'||args.content.includes('\u0000')||
   Buffer.byteLength(args.content)<1||Buffer.byteLength(args.content)>8192||args.overwrite!==true||permission.operationId!=='kocre-managed-file-restore-v1')deny('SERVICE_GRANTS_INVALID',503);
 }
}

export function parseServiceGrants(raw){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>131072)deny('SERVICE_GRANTS_INVALID',503);
 let config;try{config=JSON.parse(raw);}catch{deny('SERVICE_GRANTS_INVALID',503);}
 if(!keys(config,['version','grants'])||config.version!==1||!Array.isArray(config.grants)||config.grants.length>16)deny('SERVICE_GRANTS_INVALID',503);
 const ids=new Set(),hashes=new Set();
 for(const grant of config.grants){
  if(!keys(grant,['id','tokenSha256','expiresAt','devices'])||typeof grant.id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(grant.id)||
   !hex.test(grant.tokenSha256??'')||typeof grant.expiresAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(grant.expiresAt)||!Number.isFinite(Date.parse(grant.expiresAt))||
   !Array.isArray(grant.devices)||!grant.devices.length||grant.devices.length>16||ids.has(grant.id)||hashes.has(grant.tokenSha256))deny('SERVICE_GRANTS_INVALID',503);
  ids.add(grant.id);hashes.add(grant.tokenSha256);
  const devices=new Set();
  for(const device of grant.devices){
   if(!keys(device,['deviceId','tools'])||!uuid.test(device.deviceId??'')||devices.has(device.deviceId)||!Array.isArray(device.tools)||!device.tools.length||device.tools.length>5)deny('SERVICE_GRANTS_INVALID',503);
   devices.add(device.deviceId);const tools=new Set();
   for(const permission of device.tools){validatePermission(permission);if(tools.has(permission.name))deny('SERVICE_GRANTS_INVALID',503);tools.add(permission.name);}
  }
 }
 return config.grants;
}

function current(grant,now){if(!Number.isFinite(now)||Date.parse(grant.expiresAt)<=now)deny('SERVICE_GRANT_EXPIRED',401);}
export function authenticateServiceGrant(token,raw,{now=Date.now()}={}){
 if(!tokenPattern.test(token??''))deny('SERVICE_AUTHENTICATION_REQUIRED',401);
 if(!raw)deny('SERVICE_AUTHENTICATION_REQUIRED',401);
 const principal=sha256(token),digest=Buffer.from(principal,'hex');
 const grant=parseServiceGrants(raw).find(candidate=>timingSafeEqual(digest,Buffer.from(candidate.tokenSha256,'hex')));
 if(!grant)deny('SERVICE_AUTHENTICATION_REQUIRED',401);
 current(grant,now);
 return {...grant,principal};
}

function deviceScope(grant,deviceId,now){
 current(grant,now);
 if(!uuid.test(deviceId??''))deny();
 const device=grant.devices.find(entry=>entry.deviceId===deviceId);
 if(!device)deny();return device;
}
function exactArguments(actual,permission){
 const expected=permission.exactArgs;
 const required=Object.keys(expected),optional=permission.operationId?['operationId']:[];
 return keys(actual,required,optional)&&required.every(key=>actual[key]===expected[key])&&
  (permission.operationId?restoreOperation.test(actual.operationId??''):true);
}
export function authorizeServiceCall(grant,body,{now=Date.now()}={}){
 if(!keys(body,['deviceId','requestId','tool','args'],['principal'])||!uuid.test(body.requestId??''))deny();
 const device=deviceScope(grant,body.deviceId,now),permission=device.tools.find(entry=>entry.name===body.tool);
 if(!permission||!exactArguments(body.args,permission)||Object.hasOwn(body,'principal')&&body.principal!==grant.principal)deny();
 return {deviceId:body.deviceId,requestId:body.requestId,tool:body.tool,args:body.args,principal:grant.principal};
}

function routingQuery(url,pathname){
 // Vercel rewrite captures are metadata. Tool filters never grant authority.
 const query=new URL(url,'https://connection.invalid').searchParams;
 const capture=pathname.startsWith('/admin/')?pathname.slice('/admin/'.length):pathname==='/mcp/hub'?'hub':null;
 if([...query.keys()].some(key=>key!=='path')||query.getAll('path').length>1||query.has('path')&&query.get('path')!==capture)deny();
}
function publicDevice(device,scope){
 const allowed=new Set(scope.tools.map(tool=>tool.name));
 return {id:device.id,label:device.label,platform:device.platform,status:device.status,lastSeen:device.lastSeen,
  capabilities:(Array.isArray(device.capabilities)?device.capabilities:[]).filter(name=>allowed.has(name))};
}
async function deviceList(store,grant){
 const devices=await store.list();
 if(!Array.isArray(devices))throw Object.assign(Error('CONNECTION_DATABASE_UNAVAILABLE'),{code:'CONNECTION_DATABASE_UNAVAILABLE'});
 return devices.filter(device=>device&&device.status!=='revoked'&&grant.devices.some(scope=>scope.deviceId===device.id));
}

// This is the one bounded service surface. It does not call the general owner
// MCP server, enrollment, web app, recovery, fleet signing or administration.
export async function handleServiceRequest(req,{store,grant,readJson,send,now=Date.now}){
 const pathname=new URL(req.url,'https://connection.invalid').pathname;
 routingQuery(req.url,pathname);current(grant,now());
 if(pathname==='/admin/devices'&&req.method==='GET'){
  const devices=await deviceList(store,grant);current(grant,now());
  return send(200,{devices:devices.map(device=>publicDevice(device,grant.devices.find(scope=>scope.deviceId===device.id)))});
 }
 if(pathname==='/admin/call'&&req.method==='POST'){
  const call=authorizeServiceCall(grant,await readJson(req,65536),{now:now()});
  // Preserve ConnectionStore's original identity, durable receipt and no-retry
  // behavior. The endpoint still applies native Full/Stop/Private policy.
  return send(200,await store.call(call));
 }
 if(pathname==='/admin/receipt'&&req.method==='POST'){
  const body=await readJson(req,4096);
  if(!keys(body,['deviceId','requestId'])||!uuid.test(body.requestId??''))deny();
  deviceScope(grant,body.deviceId,now());
  return send(200,await store.receipt(body.deviceId,body.requestId,grant.principal));
 }
 if(pathname==='/mcp/hub'&&req.method==='POST'){
  const body=await readJson(req,4096);
  if(!keys(body,['jsonrpc','id','method','params'])||body.jsonrpc!=='2.0'||body.method!=='tools/call'||
   !(typeof body.id==='string'&&body.id.length>0&&body.id.length<=128||Number.isSafeInteger(body.id))||
   !keys(body.params,['name','arguments'])||body.params.name!=='devices.capabilities'||!keys(body.params.arguments,['deviceId']))deny();
  const scope=deviceScope(grant,body.params.arguments.deviceId,now());
  const device=(await deviceList(store,grant)).find(device=>device.id===scope.deviceId);
  if(!device)deny();
  const native=await store.describe(scope.deviceId);
  if(!Array.isArray(native)||!native.length||native.length>200||Buffer.byteLength(JSON.stringify(native))>512000||
   native.some(tool=>!object(tool)||typeof tool.name!=='string'||typeof tool.description!=='string'||!object(tool.inputSchema))||new Set(native.map(tool=>tool.name)).size!==native.length)deny('SERVICE_NATIVE_CATALOG_REQUIRED',409);
  const allowed=new Set(scope.tools.map(tool=>tool.name));
  const tools=native.filter(tool=>allowed.has(tool.name)).map(tool=>({name:tool.name,description:tool.description,inputSchema:tool.inputSchema,...(tool.annotations?{annotations:tool.annotations}:{})}));
  current(grant,now());
  const value={device:publicDevice(device,scope),tools,catalogSource:'DEVICE_ANNOUNCEMENT',catalogSha256:sha256(JSON.stringify(tools)),
   serviceScope:{grantId:grant.id,expiresAt:grant.expiresAt,deviceId:scope.deviceId,toolNames:tools.map(tool=>tool.name)}};
  return send(200,{jsonrpc:'2.0',id:body.id,result:{content:[{type:'text',text:JSON.stringify(value)}]}});
 }
 deny();
}
