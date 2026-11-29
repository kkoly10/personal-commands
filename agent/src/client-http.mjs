import {createMcpHandler} from '@modelcontextprotocol/server';
import {toNodeHandler} from '@modelcontextprotocol/node';
import {buildMcpServer} from './mcp-server.mjs';
import {publicOutput} from './output-boundary.mjs';

async function readJson(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))throw Object.assign(Error('JSON required.'),{code:'INVALID_ARGUMENT'});
 let text='';for await(const part of req){text+=part;if(Buffer.byteLength(text)>65536)throw Object.assign(Error('Request too large.'),{code:'INVALID_ARGUMENT'});}return JSON.parse(text);
}
export function createClientHttpHandler(runtime){
 const clients=new Map(),creating=new Map();let closed=false;
 const closeEntry=async entry=>{entry.unsubscribe?.();entry.client.revoke?.();await entry.mcp.close();};
 async function getEntry(principal,token){
  const key=principal.clientId+':'+principal.generation;
  if(clients.has(key))return clients.get(key);
  if(creating.has(key))return creating.get(key);
  const pending=(async()=>{
   const client=await runtime.connectClient(token),mcp=createMcpHandler(()=>buildMcpServer(runtime,{client})),entry={client,mcp,nodeHandler:toNodeHandler(mcp)};
   if(closed){await closeEntry(entry);throw Object.assign(Error('HTTP closed'),{code:'MCP_HTTP_CLOSED'});}
   for(const [id,old]of clients)if(id.startsWith(principal.clientId+':')){clients.delete(id);await closeEntry(old);}
   if(typeof runtime.onCatalogChanged==='function')entry.unsubscribe=runtime.onCatalogChanged(()=>{
    try{
     // A long-lived subscription does not retain a revoked owner's metadata
     // access. The same current identity check gates its next notification.
     runtime.clientRegistry.restoreSavedOwner(principal);mcp.notify.toolsChanged();
    }catch{clients.delete(key);void closeEntry(entry).catch(()=>{});}
   });
   clients.set(key,entry);return entry;
  })();creating.set(key,pending);
  try{return await pending;}finally{if(creating.get(key)===pending)creating.delete(key);}
 }
 const handle=async(req,res,parsedBody)=>{
  const send=(status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(publicOutput(value)));};
  if(closed)return send(503,{error:{code:'MCP_HTTP_CLOSED'}});
  const token=req.headers.authorization?.match(/^Bearer ([^\s]+)$/)?.[1];
  let principal;
  try{principal=runtime.clientRegistry.authenticate(token);}catch{return send(401,{error:{code:'CLIENT_AUTHENTICATION_REQUIRED'}});}
  // Keep the HTTP event bus and subscription cohort across runtime swaps.
  // New request factories read the current catalog; live servers observe it.
  const entry=await getEntry(principal,token);
  const pathname=new URL(req.url,'http://localhost').pathname;
  try{
   if(pathname==='/health'&&req.method==='GET')return send(200,await entry.client.call('system.health',{}));
   if(pathname==='/mcp'){
    // The native human credential has a narrow deterministic command route;
    // it can never be supplied to an AI MCP session to inherit human authority.
    if(principal.kind==='human')return send(403,{error:{code:'HUMAN_ROUTE_REQUIRED'}});
    return await entry.nodeHandler(req,res,parsedBody);
   }
   if(pathname==='/personal/status'&&req.method==='GET'){
    if(principal.kind!=='human')return send(403,{error:{code:'HUMAN_REQUIRED'}});
    return send(200,runtime.personalStatus?await runtime.personalStatus(entry.client):{identity:entry.client.identity,privacy:{...runtime.privacy.refresh(),privateHuman:runtime.privacy.snapshot().privateHuman||runtime.remoteSessions.privateHumanActive()},health:await entry.client.call('system.health',{})});
   }
   if(pathname.startsWith('/personal/browser/')){
    if(principal.kind!=='human')return send(403,{error:{code:'HUMAN_REQUIRED'}});
    const action=pathname.slice('/personal/browser/'.length);
    if(['status','frame'].includes(action)&&req.method==='GET'){
      const args={sessionId:new URL(req.url,'http://localhost').searchParams.get('sessionId')};
      const value=await entry.client.browser(action==='frame'?'capture':'status',args);
      if(action==='status')return send(200,value);
      res.writeHead(200,{'content-type':value.mimeType,'cache-control':'no-store','x-pc-frame':JSON.stringify({pageId:value.pageId,documentGeneration:value.documentGeneration,viewportGeneration:value.viewportGeneration,width:value.width,height:value.height,coordinateSpace:value.coordinateSpace})});res.end(value.bytes);return;
    }
    if(['control','input'].includes(action)&&req.method==='POST')return send(200,await entry.client.browser(action,await readJson(req)));
    return send(404,{error:{code:'NOT_FOUND'}});
   }
   if(pathname==='/personal/workflow'&&req.method==='POST'){
    if(principal.kind!=='human')return send(403,{error:{code:'HUMAN_REQUIRED'}});
    return send(200,await entry.client.workflow(await readJson(req)));
   }
   if(pathname==='/personal/routines'&&req.method==='POST'){
    if(principal.kind!=='human')return send(403,{error:{code:'HUMAN_REQUIRED'}});
    const body=await readJson(req);if(!body||Object.keys(body).some(x=>!['action','args'].includes(x)))throw Object.assign(Error('Invalid routine action.'),{code:'INVALID_ARGUMENT'});
    return send(200,await entry.client.routine(body.action,body.args??{}));
   }
   if(pathname==='/personal/download-status'&&req.method==='GET'){
    if(principal.kind!=='human')return send(403,{error:{code:'HUMAN_REQUIRED'}});
    return send(200,await entry.client.call('download.status',{id:new URL(req.url,'http://localhost').searchParams.get('id')}));
   }
   if(pathname==='/personal/privacy'&&req.method==='POST'){
    if(principal.kind!=='human')return send(403,{error:{code:'HUMAN_REQUIRED'}});
    const input=await readJson(req);if(Object.keys(input).length!==1||typeof input.privateHuman!=='boolean')throw Object.assign(Error('Invalid privacy selection.'),{code:'INVALID_ARGUMENT'});
    return send(200,await entry.client.setPrivateHuman(input.privateHuman));
   }
   return send(404,{error:{code:'NOT_FOUND'}});
  }catch(error){if(res.headersSent){res.end();return;}return send(400,{error:{code:error.code??'EXECUTION_ERROR',message:error.message}});}
 };
 handle.close=async()=>{if(closed)return;closed=true;await Promise.allSettled([...creating.values()]);const entries=[...clients.values()];clients.clear();await Promise.all(entries.map(closeEntry));};
 return handle;
}
