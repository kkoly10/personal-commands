import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {signRelayTicket,verifyRelayTicket} from '../src/browser-tickets.mjs';
import {createBrowserRelay,browserOriginAllowed,chatgptSandboxOrigins} from '../src/browser-relay.mjs';
import {createBrowserService} from '../src/browser-service.mjs';
const secret='synthetic-media-secret-012345678901234567890',principal='a'.repeat(64),deviceId=randomUUID(),sessionId=randomUUID();
const claims=()=>({v:1,role:'agent',channelId:randomUUID(),deviceId,sessionId,principal,expiresAt:Date.now()+20000});
const next=ws=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>{ws.off('message',done);reject(Error('Timed out waiting for relay'));},3000);function done(bytes){clearTimeout(timer);resolve(JSON.parse(bytes));}ws.once('message',done);});
async function peer(url,ticket,origin){const ws=new WebSocket(url,{...(origin?{origin}:{}),perMessageDeflate:false});ws.on('error',()=>{});await once(ws,'open');const message=next(ws);ws.send(JSON.stringify({type:'authenticate',ticket}));return {ws,welcome:await message};}

test('connection tracing identifies an iPhone origin rejection and authenticated frame without logging tickets or page contents',{timeout:10000},async t=>{
 const events=[],relay=createBrowserRelay({secret,allowedOrigins:['https://owned.invalid'],onEvent:e=>events.push(e)}),url=await relay.listen();t.after(()=>relay.close());
 const rejected=new WebSocket(url,{origin:'null',headers:{'user-agent':'iPhone synthetic trace'}});rejected.on('error',()=>{});await once(rejected,'close').catch(()=>{});
 assert(events.some(e=>e.event==='upgrade_rejected'&&e.originKind==='opaque'&&e.client==='ios'));
 const custom=new WebSocket(url,{origin:'https://mobile_app.owned.invalid:9443',headers:{'user-agent':'iPhone synthetic trace'}});custom.on('error',()=>{});await once(custom,'close').catch(()=>{});assert(events.some(e=>e.event==='upgrade_rejected'&&e.originHost==='mobile_app.owned.invalid'&&e.originPort==='9443'));
 const c=claims(),a=await peer(url,signRelayTicket(secret,c)),v=await peer(url,signRelayTicket(secret,{...c,role:'viewer'}),'https://owned.invalid');
 const frame=next(v.ws);a.ws.send(JSON.stringify({type:'frame',frame:{sessionId,coordinateSpace:'page_viewport'},jpeg:'PRIVATE_FRAME_BYTES'}));await frame;
 assert(events.some(e=>e.event==='authenticated'&&e.role==='viewer'&&e.sessionId===sessionId));assert(events.some(e=>e.event==='first_frame_forwarded'&&e.sessionId===sessionId));
 const encoded=JSON.stringify(events);for(const excluded of [secret,'PRIVATE_FRAME_BYTES',signRelayTicket(secret,c),'iPhone synthetic trace'])assert(!encoded.includes(excluded));
 v.ws.close();a.ws.close();
});

test('ChatGPT generated sandbox origin can join only with an exact session ticket',{timeout:10000},async t=>{
 const relay=createBrowserRelay({secret,allowedOrigins:['https://*.web-sandbox.oaiusercontent.com']}),url=await relay.listen();t.after(()=>relay.close());
 const origin='https://mcp-app-49606f8bc84bff1aa46e6735106a1289e044c79645e71fd6.web-sandbox.oaiusercontent.com',c=claims();
 const a=await peer(url,signRelayTicket(secret,c));
 const viewer=await peer(url,signRelayTicket(secret,{...c,role:'viewer'}),origin);assert.equal(viewer.welcome.role,'viewer');
 viewer.ws.close();a.ws.close();
});

test('ChatGPT sandbox matching is explicit, one DNS label and HTTPS without extra URL components',()=>{
 const origin='https://mcp-app-123.web-sandbox.oaiusercontent.com',rules=[chatgptSandboxOrigins];
 assert.equal(browserOriginAllowed(origin,rules),true);
 assert.equal(browserOriginAllowed(origin,['https://web-sandbox.oaiusercontent.com']),false);
 assert.equal(browserOriginAllowed('https://owned.invalid',['https://owned.invalid']),true);
 for(const bad of ['null','https://web-sandbox.oaiusercontent.com','http://mcp-app-123.web-sandbox.oaiusercontent.com','wss://mcp-app-123.web-sandbox.oaiusercontent.com','https://mcp-app-123.web-sandbox.oaiusercontent.com:443','https://mcp-app-123.web-sandbox.oaiusercontent.com:8443','https://mcp-app-123.web-sandbox.oaiusercontent.com/','https://mcp-app-123.web-sandbox.oaiusercontent.com/path','https://mcp-app-123.web-sandbox.oaiusercontent.com?x=1','https://mcp-app-123.web-sandbox.oaiusercontent.com#x','https://user@mcp-app-123.web-sandbox.oaiusercontent.com','https://mcp-app-123.web-sandbox.oaiusercontent.com.evil.invalid','https://mcp-app-123.evilweb-sandbox.oaiusercontent.com','https://nested.mcp-app-123.web-sandbox.oaiusercontent.com','https://-bad.web-sandbox.oaiusercontent.com','https://bad-.web-sandbox.oaiusercontent.com','https://bad_name.web-sandbox.oaiusercontent.com','https://*.web-sandbox.oaiusercontent.com','https://'+'x'.repeat(64)+'.web-sandbox.oaiusercontent.com',undefined])assert.equal(browserOriginAllowed(bad,rules),false,String(bad));
});

test('the observed ChatGPT iPhone app origin is supported without accepting arbitrary underscore hosts',()=>{
 const host='asdk_app_6ad027bc797481919be6c462bdc937bf.web-sandbox.oaiusercontent.com',rules=[chatgptSandboxOrigins];
 assert.equal(browserOriginAllowed('https://'+host,rules),true);
 for(const bad of ['http://'+host,'https://'+host+':443','https://'+host+'/','https://user@'+host,'https://'+host+'.evil.invalid','https://nested.'+host,'https://asdk_app_'+ 'a'.repeat(31)+'.web-sandbox.oaiusercontent.com','https://asdk_app_'+ 'a'.repeat(33)+'.web-sandbox.oaiusercontent.com','https://asdk_app_'+ 'g'.repeat(32)+'.web-sandbox.oaiusercontent.com','https://other_app_6ad027bc797481919be6c462bdc937bf.web-sandbox.oaiusercontent.com'])assert.equal(browserOriginAllowed(bad,rules),false,bad);
});

test('the observed iPhone app origin still needs the correct single-use viewer ticket',{timeout:10000},async t=>{
 const relay=createBrowserRelay({secret,allowedOrigins:[chatgptSandboxOrigins]}),url=await relay.listen();t.after(()=>relay.close());
 const origin='https://asdk_app_6ad027bc797481919be6c462bdc937bf.web-sandbox.oaiusercontent.com',c=claims(),a=await peer(url,signRelayTicket(secret,c));
 const viewer=await peer(url,signRelayTicket(secret,{...c,role:'viewer'}),origin);assert.equal(viewer.welcome.role,'viewer');
 const replay=new WebSocket(url,{origin});replay.on('error',()=>{});await once(replay,'open');const closed=once(replay,'close');replay.send(JSON.stringify({type:'authenticate',ticket:signRelayTicket(secret,{...c,role:'viewer'})}));assert.equal((await closed)[0],1008);
 viewer.ws.close();a.ws.close();
});

test('an allowed ChatGPT sandbox without a valid session ticket still cannot authenticate',{timeout:10000},async t=>{
 const relay=createBrowserRelay({secret,allowedOrigins:[chatgptSandboxOrigins]}),url=await relay.listen();t.after(()=>relay.close());
 const ws=new WebSocket(url,{origin:'https://mcp-app-123.web-sandbox.oaiusercontent.com'});ws.on('error',()=>{});await once(ws,'open');const closed=once(ws,'close');
 ws.send(JSON.stringify({type:'authenticate',ticket:'synthetic-invalid-ticket'}));assert.equal((await closed)[0],1008);assert.equal(relay.channels.size,0);
});
test('relay tokens bind role, exact session/device/channel, signature and bounded expiry',()=>{
 const c=claims(),token=signRelayTicket(secret,c);assert.deepEqual(verifyRelayTicket(secret,token),c);
 for(const changed of [token+'x',Buffer.from(JSON.stringify({...c,role:'viewer'})).toString('base64url')+'.'+token.split('.')[1]])assert.throws(()=>verifyRelayTicket(secret,changed),{code:'BROWSER_RELAY_TICKET_INVALID'});
 assert.throws(()=>verifyRelayTicket(secret,token,{now:c.expiresAt}),{code:'BROWSER_RELAY_TICKET_INVALID'});
 for(const c2 of [{...c,role:'human'},{...c,expiresAt:Date.now()+1000000},{...c,actor:'human'}])assert.throws(()=>signRelayTicket(secret,c2));
});
test('real WebSockets relay only the bound pair; token replay and cross-session pairing close',{timeout:15000},async t=>{
 const relay=createBrowserRelay({secret,allowedOrigins:['https://owned.invalid']}),url=await relay.listen();t.after(()=>relay.close());const c=claims();
 const a=await peer(url,signRelayTicket(secret,c)),viewer=new WebSocket(url,{origin:'https://owned.invalid'});viewer.on('error',()=>{});await once(viewer,'open');const welcome=next(viewer),joined=next(a.ws);viewer.send(JSON.stringify({type:'authenticate',ticket:signRelayTicket(secret,{...c,role:'viewer'})}));assert.equal((await welcome).role,'viewer');assert.equal((await joined).connected,true);
 const delivered=next(a.ws);viewer.send(JSON.stringify({type:'request',id:1,action:'control',args:{controller:'human'}}));assert.equal((await delivered).action,'control');
 const frame=next(viewer);a.ws.send(JSON.stringify({type:'frame',frame:{sessionId,coordinateSpace:'page_viewport'},jpeg:'synthetic'}));assert.equal((await frame).jpeg,'synthetic');
 const replay=new WebSocket(url);replay.on('error',()=>{});await once(replay,'open');const closed=once(replay,'close');replay.send(JSON.stringify({type:'authenticate',ticket:signRelayTicket(secret,{...c,role:'viewer'})}));assert.equal((await closed)[0],1008);
 const crossed=new WebSocket(url);crossed.on('error',()=>{});await once(crossed,'open');const crossedClosed=once(crossed,'close');crossed.send(JSON.stringify({type:'authenticate',ticket:signRelayTicket(secret,{...c,role:'viewer',sessionId:randomUUID()})}));assert.equal((await crossedClosed)[0],1008);
 const left=next(a.ws);viewer.close();assert.equal((await left).connected,false);a.ws.close();
});
test('relay rejects wrong origin before authentication and limits channel capacity',{timeout:10000},async t=>{
 const relay=createBrowserRelay({secret,allowedOrigins:['https://owned.invalid'],maxChannels:1}),url=await relay.listen();t.after(()=>relay.close());
 const rejected=new WebSocket(url,{origin:'https://other.invalid'});rejected.on('error',()=>{});const close=once(rejected,'close').catch(()=>null);await close;
 const a=await peer(url,signRelayTicket(secret,claims()));assert.equal(a.welcome.role,'agent');const b=new WebSocket(url);b.on('error',()=>{});await once(b,'open');const stopped=once(b,'close');b.send(JSON.stringify({type:'authenticate',ticket:signRelayTicket(secret,claims())}));assert.equal((await stopped)[0],1008);a.ws.close();
});
test('explicit broker routing preserves native contracts and keeps all viewer authority in _meta',async()=>{
 const calls=[],localId=randomUUID(),cloudId=randomUUID(),caps=['browser.executors','browser.session.open','browser.session.status','browser.session.observe','browser.session.act','browser.viewer.connect'];
 const rows=[{id:localId,platform:'darwin',status:'online',label:'Mac',capabilities:caps},{id:cloudId,platform:'linux',status:'online',label:'Cloud',capabilities:caps}];
 const store={list:async()=>rows,call:async a=>{calls.push(a);if(a.tool==='browser.executors')return {executors:[{available:true,viewerRelayConfigured:true,mediaProfile:'viewport-jpeg-wss-v1'}]};if(a.tool==='browser.viewer.connect'){const c=verifyRelayTicket(secret,a.args.agentToken);return {connected:true,channelId:c.channelId};}return {sessionId,state:'ready',controller:'agent',leaseEpoch:1};}};
 const service=createBrowserService(store,{ownerToken:'synthetic-owner',cloudDeviceId:cloudId,relayUrl:'wss://owned.invalid/browser/v1/media',relaySecret:secret});
 const result=await service.workspace({execution:'cloud',profileId:'dev',operationId:'open-dev-test',url:'https://example.com'});
 assert.equal(result.structuredContent.clientConnection,'not_observed');assert.equal(result.structuredContent.clientRendering,'not_observed');
 const opening=calls.find(c=>c.tool==='browser.session.open');assert.equal(opening.deviceId,cloudId);assert.equal(opening.args.execution,'local');assert(!Object.hasOwn(opening.args,'deviceId'));assert.equal(verifyRelayTicket(secret,result._meta['pc/browser'].viewerToken).role,'viewer');assert(!JSON.stringify(result.content).includes('viewerToken'));assert(!JSON.stringify(result.structuredContent).includes(result._meta['pc/browser'].viewerToken));
 await service.call('browser.session.status',{execution:'local',deviceId:localId,sessionId});assert.equal(calls.at(-1).deviceId,localId);
 await assert.rejects(service.call('browser.session.status',{execution:'local',deviceId:cloudId,sessionId}),{code:'BROWSER_EXECUTOR_MISMATCH'});
 await assert.rejects(service.call('browser.session.status',{execution:'cloud',deviceId:localId,sessionId}),{code:'BROWSER_EXECUTOR_REQUIRED'});
 await assert.rejects(service.call('browser.session.status',{execution:'local',sessionId}),{code:'BROWSER_EXECUTOR_REQUIRED'});
});
test('unconfigured media cannot open a browser, and uncertain effects keep their exact receipt without fallback',async()=>{
 const target=randomUUID(),requestId=randomUUID(),caps=['browser.executors','browser.session.open','browser.session.status','browser.session.observe','browser.session.act','browser.viewer.connect'],calls=[];let ready=false;
 const store={list:async()=>[{id:target,status:'online',platform:'linux',capabilities:caps}],call:async a=>{calls.push(a);return a.tool==='browser.executors'?{executors:[{available:true,viewerRelayConfigured:ready,mediaProfile:'viewport-jpeg-wss-v1'}]}:{pending:true,requestId};}};
 const service=createBrowserService(store,{ownerToken:'fixture-owner',cloudDeviceId:target,relayUrl:'wss://fixture.invalid/browser/v1/media',relaySecret:secret});
 const args={execution:'cloud',operationId:'unknown-open-test',profileId:'owned',url:'https://example.com'};
 await assert.rejects(service.workspace(args),{code:'BROWSER_VIEWER_NOT_READY'});assert.equal(calls.filter(c=>c.tool==='browser.session.open').length,0);ready=true;
 await assert.rejects(service.workspace(args),e=>e.code==='BROWSER_OPERATION_PENDING'&&e.requestId===requestId&&e.deviceId===target&&e.effectOutcome==='unknown');assert.equal(calls.filter(c=>c.tool==='browser.session.open').length,1);
});
test('explicit same-device recovery exposes blank-navigation requirement without replay or executor migration',async()=>{
 const target=randomUUID(),caps=['browser.executors','browser.session.open','browser.session.status','browser.session.observe','browser.session.act','browser.viewer.connect'],calls=[];
 const store={list:async()=>[{id:target,status:'online',platform:'linux',capabilities:caps}],call:async a=>{calls.push(a);if(a.tool==='browser.viewer.connect')return {connected:true,channelId:verifyRelayTicket(secret,a.args.agentToken).channelId};return {sessionId,state:'ready',controller:'human',recovery:{needsNavigation:true}};}};
 const service=createBrowserService(store,{ownerToken:'fixture-owner',cloudDeviceId:target,relayUrl:'wss://fixture.invalid/browser/v1/media',relaySecret:secret});const result=await service.recover({execution:'cloud',sessionId,operationId:'recover-fixture-test'});
 assert.deepEqual(result.structuredContent.recovery,{needsNavigation:true,previousEffectsReplayed:false,sameDevice:true});assert.equal(calls[0].tool,'browser.session.recover');assert.equal(calls[0].deviceId,target);assert(!calls.some(c=>c.tool==='browser.session.open'||c.tool==='browser.session.act'));
});
