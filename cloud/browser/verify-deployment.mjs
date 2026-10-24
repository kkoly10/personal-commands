// Operator-only live checks. Configuration and session cookies stay in memory;
// published evidence contains no credentials or hidden viewer metadata.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {WebSocket} from '../connection/node_modules/ws/wrapper.mjs';
const root=path.resolve(process.argv[2]??'output/browser-cloud'),origin=new URL(process.argv[3]).origin;
assert(origin.startsWith('https://'));
const config=JSON.parse(await fs.readFile(path.join(root,'control-plane.private.json'),'utf8')),bound=process.argv[4]?{sessionId:process.argv[4]}:JSON.parse(await fs.readFile(path.join(root,'viewer.private.json'),'utf8'));
const headers={authorization:'Bearer '+config.owner,'content-type':'application/json',accept:'application/json, text/event-stream'};
const rpc=async(route,method,params={})=>{
 const response=await fetch(origin+route,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(30000)});assert.equal(response.status,200);
 const text=await response.text(),data=JSON.parse(text.includes('data:')?text.split('\n').findLast(s=>s.startsWith('data:')).slice(5):text);assert(!data.error);assert(!data.result?.isError,JSON.stringify(data.result?.content));return data.result;
};
const ready=await fetch(origin+'/ready',{headers,signal:AbortSignal.timeout(10000)});assert.equal(ready.status,200);assert.equal((await ready.json()).ready,true);
const tools=(await rpc('/mcp/browser','tools/list')).tools;assert(tools.some(t=>t.name==='browser.workspace'));assert.deepEqual(tools.find(t=>t.name==='browser.session.open').inputSchema.properties.execution.enum,['local','cloud']);
for(const route of ['/mcp','/mcp/hub'])assert((await rpc(route,'tools/list')).tools.some(t=>t.name==='browser.workspace'));
const resource=(await rpc('/mcp/browser','resources/read',{uri:'ui://personal-commands/browser/v5.html'})).contents[0];
assert.equal(resource.mimeType,'text/html;profile=mcp-app');assert.deepEqual(resource._meta.ui.csp.connectDomains,[new URL(config.relayUrl).origin]);
const expected=await fs.readFile(new URL('../connection/public/browser/app.html',import.meta.url));assert.equal(resource.text,expected.toString());
for(const entry of ['/browser/','/browser']){const html=await fetch(origin+entry);assert.equal(html.status,200,entry);assert(html.headers.get('content-security-policy').includes(new URL(config.relayUrl).origin));assert((await html.text()).includes('Take control'));}
const unauthenticated=await fetch(origin+'/app/api/browser/executors');assert.equal(unauthenticated.status,401);
const login=await fetch(origin+'/app/api/session',{method:'POST',headers:{...headers,origin},body:'{}'});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie')?.split(';')[0];assert(cookie);
const response=await fetch(origin+'/app/api/browser/executors',{headers:{cookie}});assert.equal(response.status,200);const executors=await response.json();assert(executors.executors.some(e=>e.deviceId===config.deviceId&&e.execution==='cloud'&&e.mediaAvailable));
const viewer=await rpc('/mcp/browser','tools/call',{name:'browser.workspace',arguments:{execution:'cloud',sessionId:bound.sessionId}}),meta=viewer._meta['pc/browser'];assert.equal(meta.deviceId,config.deviceId);assert.equal(viewer.structuredContent.clientConnection,'not_observed');assert.equal(viewer.structuredContent.clientRendering,'not_observed');assert(!JSON.stringify(viewer.content).includes(meta.viewerToken));
const start=Date.now();
const firstFrame=await new Promise((resolve,reject)=>{
 const ws=new WebSocket(meta.url,{origin:'https://web-sandbox.oaiusercontent.com'}),timer=setTimeout(()=>{ws.terminate();reject(Error('Live published viewer did not receive a frame'));},15000);
 ws.on('open',()=>ws.send(JSON.stringify({type:'authenticate',ticket:meta.viewerToken})));ws.on('error',reject);
 ws.on('message',bytes=>{const message=JSON.parse(bytes);if(message.type==='frame'){clearTimeout(timer);ws.close();resolve({firstFrameMs:Date.now()-start,width:message.frame.width,height:message.frame.height,sessionId:message.frame.sessionId});}});
});assert.equal(firstFrame.sessionId,bound.sessionId);
const result={at:new Date().toISOString(),origin,ready:true,browserMcp:true,legacyAndHubDiscoveryPreserved:true,resourceMime:resource.mimeType,resourceSha256:createHash('sha256').update(expected).digest('hex'),hiddenViewerMetadata:true,standaloneCsp:true,existingWebSession:true,cloudExecutorReady:true,executors:executors.executors,liveWssWithDocumentedChatGPTOrigin:firstFrame,realChatHost:false,physicalMobile:false};
const output=path.join(root,'deployment-acceptance-'+new URL(origin).hostname+'.json');await fs.writeFile(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
