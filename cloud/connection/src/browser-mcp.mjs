import fs from 'node:fs/promises';
import {McpServer,createMcpHandler} from '@modelcontextprotocol/server';
import {toNodeHandler} from '@modelcontextprotocol/node';
import {registerAppTool,registerAppResource,RESOURCE_MIME_TYPE} from '@modelcontextprotocol/ext-apps/server';
import * as z from 'zod/v4';
import {createBrowserService} from './browser-service.mjs';
import {connectionFailure} from './errors.mjs';
import catalog from '../tool-catalog.json' with {type:'json'};
export const browserResourceUri='ui://personal-commands/browser/v11.html';
export const developerBrowserResourceUri='ui://personal-commands/browser/v10.html';
export const reliableBrowserResourceUri='ui://personal-commands/browser/v9.html';
export const polishedBrowserResourceUri='ui://personal-commands/browser/v8.html';
export const savedBrowserResourceUri='ui://personal-commands/browser/v7.html';
export const largerViewBrowserResourceUri='ui://personal-commands/browser/v6.html';
export const signInBrowserResourceUri='ui://personal-commands/browser/v5.html';
export const reconnectBrowserResourceUri='ui://personal-commands/browser/v4.html';
export const legacyBrowserResourceUri='ui://personal-commands/browser/v1.html';
export const previousBrowserResourceUri='ui://personal-commands/browser/v2.html';
export const phoneBrowserResourceUri='ui://personal-commands/browser/v3.html';
const selector={execution:z.enum(['local','cloud']),deviceId:z.string().uuid().optional()};
export const browserExecutorSchema=z.strictObject(selector);
export const workspaceSchema=z.strictObject({...selector,sessionId:z.string().uuid().optional(),operationId:z.string().regex(/^[a-zA-Z0-9][\w-]{7,79}$/).optional(),profileId:z.string().regex(/^[a-zA-Z0-9][\w-]{0,79}$/).optional(),url:z.url().optional(),width:z.number().int().min(320).max(3840).optional(),height:z.number().int().min(240).max(2160).optional()}).refine(a=>a.sessionId||a.operationId&&a.profileId&&a.url,{message:'Provide sessionId or operationId, profileId and url.'});
export const recoverySchema=z.strictObject({...selector,sessionId:z.string().uuid(),operationId:z.string().regex(/^[a-zA-Z0-9][\w-]{7,79}$/)});
const result=value=>({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value});
const wrap=fn=>async a=>{try{return await fn(a);}catch(e){return {isError:true,content:[{type:'text',text:JSON.stringify(connectionFailure(e))}]};}};
export function registerBrowserApp(server,store,options,{fullSurface=false}={}){
 const service=createBrowserService(store,options);
 let origin;try{origin=new URL(options.relayUrl??process.env.PC_BROWSER_RELAY_URL).origin;}catch{}
 const ui={prefersBorder:true,csp:{connectDomains:origin?[origin]:[],resourceDomains:[]}};
 const compat={'openai/widgetCSP':{connect_domains:ui.csp.connectDomains,resource_domains:[]},'openai/widgetPrefersBorder':true},appOnly={ui:{visibility:['app']},'openai/widgetAccessible':true,'openai/visibility':'private'};
 for(const uri of [browserResourceUri,developerBrowserResourceUri,reliableBrowserResourceUri,polishedBrowserResourceUri,savedBrowserResourceUri,largerViewBrowserResourceUri,signInBrowserResourceUri,reconnectBrowserResourceUri,phoneBrowserResourceUri,previousBrowserResourceUri,legacyBrowserResourceUri])registerAppResource(server,uri===browserResourceUri?'Personal Commands live browser':'Personal Commands live browser (previous resource)',uri,{_meta:{ui,...compat}},async()=>({contents:[{uri,mimeType:RESOURCE_MIME_TYPE,text:await fs.readFile(new URL('../public/browser/app.html',import.meta.url),'utf8'),_meta:{ui,...compat,'openai/widgetDescription':'Watch the agent work in a browser. Take control when needed, then return the same browser to continue the task.'}}]}));
 registerAppTool(server,'browser.workspace',{description:'Show the agent-controlled browser in ChatGPT. The agent navigates, clicks, types and verifies through browser.session.observe/act on the SAME explicit executor and session; human control is optional. Discover device capabilities for diagnostics and popup page selection when available. Only when a human step is needed, show the EXISTING sessionId, let the person take control, then inspect that same authenticated browser after Done before continuing. Never create a replacement profile or ask for/export credentials. Choose local with explicit deviceId, or cloud. Viewer readiness alone does not prove rendering, sign-in or task success.',inputSchema:workspaceSchema,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true},_meta:{ui:{resourceUri:browserResourceUri},'openai/outputTemplate':browserResourceUri,'openai/widgetAccessible':true}},wrap(a=>service.workspace(a)));
 server.registerTool('browser.viewer.renew',{description:'Renew the live viewer for this exact session. Closed/missing sessions return an explicit lifecycle state without viewer authority. Does not open a replacement, change controller or replay actions.',inputSchema:z.strictObject({...selector,sessionId:z.string().uuid()}),_meta:appOnly,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}},wrap(async a=>{try{return await service.viewer(a);}catch(e){if(!['BROWSER_SESSION_CLOSED','BROWSER_SESSION_NOT_FOUND'].includes(e.code))throw e;return result({...connectionFailure(e),execution:a.execution,...(a.deviceId?{deviceId:a.deviceId}:{}),sessionId:a.sessionId,state:e.code==='BROWSER_SESSION_CLOSED'?'closed':'missing',viewerAvailable:false});}}));
 server.registerTool('browser.workspace.executors',{description:'List exact browser executors for this panel.',inputSchema:z.strictObject({}),_meta:appOnly,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},wrap(async()=>result(await service.executors())));
 server.registerTool('browser.workspace.profiles',{description:'List the authenticated owner’s open browser profiles on the explicitly selected executor, without credentials or viewer attachment.',inputSchema:browserExecutorSchema,_meta:appOnly,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true}},wrap(async a=>result(await service.profiles(a))));
 server.registerTool('browser.workspace.recover',{description:'Explicitly recover this same concrete browser after a runtime interruption. Preserve receipts and human ownership. A dead browser opens blank and requires explicit navigation; never replays website actions or switches computers.',inputSchema:recoverySchema,_meta:appOnly,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true}},wrap(a=>service.recover(a)));
 if(!fullSurface)return;
 server.registerTool('browser.executors',{description:'List exact local computers and the configured cloud browser with readiness. Never substitutes one executor for another.',inputSchema:z.strictObject({}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},wrap(async()=>result(await service.executors())));
 for(const tool of catalog.filter(t=>['browser.profiles','browser.session.open','browser.session.status','browser.session.select_page','browser.session.diagnostics','browser.session.observe','browser.session.act','browser.session.recover','browser.session.close','browser.artifact.read'].includes(t.name))){
  const schema=structuredClone(tool.inputSchema);schema.properties={...schema.properties,execution:{enum:['local','cloud']},deviceId:{type:'string',format:'uuid'}};schema.required=[...new Set([...(schema.required??[]),'execution'])];
  server.registerTool(tool.name,{description:tool.description+' [Explicit executor interface: local requires deviceId; cloud uses the configured Linux worker. Recovery remains on the same concrete device.]',inputSchema:z.fromJSONSchema(schema),annotations:tool.annotations},wrap(async a=>result(await service.call(tool.name,a))));
 }
}
export function browserMcpHandler(store,options){return toNodeHandler(createMcpHandler(()=>{const server=new McpServer({name:'personal-commands-browser',version:'0.1.0'},{instructions:'Inspect browser.executors. Choose explicit local/deviceId or cloud. Use browser.workspace for the interactive panel. Cloud profiles have independent logins. Keep logical operationId stable and reconcile unknown effects before another write. Recovery never migrates or replays website actions.'});registerBrowserApp(server,store,options,{fullSurface:true});return server;}));}
