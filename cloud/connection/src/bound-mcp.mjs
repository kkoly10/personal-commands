import {McpServer,createMcpHandler} from '@modelcontextprotocol/server';
import {toNodeHandler} from '@modelcontextprotocol/node';
import * as z from 'zod/v4';
import {createHash,randomUUID} from 'node:crypto';
import {content} from './mcp.mjs';
import {connectionFailure} from './errors.mjs';
import {requireMacBrowserSelection} from './mac-browser-selection.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const uuid=z.string().uuid();
const read={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};

// A connection binds a target, not an agent role or a new execution authority.
// Presentation filters are deliberately not permission scopes.
export async function boundMcpHandler(store,{deviceId,ownerToken,toolNames=null}){
 if(!uuid.safeParse(deviceId).success)fail('DEVICE_UNKNOWN');
 const device=(await store.list()).find(d=>d.id===deviceId&&d.status!=='revoked');
 if(!device)fail('DEVICE_UNKNOWN');
 if(toolNames!==null&&(!Array.isArray(toolNames)||!toolNames.length||toolNames.length>64||new Set(toolNames).size!==toolNames.length))fail('DEVICE_TOOL_FILTER_INVALID');
 const seen=new Set(),tools=[];let catalogError=null;
 try{
 const rows=await store.describe(deviceId);
 if(!Array.isArray(device.capabilities)||!Array.isArray(rows)||!rows.length||rows.length>200||Buffer.byteLength(JSON.stringify(rows))>512000)fail('DEVICE_CATALOG_INVALID');
 for(const t of rows){
  if(!t||typeof t.name!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(t.name)||t.name.startsWith('devices.')||t.name==='connection.receipt'||seen.has(t.name)||!device.capabilities.includes(t.name)||typeof t.description!=='string'||!t.inputSchema||typeof t.inputSchema!=='object'||Array.isArray(t.inputSchema)||t.inputSchema.type!=='object')fail('DEVICE_CATALOG_INVALID');
  seen.add(t.name);
  if(t.availability?.supported===false)continue;
  try{tools.push({...t,schema:z.fromJSONSchema(t.inputSchema)});}catch{fail('DEVICE_CATALOG_INVALID');}
 }
 }catch(error){
  // A failed schema refresh must withhold native dispatch, not strand a
  // previously attempted effect. Receipt lookup needs no native descriptor.
  tools.length=0;catalogError=typeof error.code==='string'&&/^(?:CONNECTION_|DEVICE_CATALOG_)[A-Z_]+$/.test(error.code)?error.code:'DEVICE_CATALOG_INVALID';
 }
 if(!catalogError&&toolNames!==null&&toolNames.some(n=>!tools.some(t=>t.name===n)))fail('DEVICE_TOOL_FILTER_INVALID');
 const principal=createHash('sha256').update(ownerToken).digest('hex');
 const instructions=`This connection always targets device ${deviceId} (${device.platform}). ${catalogError?'Native catalog unavailable: '+catalogError+'. Only read-only receipt reconciliation is available; refresh tools/list after recovery.':'Call the listed native tools directly with their normal arguments.'} It never falls back to another computer. A filtered catalog is presentation only. Preserve requestId after pending/unknown results; reconcile with connection.receipt. For retry-safe submission use a stable UUID in tools/call _meta["personalcommands/requestId"]. Do not repeat a mutation to discover its result. Refresh tools/list after capability changes; local stop/privacy and normal runtime policies apply.`;
 const build=()=>{
  const server=new McpServer({name:'personal-commands-device',version:'0.5.0'},{capabilities:{tools:{listChanged:false}},maxToolInputElements:10000,instructions});
  const result=(value,tool)=>({...(value?.error?{isError:true}:{}),content:content({...value,deviceId},tool)});
  const failure=error=>{
   const value=connectionFailure(error);
   if(value.reconciliation)value.reconciliation={tool:'connection.receipt',arguments:{requestId:value.requestId}};
   return result(value);
  };
  for(const t of tools.filter(t=>toolNames===null||toolNames.includes(t.name))){
   server.registerTool(t.name,{description:t.description,inputSchema:t.schema,annotations:t.annotations},async(args,ctx)=>{
    try{
     requireMacBrowserSelection(device.platform,t.name,args);
     const requested=ctx.mcpReq._meta?.['personalcommands/requestId'];
     if(requested!==undefined&&!uuid.safeParse(requested).success)fail('DEVICE_REQUEST_ID_INVALID');
     const requestId=requested?.toLowerCase()??randomUUID();
     const value=await store.call({deviceId,tool:t.name,args:args??{},principal,requestId});
     if(value?.pending)value.instruction='The computer is still working. Check connection.receipt with this requestId. Do not replay the action.';
     return result(value,t.name);
    }catch(error){return {isError:true,...failure(error)};}
   });
  }
  server.registerTool('connection.receipt',{description:'Read the durable result of a previous command on this connection’s fixed computer. Never executes or retries the command. Receipts expire after 24 hours.'+(catalogError?' Native catalog is unavailable ('+catalogError+'); native execution is withheld.':''),inputSchema:z.strictObject({requestId:uuid}),annotations:read},async a=>{
   try{return result(await store.receipt(deviceId,a.requestId,principal));}catch(error){return {isError:true,...failure(error)};}
  });
  return server;
 };
 return toNodeHandler(createMcpHandler(build));
}
