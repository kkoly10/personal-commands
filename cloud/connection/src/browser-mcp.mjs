import fs from 'node:fs/promises';
import {McpServer,createMcpHandler} from '@modelcontextprotocol/server';
import {toNodeHandler} from '@modelcontextprotocol/node';
import {registerAppTool,registerAppResource,RESOURCE_MIME_TYPE} from '@modelcontextprotocol/ext-apps/server';
import * as z from 'zod/v4';
import {createBrowserService} from './browser-service.mjs';
import {connectionFailure} from './errors.mjs';
import catalog from '../tool-catalog.json' with {type:'json'};
export const browserResourceUri='ui://personal-commands/browser/v4.html';
export const legacyBrowserResourceUri='ui://personal-commands/browser/v1.html';
export const previousBrowserResourceUri='ui://personal-commands/browser/v2.html';
export const phoneBrowserResourceUri='ui://personal-commands/browser/v3.html';
const selector={execution:z.enum(['local','cloud']),deviceId:z.string().uuid().optional()};
export const workspaceSchema=z.strictObject({...selector,sessionId:z.string().uuid().optional(),operationId:z.string().regex(/^[a-zA-Z0-9][\w-]{7,79}$/).optional(),profileId:z.string().regex(/^[a-zA-Z0-9][\w-]{0,79}$/).optional(),url:z.url().optional(),width:z.number().int().min(320).max(3840).optional(),height:z.number().int().min(240).max(2160).optional()}).refine(a=>a.sessionId||a.operationId&&a.profileId&&a.url,{message:'Provide sessionId or operationId, profileId and url.'});
export const recoverySchema=z.strictObject({...selector,sessionId:z.string().uuid(),operationId:z.string().regex(/^[a-zA-Z0-9][\w-]{7,79}$/)});
const result=value=>({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value});
const wrap=fn=>async a=>{try{return await fn(a);}catch(e){return {isError:true,content:[{type:'text',text:JSON.stringify(connectionFailure(e))}]};}};
export function registerBrowserApp(server,store,options,{fullSurface=false}={}){
 const service=createBrowserService(store,options);
 let origin;try{origin=new URL(options.relayUrl??process.env.PC_BROWSER_RELAY_URL).origin;}catch{}
 const ui={prefersBorder:true,csp:{connectDomains:origin?[origin]:[],resourceDomains:[]}};
 const compat={'openai/widgetCSP':{connect_domains:ui.csp.connectDomains,resource_domains:[]},'openai/widgetPrefersBorder':true},appOnly={ui:{visibility:['app']},'openai/widgetAccessible':true,'openai/visibility':'private'};
 for(const uri of [browserResourceUri,phoneBrowserResourceUri,previousBrowserResourceUri,legacyBrowserResourceUri])registerAppResource(server,uri===browserResourceUri?'Personal Commands live browser':'Personal Commands live browser (previous resource)',uri,{_meta:{ui,...compat}},async()=>({contents:[{uri,mimeType:RESOURCE_MIME_TYPE,text:await fs.readFile(new URL('../public/browser/app.html',import.meta.url),'utf8'),_meta:{ui,...compat,'openai/widgetDescription':'An interactive Personal Commands browser with explicit computer/cloud selection and human handback.'}}]}));
 registerAppTool(server,'browser.workspace',{description:'Open an interactive managed browser, or show an existing session. Choose local with an explicit deviceId, or cloud. Cloud uses a separate profile; never silently migrates/replays a laptop session. The live panel lets the person Take control and Return to agent. Success issues viewer metadata; it does not verify client rendering, live frames or human input.',inputSchema:workspaceSchema,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true},_meta:{ui:{resourceUri:browserResourceUri},'openai/outputTemplate':browserResourceUri,'openai/widgetAccessible':true}},wrap(a=>service.workspace(a)));
 server.registerTool('browser.viewer.renew',{description:'Renew the live viewer for this exact session. Viewer connection metadata is delivered only to the UI; does not change controller or replay actions.',inputSchema:z.strictObject({...selector,sessionId:z.string().uuid()}),_meta:appOnly,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}},wrap(a=>service.viewer(a)));
 server.registerTool('browser.workspace.executors',{description:'List exact browser executors for this panel.',inputSchema:z.strictObject({}),_meta:appOnly,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},wrap(async()=>result(await service.executors())));
 server.registerTool('browser.workspace.recover',{description:'Explicitly recover this same concrete browser after a runtime interruption. Preserve receipts and human ownership. A dead browser opens blank and requires explicit navigation; never replays website actions or switches computers.',inputSchema:recoverySchema,_meta:appOnly,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true}},wrap(a=>service.recover(a)));
 if(!fullSurface)return;
 server.registerTool('browser.executors',{description:'List exact local computers and the configured cloud browser with readiness. Never substitutes one executor for another.',inputSchema:z.strictObject({}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},wrap(async()=>result(await service.executors())));
 for(const tool of catalog.filter(t=>['browser.profiles','browser.session.open','browser.session.status','browser.session.observe','browser.session.act','browser.session.recover','browser.session.close','browser.artifact.read'].includes(t.name))){
  const schema=structuredClone(tool.inputSchema);schema.properties={...schema.properties,execution:{enum:['local','cloud']},deviceId:{type:'string',format:'uuid'}};schema.required=[...new Set([...(schema.required??[]),'execution'])];
  server.registerTool(tool.name,{description:tool.description+' [Explicit executor interface: local requires deviceId; cloud uses the configured Linux worker. Recovery remains on the same concrete device.]',inputSchema:z.fromJSONSchema(schema),annotations:tool.annotations},wrap(async a=>result(await service.call(tool.name,a))));
 }
}
export function browserMcpHandler(store,options){return toNodeHandler(createMcpHandler(()=>{const server=new McpServer({name:'personal-commands-browser',version:'0.1.0'},{instructions:'Inspect browser.executors. Choose explicit local/deviceId or cloud. Use browser.workspace for the interactive panel. Cloud profiles have independent logins. Keep logical operationId stable and reconcile unknown effects before another write. Recovery never migrates or replays website actions.'});registerBrowserApp(server,store,options,{fullSurface:true});return server;}));}
