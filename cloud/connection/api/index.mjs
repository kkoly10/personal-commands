import {createHash,timingSafeEqual} from 'node:crypto';
import {ConnectionStore} from '../src/store.mjs';
import {connectionMcpHandler} from '../src/mcp.mjs';
import {connectionFailure} from '../src/errors.mjs';
import {boundMcpHandler} from '../src/bound-mcp.mjs';
import {handleWebApp} from '../src/web-app.mjs';
import {WebHubStore} from '../src/web-hub-store.mjs';
import {browserMcpHandler} from '../src/browser-mcp.mjs';
import {serveBrowserEntry} from '../src/browser-entry.mjs';
import {WorkspaceAuth} from '../src/workspace-auth.mjs';
import {MeshControlTransport,createMeshRecoveryService,parseMeshRecoveryConfig,overrideMeshRecoveryNode} from '../src/mesh-recovery.mjs';
import {issueMeshRecoveryKey,meshRecoveryBootstrapSession} from '../src/mesh-recovery-key.mjs';
import {MeshRpcTransport,createMeshRpcService} from '../src/mesh-recovery-rpc.mjs';
import {reconciledRemoteControlConfig} from '../src/remote-control.mjs';
import {FleetReleases,releaseConfigFromEnv} from '../src/fleet-releases.mjs';
import {prepareCloudFleetRelease} from '../src/release-sign-prepare.mjs';
import {isServiceCredential,authenticateServiceGrant,handleServiceRequest,ServiceScopeError,serviceScopeFailure} from '../src/service-grants.mjs';
import {isIntegrationCredential,authenticateIntegration,handleIntegrationRequest,handleManagedConsume,IntegrationError,integrationFailure} from '../src/managed-enrollment.mjs';
const hash=x=>createHash('sha256').update(String(x)).digest();
let store,mcp,hubMcp,browserMcp,webHubStore,workspaceAuth,meshRecovery,fleetReleases;
function fleet(){return fleetReleases??=new FleetReleases({store,accountId:createHash('sha256').update(process.env.PC_OWNER_TOKEN).digest('hex'),...releaseConfigFromEnv()});}
function meshRecoveryForMcp(){
 if(!process.env.PC_MESH_RECOVERY_CONFIG)return null;
 const config=overrideMeshRecoveryNode(parseMeshRecoveryConfig(process.env.PC_MESH_RECOVERY_CONFIG),process.env.PC_MESH_RECOVERY_NODE_OVERRIDE);
 const diagnostic=process.env.PC_MESH_RECOVERY_USER&&process.env.PC_MESH_RECOVERY_PASSWORD;
 const relay=process.env.PC_MESH_RECOVERY_RELAY_USER&&process.env.PC_MESH_RECOVERY_RELAY_PASSWORD&&process.env.PC_MESH_RECOVERY_SECRET;
 if(!diagnostic&&!relay)return null;
 if(!meshRecovery){
  const transport=port=>new MeshRpcTransport({origin:config.origin,username:process.env.PC_MESH_RECOVERY_RELAY_USER,password:process.env.PC_MESH_RECOVERY_RELAY_PASSWORD,port});
  const ordinary=relay?createMeshRpcService({config,master:process.env.PC_MESH_RECOVERY_SECRET,transport:transport(48790)}):null;
  const kvm=relay?createMeshRpcService({config,master:process.env.PC_MESH_RECOVERY_SECRET,transport:transport(48791)}):null;
  meshRecovery={...(diagnostic?createMeshRecoveryService({config,transport:new MeshControlTransport({origin:config.origin,username:process.env.PC_MESH_RECOVERY_USER,password:process.env.PC_MESH_RECOVERY_PASSWORD})}):{}),
   ...(ordinary?{call:ordinary.call,kvmCall:kvm.call}:{})};
 }
 return meshRecovery;
}
function remoteControlConfigForWeb(){
 return reconciledRemoteControlConfig(process.env.PC_REMOTE_CONTROL_CONFIG,process.env.PC_MESH_RECOVERY_CONFIG,process.env.PC_MESH_RECOVERY_NODE_OVERRIDE);
}
function authForWeb(){
 if(!process.env.PC_AUTH_SUPABASE_URL&&!process.env.PC_AUTH_SUPABASE_KEY)return undefined;
 workspaceAuth??=new WorkspaceAuth({url:process.env.PC_AUTH_SUPABASE_URL,key:process.env.PC_AUTH_SUPABASE_KEY,ownerToken:process.env.PC_OWNER_TOKEN,hubUrl:new URL(process.env.PC_PUBLIC_URL??process.env.PC_WEB_UPSTREAM_URL??'https://personal-commands-connection.vercel.app').origin});
 return workspaceAuth;
}
async function json(req,max=3*1024*1024){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))throw Object.assign(Error('JSON required'),{code:'JSON_REQUIRED'});
 if(req.body&&typeof req.body==='object'){if(Buffer.byteLength(JSON.stringify(req.body))>max)throw Object.assign(Error('Payload too large'),{code:'CONNECTION_PAYLOAD_TOO_LARGE'});return req.body;}
 let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>max)throw Object.assign(Error('Payload too large'),{code:'CONNECTION_PAYLOAD_TOO_LARGE'});chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export default async function handler(req,res){
 const send=(status,value)=>{if(res.headersSent||res.destroyed)return;const data=JSON.stringify(value);if(Buffer.byteLength(data)>4*1024*1024){res.writeHead(413,{'content-type':'application/json'});res.end(JSON.stringify({error:{code:'CONNECTION_OUTPUT_TOO_LARGE'}}));return;}res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(data);};
 const pathname=new URL(req.url,'https://connection.invalid').pathname;
 try{
  const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  const owner=!!token&&!!process.env.PC_OWNER_TOKEN&&timingSafeEqual(hash(token),hash(process.env.PC_OWNER_TOKEN));
  if(!owner&&isIntegrationCredential(token)){
   const integration=authenticateIntegration(token,process.env.PC_INTEGRATION_GRANTS_JSON);
   if(!process.env.PC_DB_TRANSPORT)throw Object.assign(Error('Configuration incomplete'),{code:'CONNECTION_NOT_CONFIGURED'});
   store??=new ConnectionStore({url:process.env.PC_SUPABASE_URL,key:process.env.PC_SUPABASE_KEY,transport:process.env.PC_DB_TRANSPORT,adminTicketPrivateKey:process.env.PC_ADMIN_TICKET_PRIVATE_KEY??null});
   return await handleIntegrationRequest(req,{store,integration,readJson:json,send});
  }
  if(!owner&&isServiceCredential(token)){
   const grant=authenticateServiceGrant(token,process.env.PC_SERVICE_GRANTS_JSON);
   if(!process.env.PC_DB_TRANSPORT)throw Object.assign(Error('Configuration incomplete'),{code:'CONNECTION_NOT_CONFIGURED'});
   store??=new ConnectionStore({url:process.env.PC_SUPABASE_URL,key:process.env.PC_SUPABASE_KEY,transport:process.env.PC_DB_TRANSPORT,adminTicketPrivateKey:process.env.PC_ADMIN_TICKET_PRIVATE_KEY??null});
   return await handleServiceRequest(req,{store,grant,readJson:json,send});
  }
  // Keep public liveness cheap; it must not imply that persistence or devices
  // are reachable. Readiness uses the existing owner credential below.
  if(pathname==='/health')return send(200,{service:'Personal Commands Connection',protocolVersion:1,liveness:'alive',readiness:'not_checked'});
  if(await serveBrowserEntry(req,res,{relayUrl:process.env.PC_BROWSER_RELAY_URL}))return;
  if(pathname.startsWith('/app/api/')&&process.env.PC_WEB_UPSTREAM_URL){
   if(!process.env.PC_OWNER_TOKEN)throw Object.assign(Error('Configuration incomplete'),{code:'CONNECTION_NOT_CONFIGURED'});
   webHubStore??=new WebHubStore({url:process.env.PC_WEB_UPSTREAM_URL,ownerToken:process.env.PC_OWNER_TOKEN});
   return await handleWebApp(req,res,{store:webHubStore,ownerToken:process.env.PC_OWNER_TOKEN,publicUrl:process.env.PC_PUBLIC_URL??process.env.PC_WEB_UPSTREAM_URL,webOrigin:process.env.PC_WEB_ORIGIN,origin:'https://'+req.headers.host,auth:authForWeb(),remoteControlConfig:remoteControlConfigForWeb()});
  }
  if(!process.env.PC_DB_TRANSPORT||!process.env.PC_OWNER_TOKEN)throw Object.assign(Error('Configuration incomplete'),{code:'CONNECTION_NOT_CONFIGURED'});
  store??=new ConnectionStore({url:process.env.PC_SUPABASE_URL,key:process.env.PC_SUPABASE_KEY,transport:process.env.PC_DB_TRANSPORT,adminTicketPrivateKey:process.env.PC_ADMIN_TICKET_PRIVATE_KEY??null});
  if(pathname.startsWith('/app/api/'))return await handleWebApp(req,res,{store,ownerToken:process.env.PC_OWNER_TOKEN,publicUrl:process.env.PC_PUBLIC_URL??'https://personal-commands-connection.vercel.app',webOrigin:process.env.PC_WEB_ORIGIN,origin:'https://'+req.headers.host,auth:authForWeb(),remoteControlConfig:remoteControlConfigForWeb()});
  if(pathname==='/enroll/managed'&&req.method==='POST')return await handleManagedConsume(req,{store,rawIntegrations:process.env.PC_INTEGRATION_GRANTS_JSON,readJson:json,send});
  if(pathname==='/enroll'&&req.method==='POST')return send(200,await store.enroll(await json(req,600000)));
  const match=pathname.match(/^\/devices\/([a-f0-9-]{36})\/(poll|result|announce|heartbeat|recovery-key|release|release-status)$/);
  if(match){
   const [,id,action]=match;if(!token)return send(401,{error:{code:'DEVICE_AUTHENTICATION_REQUIRED'}});
   if(action==='release'&&req.method==='GET'){
    const query=new URL(req.url,'https://connection.invalid').searchParams;
    if(['session','channel','arch','protocolVersion','stateVersion'].some(key=>query.getAll(key).length!==1)||[...query.keys()].some(key=>!['session','channel','arch','protocolVersion','stateVersion','path'].includes(key)))throw Object.assign(Error('Invalid release query'),{code:'RELEASE_DEVICE_INPUT_INVALID'});
    return send(200,await fleet().offer(id,token,{session:query.get('session'),channel:query.get('channel'),arch:query.get('arch'),protocolVersion:Number(query.get('protocolVersion')),stateVersion:Number(query.get('stateVersion'))}));
   }
   if(action==='release-status'&&req.method==='POST')return send(200,await fleet().report(id,token,await json(req,4096)));
   if(action==='poll'&&req.method==='GET'){
    const controller=new AbortController(),disconnected=()=>controller.abort();req.once('aborted',disconnected);res.once('close',disconnected);
    try{return send(200,{job:await store.poll(id,token,new URL(req.url,'https://connection.invalid').searchParams.get('session'),{signal:controller.signal})});}
    finally{req.removeListener('aborted',disconnected);res.removeListener('close',disconnected);}
   }
   if(action==='result'&&req.method==='POST')return send(200,await store.complete(id,token,await json(req)));
   if(action==='announce'&&req.method==='POST')return send(200,await store.announce(id,token,await json(req,600000)));
   if(action==='heartbeat'&&req.method==='POST')return send(200,await store.heartbeat(id,token,(await json(req,1024)).session));
   if(action==='recovery-key'&&(req.method==='GET'||req.method==='POST')){
    const body=req.method==='POST'?await json(req,1024):undefined;
    const session=meshRecoveryBootstrapSession({url:req.url,method:req.method,deviceId:id,body});
    return send(200,await issueMeshRecoveryKey({store,master:process.env.PC_MESH_RECOVERY_SECRET,deviceId:id,token,session}));
   }
  }
  if(!owner)return send(401,{error:{code:'CONNECTION_OWNER_REQUIRED'}});
  if(pathname==='/admin/releases/prepare-sign'&&req.method==='POST'){
   // The verifier is a fixed server module, never a client-selected callback.
   // If it is absent or cannot prove hosted bytes/profile, signing is closed.
   const {verifyHostedReleaseArtifact}=await import('../src/hosted-release-verifier.mjs');
   return send(200,await prepareCloudFleetRelease(await json(req,100000),{fleet:fleet(),store,ownerToken:process.env.PC_OWNER_TOKEN,verifyHostedArtifact:verifyHostedReleaseArtifact}));
  }
  if(pathname==='/admin/releases/publish'&&req.method==='POST')return send(200,await fleet().publish(await json(req,100000)));
  if(pathname==='/admin/releases/exact-device-offer'&&req.method==='GET'){
   const query=new URL(req.url,'https://connection.invalid').searchParams;
   // Vercel's /admin/:path* rewrite includes its capture in the query. Accept
   // only the capture for this exact route; it cannot select a different target.
   const capture=query.getAll('path');
   if(['channel','deviceId','arch'].some(key=>query.getAll(key).length!==1)||[...query.keys()].some(key=>!['channel','deviceId','arch','path'].includes(key))||capture.length>1||(capture.length===1&&capture[0]!=='releases/exact-device-offer'))throw Object.assign(Error('Invalid exact-device offer query'),{code:'RELEASE_EXACT_DEVICE_INPUT_INVALID'});
   return send(200,await fleet().exactDeviceOffer({channel:query.get('channel'),deviceId:query.get('deviceId'),arch:query.get('arch')}));
  }
  if(pathname==='/admin/releases/status'&&req.method==='GET'){
   const query=new URL(req.url,'https://connection.invalid').searchParams;
   if(query.getAll('channel').length!==1)throw Object.assign(Error('Invalid channel'),{code:'RELEASE_CHANNEL_MISMATCH'});
   return send(200,await fleet().status(query.get('channel')));
  }
  if(pathname==='/ready'&&req.method==='GET'){
   try{
    if(!Array.isArray(await store.list()))throw Object.assign(Error('Invalid database response'),{code:'CONNECTION_DATABASE_UNAVAILABLE'});
    return send(200,{ready:true,database:'available',deviceReachability:'not_probed'});
   }catch(error){
    const code=typeof error?.code==='string'&&/^CONNECTION_[A-Z_]+$/.test(error.code)?error.code:'CONNECTION_DATABASE_UNAVAILABLE';
    return send(503,{ready:false,database:'unavailable',error:{code},deviceReachability:'not_probed'});
   }
  }
  if(pathname==='/mcp'){
   mcp??=connectionMcpHandler(store,{defaultDeviceId:process.env.PC_DEFAULT_DEVICE_ID,ownerToken:process.env.PC_OWNER_TOKEN,meshRecovery:meshRecoveryForMcp()});return await mcp(req,res);
  }
  if(pathname==='/mcp/hub'){
   hubMcp??=connectionMcpHandler(store,{ownerToken:process.env.PC_OWNER_TOKEN,surface:'hub',meshRecovery:meshRecoveryForMcp()});return await hubMcp(req,res);
  }
  if(pathname==='/mcp/browser'){
   browserMcp??=browserMcpHandler(store,{ownerToken:process.env.PC_OWNER_TOKEN});return await browserMcp(req,res);
  }
  const bound=pathname.match(/^\/mcp\/device\/([a-f0-9-]{36})$/);
  if(bound){
   const query=new URL(req.url,'https://connection.invalid').searchParams;
   // Vercel's /mcp/:path* rewrite supplies its unused capture as a query
   // parameter. It is routing metadata, not a tool filter or target override.
   // Accept only the single capture that exactly matches this URL's target.
   const capture=query.getAll('path');
   if([...query.keys()].some(k=>k!=='tools'&&k!=='path')||query.getAll('tools').length>1||capture.length>1||(capture.length===1&&capture[0]!=='device/'+bound[1]))throw Object.assign(Error('Invalid tool filter'),{code:'DEVICE_TOOL_FILTER_INVALID'});
   const handler=await boundMcpHandler(store,{deviceId:bound[1],ownerToken:process.env.PC_OWNER_TOKEN,toolNames:query.has('tools')?query.get('tools').split(','):null});
   return await handler(req,res);
  }
  if(pathname==='/admin/devices'&&req.method==='GET')return send(200,{devices:await store.list()});
  if(pathname==='/admin/receipt'&&req.method==='POST'){const a=await json(req,65536);return send(200,await store.receipt(a.deviceId,a.requestId,createHash('sha256').update(process.env.PC_OWNER_TOKEN).digest('hex')));}
  if(pathname==='/admin/invite'&&req.method==='POST')return send(200,await store.invite(await json(req,65536)));
  if(pathname==='/admin/revoke'&&req.method==='POST')return send(200,await store.revoke((await json(req,65536)).deviceId));
  if(pathname==='/admin/call'&&req.method==='POST'){
   const call=await json(req,65536);
   if(call?.tool==='system.admin.exec')call.principal=createHash('sha256').update(process.env.PC_OWNER_TOKEN).digest('hex');
   return send(200,await store.call(call));
  }
  send(404,{error:{code:'NOT_FOUND'}});
 }catch(error){if(error instanceof IntegrationError)return send(error.status,integrationFailure(error));if(error instanceof ServiceScopeError)return send(error.status,serviceScopeFailure(error));const failure=connectionFailure(error);console.error(JSON.stringify({event:'connection_error',code:failure.error.code,route:pathname.replace(/[a-f0-9-]{36}/g,':device')}));send(400,failure);}
}
