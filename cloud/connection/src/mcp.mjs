import {McpServer,createMcpHandler} from '@modelcontextprotocol/server';
import {toNodeHandler} from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import {createHash} from 'node:crypto';
import {connectionFailure} from './errors.mjs';
import {requireMacBrowserSelection} from './mac-browser-selection.mjs';
import catalog from '../tool-catalog.json' with {type:'json'};
import {registerBrowserApp} from './browser-mcp.mjs';
import {registerRemoteDesktopTools} from './remote-desktop-mcp.mjs';
import {registerMeshKvmTools} from './mesh-kvm-mcp.mjs';

const browserRoutingInstructions=' A chat on a phone can inspect a connected computer through its tools. For tabs already open in the owner’s Mac Chrome, select that Mac and call devices.call with its explicit deviceId, tool:"browser.list_tabs", args:{browser:"Google Chrome"}; a directly bound Mac browser.list_tabs takes {browser:"Google Chrome"}. This cloud connection rejects an omitted Mac browser before dispatch because the native adapter historically defaults to Safari; an empty Safari result says nothing about Chrome. Verify the result browser is exactly "Google Chrome" and inspect complete, instances and tabs before reporting Chrome availability. ChatGPT need not be open in Chrome on the Mac. browser.workspace and browser.session.* use a separate managed browser profile and cannot enumerate those existing Mac Chrome tabs. If the exact Mac Chrome read is incomplete or shows zero despite a visible Chrome window, inspect the exact process and window with ui.frontmost or ui.snapshot, then retry or report the mismatch; do not claim the chat location prevents access. Windows browser tools use their advertised managed browser provider; do not infer access to existing Windows Chrome tabs.';
const deviceInstructions='Personal Commands is a multi-computer cloud hub. Discover with devices.list; inspect devices.capabilities; execute devices.call with an explicit deviceId. Original tools target the Mac. If a requested feature or argument is missing from a directly bound schema, inspect the current device catalog and call its native tool via devices.call; do not abandon the supported narrow route or ask the owner to teach tool names. To refresh hub status and capability metadata, call agent.capabilities with {refreshConnections:true}; this read-only action does not reload ChatGPT tool definitions. Missing devices.* bindings require ChatGPT connection Refresh. Never infer that a missing binding means Windows is disconnected.'+browserRoutingInstructions;
async function connectionDiscovery(store,defaultDeviceId){
 try{
  const devices=(await store.list()).filter(d=>d.status!=='revoked').map(d=>({deviceId:d.id,label:d.label,platform:d.platform,status:d.status,lastSeen:d.lastSeen,advertisedToolCount:d.capabilities?.length??0}));
  return {hub:'cloud',discovery:'available',devices,originalToolsDeviceId:defaultDeviceId,routingTool:'devices.call',connectionCatalogSha256:createHash('sha256').update(JSON.stringify(catalog)).digest('hex'),hostToolDefinitions:'HOST_OWNED_METADATA_REFRESH_NOT_DEVICE_RESTART',refreshRequiredIfMissing:['devices.list','devices.capabilities','devices.call'],refreshAction:{tool:'agent.capabilities',arguments:{refreshConnections:true},scope:'hub_device_metadata',refreshesChatGptToolCatalog:false},instruction:deviceInstructions};
 }catch(error){return {hub:'cloud',discovery:'unavailable',reasonCode:typeof error?.code==='string'&&/^CONNECTION_[A-Z_]+$/.test(error.code)?error.code:'CONNECTION_DISCOVERY_UNAVAILABLE',originalToolsDeviceId:defaultDeviceId,instruction:'Device discovery is temporarily unavailable. This does not establish that either computer is disconnected. Original Mac tools still target the Mac.'};}
}

async function refreshConnectionMetadata(store,defaultDeviceId,args){
 if(args.refreshConnections!==true||Object.keys(args).some(k=>!['refreshConnections','deviceId'].includes(k))||args.deviceId!==undefined&&!z.string().uuid().safeParse(args.deviceId).success)throw Object.assign(Error('Invalid refresh arguments'),{code:'INVALID_ARGUMENT'});
 const startedAt=new Date().toISOString(),connection=await connectionDiscovery(store,defaultDeviceId);
 const refresh={status:'completed',scope:'hub_device_metadata',startedAt,chatGptToolCatalogRefreshed:false,deviceProcessesRestarted:false,deviceReachabilityProbed:false,refreshedDeviceCount:0};
 if(connection.discovery!=='available')return {error:{code:'CONNECTION_DISCOVERY_UNAVAILABLE'},connection:{...connection,refresh:{...refresh,status:'unavailable',completedAt:new Date().toISOString()}}};
 const devices=args.deviceId?connection.devices.filter(d=>d.deviceId===args.deviceId):connection.devices;
 if(args.deviceId&&!devices.length)throw Object.assign(Error('Unknown device'),{code:'DEVICE_UNKNOWN'});
 const selected=devices.slice(0,16),catalogs=new Map();
 // Bound one refresh and backend concurrency. A partial read never claims to
 // restart a computer, rotate credentials, or reload ChatGPT's tool registry.
 for(let i=0;i<selected.length;i+=4)await Promise.all(selected.slice(i,i+4).map(async device=>{
  try{
   const rows=await store.describe(device.deviceId);
   if(!Array.isArray(rows)||rows.length>200||Buffer.byteLength(JSON.stringify(rows))>512000||rows.some(t=>!t||typeof t.name!=='string'||!t.name||t.name.length>100||typeof t.description!=='string'||!t.inputSchema||typeof t.inputSchema!=='object'||Array.isArray(t.inputSchema))||new Set(rows.map(t=>t.name)).size!==rows.length)throw Error();
   if(!rows.length&&device.advertisedToolCount){catalogs.set(device.deviceId,{status:'unavailable'});return;}
   const tools=rows.map(t=>({name:t.name,description:t.description,inputSchema:t.inputSchema,annotations:t.annotations??null})).sort((a,b)=>a.name.localeCompare(b.name));
   catalogs.set(device.deviceId,{status:'refreshed',toolNames:tools.map(t=>t.name),digest:createHash('sha256').update(JSON.stringify(tools)).digest('hex')});
  }catch{catalogs.set(device.deviceId,{status:'unavailable'});}
 }));
 refresh.refreshedDeviceCount=[...catalogs.values()].filter(c=>c.status==='refreshed').length;
 if(refresh.refreshedDeviceCount!==devices.length)refresh.status='partial';
 refresh.completedAt=new Date().toISOString();
 return {connection:{...connection,devices:devices.map(d=>({...d,catalog:catalogs.get(d.deviceId)??{status:'not_refreshed'}})),refresh}};
}

export function content(value,tool){
 if((tool==='mesh.recovery.call'||tool==='mesh.kvm.observe'||tool===value?.tool)&&['screen.capture','remote.desktop.observe'].includes(value?.tool)&&typeof value?.result?.data==='string'){
  const {data,...resultMetadata}=value.result;
  return [{type:'text',text:JSON.stringify({...value,result:{...resultMetadata,imageDataReturnedSeparately:true}})},
   {type:'image',data,mimeType:value.result.mimeType}];
 }
 if(tool==='filesystem.read'&&value?.encoding==='utf8'&&typeof value.content==='string'){const {content:text,...rest}=value;value={...rest,text};}
 if(/^(task\.|workflow\.)/.test(tool??'')&&Array.isArray(value?.results))value={...value,results:value.results.map(item=>{if(item?.encoding==='utf8'&&typeof item.content==='string'){const {content:text,...rest}=item;return {...rest,text};}return item;})};
 // Binary file/tool data is not necessarily an image. Removing every `data`
 // field discarded base64 file reads before any client could receive them.
 const image=['screen.capture','remote.desktop.observe'].includes(tool)&&typeof value?.data==='string'&&value.data.length>0&&['image/png','image/jpeg','image/webp','image/gif'].includes(value.mimeType);
 const {data,...metadata}=value??{};
 const blocks=[{type:'text',text:JSON.stringify(image?{...metadata,imageDataReturnedSeparately:true}:value??null)}];
 if(image)blocks.push({type:'image',data,mimeType:value.mimeType});return blocks;
}
export function connectionMcpHandler(store,{defaultDeviceId,ownerToken,surface='legacy',meshRecovery=null}){
 const principal=createHash('sha256').update(ownerToken).digest('hex');
 const build=()=>{
  const recoveryInstructions=meshRecovery?.call?' If Windows device dispatch or its database is unavailable, mesh.recovery.call is the explicit authenticated Mesh route with an exact enrolled deviceId, stable requestId, and native tool name and arguments. If that named tool is missing from this chat, refresh the Personal Commands connection to load its current MCP tool list. A host safety rejection is not a missing binding; do not route the rejected action through another tool. The target applies current owner controls. An uncertain result requires exact effect reconciliation; do not blindly retry.':'';
  const server=new McpServer({name:'personal-commands',version:'0.5.0'},{capabilities:{tools:{listChanged:false}},maxToolInputElements:10000,instructions:(surface==='hub'?'Discover computers with devices.list. devices.select returns a fixed native MCP connection URL. A specialist may connect there to call native tools directly, or use devices.call with an explicit deviceId. Selection never changes another chat or silently redirects offline calls.'+browserRoutingInstructions:deviceInstructions)+recoveryInstructions});
  registerBrowserApp(server,store,{ownerToken});
  const wrap=(fn,tool)=>async args=>{try{const result=await fn(args);return {content:content(result,tool),...(result?.error?{isError:true}:{})};}catch(error){return {isError:true,content:content(connectionFailure(error))};}};
  const resolve=async id=>{const device=(await store.list()).find(d=>d.id===id);if(!device)throw Object.assign(Error('Unknown device'),{code:'DEVICE_UNKNOWN'});return device;};
  const call=async args=>{
   const device=await resolve(args.deviceId);
   requireMacBrowserSelection(device.platform,args.tool,args.args);
   return store.call({...args,args:args.args??{},principal});
  };
  registerRemoteDesktopTools(server,store,{ownerToken,wrap});
  registerMeshKvmTools(server,meshRecovery,{ownerToken,wrap});
  const id=z.string().uuid(),read={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
  server.registerTool('devices.list',{description:'List your Personal Commands computers and their current online/offline status. Revoked devices are hidden unless requested.',inputSchema:z.strictObject({includeRevoked:z.boolean().optional()}),annotations:read},wrap(async a=>({devices:(await store.list()).filter(d=>a.includeRevoked||d.status!=='revoked'),hub:'cloud',protocolVersion:1})));
  server.registerTool('devices.select',{description:'Return this computer’s explicit deviceId and fixed native MCP URL. The native connection exposes its ordinary tool schemas directly; devices.call also remains available. Never changes another chat or redirects original tools.',inputSchema:z.strictObject({deviceId:id}),annotations:read},wrap(async a=>{
   const device=await resolve(a.deviceId),url=new URL(process.env.PC_PUBLIC_URL??'https://personal-commands-connection.vercel.app');
   if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Object.assign(Error(),{code:'CONNECTION_PUBLIC_URL_INVALID'});
   return {...device,nativeMcpUrl:url.origin+'/mcp/device/'+a.deviceId,specialization:'Optionally append ?tools=filesystem.read,filesystem.write with exact advertised tool names. This filters presentation, not permissions.',instruction:'Use this native MCP URL for direct tools, or pass deviceId on every devices.call.'};
  }));
  server.registerTool('devices.capabilities',{description:'Read the selected computer’s current native tool descriptions and argument schemas. Use devices.call when the host-bound tools are missing newer arguments.',inputSchema:z.strictObject({deviceId:id}),annotations:read},wrap(async a=>{const d=await resolve(a.deviceId),native=await store.describe(a.deviceId),tools=native?.length?native:catalog.filter(t=>d.capabilities.includes(t.name));return {device:d,tools,catalogSource:native?.length?'DEVICE_ANNOUNCEMENT':'CONNECTION_FALLBACK_NOT_DEVICE_VERIFIED',catalogSha256:createHash('sha256').update(JSON.stringify(tools)).digest('hex')};}));
  server.registerTool('devices.call',{description:'Execute one tool on an explicit computer. Inspect devices.capabilities first. For the owner’s already-open Mac Chrome tabs, call this tool with the Mac deviceId, tool:"browser.list_tabs", args:{browser:"Google Chrome"}; omitted Mac browser is rejected before dispatch. Verify the returned browser is "Google Chrome" and inspect complete, instances and tabs before reporting Chrome availability. A phone chat does not require ChatGPT in that Mac Chrome window; browser.workspace is a separate managed profile. Windows browser tools use their advertised managed provider, which does not imply access to existing Windows Chrome tabs. Use a stable UUID requestId to reconcile a lost response: within 24 hours an identical replay returns the existing receipt and never executes twice. If device discovery fails before any command dispatch because its database is unavailable, an enrolled Windows device with a supplied requestId may use the exact-device Mesh relay. A later unknown dispatch never automatically falls back or retries. Never selects another device.',inputSchema:z.strictObject({deviceId:id,tool:z.string().min(1).max(100),args:z.record(z.string(),z.unknown()).optional(),requestId:id.optional()}),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}},async a=>{
   const predispatchCall=async()=>{
    let device;try{device=await resolve(a.deviceId);}catch(error){
     if(['CONNECTION_DATABASE_UNAVAILABLE','CONNECTION_DATABASE_TIMEOUT'].includes(error?.code)&&a.requestId&&meshRecovery?.call)
      return meshRecovery.call({...a,args:a.args??{},principal});
     throw error;
    }
    requireMacBrowserSelection(device.platform,a.tool,a.args);
    return store.call({...a,args:a.args??{},principal});
   };
   const r=await wrap(predispatchCall,a.tool)(a);r.content.unshift({type:'text',text:JSON.stringify({deviceId:a.deviceId})});return r;
  });
  server.registerTool('devices.receipt',{description:'Reconcile a command using its deviceId and requestId after a lost connection or a pending response. A queued/dispatched state means work is still pending; completed contains its result. Does not execute or replay the command. Receipts are retained for 24 hours.',inputSchema:z.strictObject({deviceId:id,requestId:id}),annotations:read},wrap(a=>store.receipt(a.deviceId,a.requestId,principal)));
  server.registerTool('mesh.recovery.inspect',{description:'Use the separately enrolled MeshCentral agent to inspect one exact Windows computer when its normal Personal Commands connection is unavailable. The target reads local Stop, Private and Full Control state fresh before each fixed read-only diagnostic. This route does not use the device dispatch database, run arbitrary shell, grant administrator rights, or retry an uncertain command.',inputSchema:z.strictObject({deviceId:id,diagnostic:z.enum(['identity','windows_version','agent_task','update_service']),requestId:id.optional()}),annotations:read},wrap(async a=>{
   if(!meshRecovery?.inspect)throw Object.assign(Error('Mesh diagnostic not configured'),{code:'MESH_RECOVERY_NOT_CONFIGURED'});
   return meshRecovery.inspect(a);
  },'mesh.recovery.inspect'));
  server.registerTool('mesh.recovery.call',{description:'Run one native Personal Commands tool on an exact Windows computer through the authenticated Mesh TCP relay to its local AgentRuntime. The target enforces its current Stop, Private, Full Control, tool policy and maintenance broker. Requires a stable requestId; a lost reply has unknown outcome and must not be blindly retried. Mesh relay acceptance is not proof of an application effect.',inputSchema:z.strictObject({deviceId:id,requestId:id,tool:z.string().regex(/^[a-z][a-z0-9_.]{1,79}$/),args:z.record(z.string(),z.unknown()).optional()}),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}},wrap(async a=>{
   if(!meshRecovery?.call)throw Object.assign(Error('Mesh RPC not configured'),{code:'MESH_RPC_NOT_CONFIGURED'});
   return meshRecovery.call({...a,principal});
  },'mesh.recovery.call'));
  server.registerTool('devices.add',{description:'Create a one-use, 24-hour invitation to add a computer. Open setupUrl on that computer. Windows setup installs and reconnects automatically without per-command approvals.',inputSchema:z.strictObject({label:z.string().min(1).max(80),platform:z.enum(['win32','darwin'])}),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}},wrap(async a=>{const invitation=await store.invite(a),url=process.env.PC_PUBLIC_URL??'https://personal-commands-connection.vercel.app',bundle={...invitation,url,platform:a.platform,protocolVersion:1};return {...bundle,setupUrl:url+'/setup.html#'+Buffer.from(JSON.stringify(bundle)).toString('base64url')};}));
  // Preserve the existing Mac plugin contracts while explicit device tools can
  // address every enrolled computer. There is no mutable global default.
  for(const tool of surface==='hub'?[]:catalog){
   const legacyCall=async args=>{
    requireMacBrowserSelection('darwin',tool.name,args);
    if(tool.name==='agent.capabilities'&&Object.hasOwn(args,'refreshConnections'))return refreshConnectionMetadata(store,defaultDeviceId,args);
    // Preserve the existing target/schema and device privacy errors. Discovery
    // is read-only owner hub metadata, never a fallback action on another PC.
    if(tool.name==='filesystem.search'){
     const value=await call({deviceId:defaultDeviceId,tool:tool.name,args});
     if(value?.error)return value;
     // This server-side result remains visible even to a host holding the old
     // argument schema. It never changes literal query intent or target PC.
     return {...value,discovery:{...value?.discovery,capabilities:{tool:'devices.capabilities',arguments:{deviceId:defaultDeviceId}},execution:{tool:'devices.call',deviceId:defaultDeviceId},regexRequiresExplicitFlag:true,streamingTools:['filesystem.search_start','filesystem.search_read','filesystem.search_cancel'],instruction:'Check the returned regex flag against the requested intent. If regex, context or streaming is missing from your bound schema, use the advertised device catalog and devices.call on this exact computer. Native streaming uses real searchId/offset cursors; formatted shell output is not cursor paging. No permission change or agent restart is needed for discovery.'}};
    }
    if(!['agent.capabilities','system.health'].includes(tool.name))return call({deviceId:defaultDeviceId,tool:tool.name,args});
    let value;try{value=await call({deviceId:defaultDeviceId,tool:tool.name,args});}catch(error){value=connectionFailure(error);}
    return {...value,connection:await connectionDiscovery(store,defaultDeviceId)};
   };
   const existingChromeHint=tool.name==='browser.list_tabs'?' [To enumerate the owner’s already-open Mac Chrome tabs from any chat device, pass {browser:"Google Chrome"}. Omitted browser is rejected before dispatch. Check the returned browser, complete, instances and tabs. ChatGPT need not be open in Chrome on the Mac. A browser.workspace session is a separate managed profile.]':'';
   server.registerTool(tool.name,{description:tool.description+existingChromeHint+' [Original connection target: Mac.]',inputSchema:z.fromJSONSchema(tool.inputSchema),annotations:tool.annotations},wrap(legacyCall,tool.name));
  }
  return server;
 };
 return toNodeHandler(createMcpHandler(build));
}
