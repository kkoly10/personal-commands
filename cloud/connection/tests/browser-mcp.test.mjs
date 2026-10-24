import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {browserMcpHandler,browserResourceUri,legacyBrowserResourceUri,previousBrowserResourceUri,phoneBrowserResourceUri,reconnectBrowserResourceUri} from '../src/browser-mcp.mjs';
import {verifyRelayTicket} from '../src/browser-tickets.mjs';
const secret='synthetic-relay-secret-012345678901234567890';
test('actual MCP preserves structuredContent, hidden viewer metadata, app resource/CSP and executor schemas',async t=>{
 const deviceId=randomUUID(),sessionId=randomUUID(),calls=[],caps=['browser.executors','browser.session.open','browser.session.status','browser.session.observe','browser.session.act','browser.viewer.connect'];
 const store={list:async()=>[{id:deviceId,label:'Cloud fixture',status:'online',platform:'linux',capabilities:caps}],call:async a=>{calls.push(a);if(a.tool==='browser.executors')return {executors:[{available:true,viewerRelayConfigured:true,mediaProfile:'viewport-jpeg-wss-v1'}]};if(a.tool==='browser.viewer.connect')return {connected:true,channelId:verifyRelayTicket(secret,a.args.agentToken).channelId};return {sessionId,state:'ready',controller:'agent',leaseEpoch:1};}};
 const handler=browserMcpHandler(store,{ownerToken:'synthetic-owner',cloudDeviceId:deviceId,relayUrl:'wss://relay.owned.invalid/browser/v1/media',relaySecret:secret});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const rpc=async(method,params={})=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/mcp/browser',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const text=await r.text();return JSON.parse(text.includes('data:')?text.split('\n').findLast(s=>s.startsWith('data:')).slice(5):text);};
 const tools=(await rpc('tools/list')).result.tools,open=tools.find(t=>t.name==='browser.workspace');assert.equal(open._meta.ui.resourceUri,browserResourceUri);assert.equal(tools.find(t=>t.name==='browser.session.open').inputSchema.properties.execution.enum.join(','),'local,cloud');assert.equal(tools.find(t=>t.name==='browser.viewer.renew')._meta.ui.visibility[0],'app');
 const resource=(await rpc('resources/read',{uri:browserResourceUri})).result.contents[0];assert.equal(resource.mimeType,'text/html;profile=mcp-app');assert(resource.text.includes('Take control'));assert.deepEqual(resource._meta.ui.csp.connectDomains,['wss://relay.owned.invalid']);
 assert(resource.text.includes('Press Shift+Tab'));assert.equal(browserResourceUri,'ui://personal-commands/browser/v5.html');for(const uri of [legacyBrowserResourceUri,previousBrowserResourceUri,phoneBrowserResourceUri,reconnectBrowserResourceUri])assert.equal((await rpc('resources/read',{uri})).result.contents[0].text,resource.text);
 assert.deepEqual(resource._meta['openai/widgetCSP'].connect_domains,resource._meta.ui.csp.connectDomains);for(const name of ['browser.viewer.renew','browser.workspace.executors','browser.workspace.recover']){const meta=tools.find(t=>t.name===name)._meta;assert.equal(meta['openai/widgetAccessible'],true);assert.equal(meta['openai/visibility'],'private');assert.deepEqual(meta.ui.visibility,['app']);}
 const response=(await rpc('tools/call',{name:'browser.workspace',arguments:{execution:'cloud',profileId:'owned',operationId:'owned-cloud-open',url:'https://example.com'}})).result;
 assert.equal(response.structuredContent.deviceId,deviceId);assert.equal(verifyRelayTicket(secret,response._meta['pc/browser'].viewerToken).role,'viewer');assert(!JSON.stringify(response.content).includes(response._meta['pc/browser'].viewerToken));assert(!JSON.stringify(response).includes('synthetic-owner'));assert(!JSON.stringify(response).includes(secret));
 const count=calls.length;await rpc('tools/call',{name:'browser.workspace',arguments:{execution:'local',deviceId,profileId:'owned',operationId:'owned-cloud-open',url:'https://example.com',actor:'human'}});assert.equal(calls.length,count);
});
