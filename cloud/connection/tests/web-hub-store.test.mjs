import test from 'node:test';
import assert from 'node:assert/strict';
import {WebHubStore} from '../src/web-hub-store.mjs';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {issueWebSession,handleWebApp} from '../src/web-app.mjs';

const key='synthetic-owner-key-no-real-secret';
test('preview upstream is a fixed HTTPS origin, not a client-selected proxy',()=>{
 for(const url of ['http://hub.invalid','https://user:pass@hub.invalid','https://hub.invalid/other','https://hub.invalid/?key=synthetic','https://hub.invalid/#fragment'])assert.throws(()=>new WebHubStore({url,ownerToken:key}),/WEB_HUB_ORIGIN_INVALID/);
});
test('existing hub adapters preserve exact device, request, principal and schema without database credentials',async()=>{
 const requests=[],store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async(url,init)=>{requests.push({url,init});const value=url.endsWith('/admin/devices')?{devices:[{id:'owned'}]}:url.endsWith('/mcp/hub')?{result:{content:[{type:'text',text:JSON.stringify({deviceId:'owned'})},{type:'text',text:JSON.stringify({tools:[{name:'filesystem.read'}]})}]}}:{ok:true};return new Response(JSON.stringify(value));}});
 assert.deepEqual(await store.list(),[{id:'owned'}]);assert.deepEqual(await store.describe('owned'),[{name:'filesystem.read'}]);
 const command={deviceId:'owned',requestId:'same-id',tool:'filesystem.read',args:{path:'café'},principal:'server-assigned'};await store.call(command);await store.receipt('owned','same-id');await store.invite({label:'Owned fixture',platform:'win32'});
 assert.deepEqual(JSON.parse(requests[2].init.body),command);assert.deepEqual(JSON.parse(requests[3].init.body),{deviceId:'owned',requestId:'same-id'});
 for(const request of requests){assert.equal(request.init.headers.authorization,'Bearer '+key);assert.equal(request.init.redirect,'error');assert(!request.url.includes(key));}
});
test('lost upstream write replies retain the original receipt identity and are never retried',async()=>{
 let attempts=0;const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>{attempts++;throw Error('PRIVATE_TRANSPORT_DETAIL');}});
 await assert.rejects(store.call({deviceId:'owned',requestId:'original'}),error=>error.effectOutcome==='unknown'&&error.requestId==='original'&&error.deviceId==='owned'&&!error.message.includes('PRIVATE_TRANSPORT_DETAIL'));assert.equal(attempts,1);
});
test('development browser operations use the existing authenticated broker without copying its relay signing secret',async()=>{
 const requests=[],deviceId=randomUUID(),sessionId=randomUUID(),meta={execution:'local',deviceId,sessionId,url:'wss://relay.example.test/browser/v1/media',viewerToken:'SYNTHETIC_VIEWER_TICKET'};
 const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async(url,init)=>{const body=JSON.parse(init.body);requests.push({url,init,body});return Response.json({jsonrpc:'2.0',id:body.id,result:body.params.name==='browser.workspace.executors'?{structuredContent:{executors:[{execution:'cloud',deviceId:'owned-cloud'}],cloudConfigured:true}}:{structuredContent:{sessionId},_meta:{'pc/browser':meta}}});}});
 const browser=store.browserService();assert.equal((await browser.executors()).executors[0].execution,'cloud');
 const original={execution:'local',deviceId,profileId:'owned',url:'https://example.com',operationId:'same-opening-operation'};
 assert.deepEqual((await browser.workspace(original))._meta['pc/browser'],meta);
 await browser.viewer({execution:'local',deviceId,sessionId});await browser.recover({execution:'local',deviceId,sessionId,operationId:'same-recovery-operation'});
 assert.deepEqual(requests.map(r=>r.body.params.name),['browser.workspace.executors','browser.workspace','browser.viewer.renew','browser.workspace.recover']);
 assert.deepEqual(requests[1].body.params.arguments,original);
 for(const r of requests){assert.equal(r.url,'https://hub.invalid/mcp/browser');assert.equal(r.init.headers.authorization,'Bearer '+key);assert.equal(r.init.redirect,'error');assert(!r.url.includes(key));}
});

test('saved profiles use the same authenticated broker and reject a different executor without attaching a viewer',async()=>{
 const deviceId=randomUUID(),sessionId=randomUUID(),args={execution:'local',deviceId},requests=[];let value={execution:'local',deviceId,profiles:[{sessionId,profileId:'owner-workspace',state:'ready'}]};const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async(url,init)=>{requests.push({url,init,body:JSON.parse(init.body)});return Response.json({result:{structuredContent:value}});}});
 assert.deepEqual(await store.browserService().profiles(args),value);assert.equal(requests[0].body.params.name,'browser.workspace.profiles');assert.deepEqual(requests[0].body.params.arguments,args);assert.equal(requests[0].init.headers.authorization,'Bearer '+key);
 for(const changed of [{...value,deviceId:randomUUID()},{...value,execution:'cloud'},{...value,profiles:null}]){value=changed;await assert.rejects(store.browserService().profiles(args),/BROWSER_BROKER_RESPONSE_INVALID/);}
});

test('a closed viewer lifecycle passes the broker without viewer authority and cannot close a different panel',async()=>{
 const deviceId=randomUUID(),sessionId=randomUUID(),args={execution:'local',deviceId,sessionId};let value={structuredContent:{execution:'local',deviceId,sessionId,state:'closed',viewerAvailable:false,error:{code:'BROWSER_SESSION_CLOSED'}}};const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>Response.json({result:value})});
 assert.deepEqual(await store.browserService().viewer(args),value);for(const changed of [{...value.structuredContent,sessionId:randomUUID()},{...value.structuredContent,deviceId:randomUUID()},{...value.structuredContent,execution:'cloud'}]){value={structuredContent:changed};await assert.rejects(store.browserService().viewer(args),/BROWSER_BROKER_RESPONSE_INVALID/);}
});
test('broker protocol errors, pending native receipts and lost replies never silently become a completed or repeated browser action',async()=>{
 const deviceId=randomUUID(),requestId=randomUUID(),args={execution:'local',deviceId,profileId:'owned',url:'https://example.com',operationId:'same-opening-operation'};
 let attempts=0;const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>{attempts++;return Response.json({result:{isError:true,content:[{type:'text',text:JSON.stringify({error:{code:'BROWSER_OPERATION_PENDING'},deviceId,requestId,effectOutcome:'unknown'})}]}});}});
 await assert.rejects(store.browserService().workspace(args),e=>e.code==='BROWSER_OPERATION_PENDING'&&e.deviceId===deviceId&&e.requestId===requestId&&e.effectOutcome==='unknown');assert.equal(attempts,1);
 for(const value of [{error:{message:'PRIVATE_DETAIL'}},{result:{}},{result:{structuredContent:{executors:null}}}]){store.fetch=async()=>Response.json(value);await assert.rejects(store.browserService().executors(),/BROWSER_BROKER_RESPONSE_INVALID/);}
 store.fetch=async()=>{attempts++;throw Error('PRIVATE_DETAIL');};await assert.rejects(store.browserService().workspace(args),/CONNECTION_DATABASE_UNAVAILABLE/);assert.equal(attempts,2);
 store.fetch=async()=>Response.json({result:{structuredContent:{sessionId:randomUUID()},_meta:{'pc/browser':{execution:'local',deviceId:randomUUID(),sessionId:randomUUID(),viewerToken:'SYNTHETIC'}}}});await assert.rejects(store.browserService().workspace(args),/BROWSER_BROKER_RESPONSE_INVALID/);
});
test('actual web routes keep account guards ahead of the existing-hub browser broker and preserve its response shape',async t=>{
 let brokerCalls=0;const deviceId=randomUUID(),sessionId=randomUUID();
 const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async(url,init)=>{
  brokerCalls++;assert.equal(url,'https://hub.invalid/mcp/browser');const body=JSON.parse(init.body);
  return Response.json({jsonrpc:'2.0',id:body.id,result:body.params.name==='browser.workspace.executors'?{structuredContent:{executors:[{execution:'cloud',deviceId}],cloudConfigured:true}}:body.params.name==='browser.workspace.profiles'?{structuredContent:{execution:'local',deviceId,profiles:[{profileId:'saved-owner',sessionId,state:'ready'}]}}:{structuredContent:{sessionId},_meta:{'pc/browser':{execution:'local',deviceId,sessionId,url:'wss://relay.example.test/browser/v1/media',viewerToken:'SYNTHETIC'}}}});
 }});
 let origin;const server=http.createServer((req,res)=>handleWebApp(req,res,{store,ownerToken:key,publicUrl:'https://hub.invalid',origin,development:true}));await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 assert.equal((await fetch(origin+'/app/api/browser/executors')).status,401);assert.equal(brokerCalls,0);
 const headers={cookie:'pc_workspace='+issueWebSession(key).value,'x-pc-account':'connection_key'};
 assert.equal((await fetch(origin+'/app/api/browser/executors',{headers:{...headers,'x-pc-account':randomUUID()}})).status,401);assert.equal(brokerCalls,0);
 const result=await fetch(origin+'/app/api/browser/executors',{headers});assert.equal(result.status,200);assert.equal((await result.json()).executors[0].execution,'cloud');assert.equal(brokerCalls,1);
 const options={method:'POST',headers:{...headers,origin,'content-type':'application/json'}};
 assert.equal((await fetch(origin+'/app/api/browser/workspace',{...options,body:JSON.stringify({execution:'local',deviceId})})).status,400);assert.equal(brokerCalls,1);
 const opened=await fetch(origin+'/app/api/browser/workspace',{...options,body:JSON.stringify({execution:'local',deviceId,profileId:'owned',url:'https://example.com',operationId:'same-opening-operation'})});assert.equal(opened.status,200);assert.equal((await opened.json())._meta['pc/browser'].sessionId,sessionId);assert.equal(brokerCalls,2);
 const profiles=await fetch(origin+'/app/api/browser/profiles',{...options,body:JSON.stringify({execution:'local',deviceId})});assert.equal(profiles.status,200);assert.deepEqual((await profiles.json()).profiles,[{profileId:'saved-owner',sessionId,state:'ready'}]);assert.equal(brokerCalls,3);
});
test('browser broker readback rejects independently changed target/session fields and missing viewer evidence',async()=>{
 const deviceId=randomUUID(),sessionId=randomUUID(),args={execution:'local',deviceId,sessionId};
 const valid={structuredContent:{sessionId},_meta:{'pc/browser':{execution:'local',deviceId,sessionId,url:'wss://relay.example.test/browser/v1/media',viewerToken:'SYNTHETIC'}}};
 let result=structuredClone(valid);const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>Response.json({result})});
 assert.deepEqual((await store.browserService().viewer(args))._meta,valid._meta);
 const corruptions=[r=>{r._meta['pc/browser'].deviceId=randomUUID();},r=>{r._meta['pc/browser'].execution='cloud';},r=>{r._meta['pc/browser'].sessionId=r.structuredContent.sessionId=randomUUID();},r=>{delete r._meta['pc/browser'].viewerToken;},r=>{delete r._meta;},r=>{r.structuredContent.sessionId=randomUUID();}];
 for(const corrupt of corruptions){result=structuredClone(valid);corrupt(result);await assert.rejects(store.browserService().viewer(args),/BROWSER_BROKER_RESPONSE_INVALID/);}
});
test('SSE catalogs are parsed structurally; missing/failed metadata cannot become an empty supported catalog',async()=>{
 const good={result:{content:[{type:'text',text:JSON.stringify({tools:[{name:'filesystem.read'}]})}]}};
 const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>new Response('event: message\r\ndata: '+JSON.stringify(good)+'\r\n\r\n')});assert.equal((await store.describe('owned'))[0].name,'filesystem.read');
 for(const value of [{result:{content:[]}},{result:{isError:true,content:[]}},{error:{message:'PRIVATE'}}]){store.fetch=async()=>new Response(JSON.stringify(value));await assert.rejects(store.describe('owned'),/DEVICE_CATALOG_UNAVAILABLE/);}
});
test('saved-profile and closed-lifecycle broker readbacks retain their exact target without issuing viewer authority',async()=>{
 const deviceId=randomUUID(),sessionId=randomUUID(),args={execution:'local',deviceId,sessionId};
 let result={structuredContent:{execution:'local',deviceId,profiles:[{sessionId,profileId:'owner-existing',state:'ready'}]}};
 const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>Response.json({result})});
 assert.equal((await store.browserService().profiles({execution:'local',deviceId})).profiles[0].sessionId,sessionId);
 result.structuredContent.deviceId=randomUUID();await assert.rejects(store.browserService().profiles(args),/BROWSER_BROKER_RESPONSE_INVALID/);
 result={structuredContent:{execution:'local',deviceId,sessionId,state:'closed',viewerAvailable:false,error:{code:'BROWSER_SESSION_CLOSED'}}};
 assert.equal((await store.browserService().viewer(args)).structuredContent.state,'closed');
 result.structuredContent.sessionId=randomUUID();await assert.rejects(store.browserService().viewer(args),/BROWSER_BROKER_RESPONSE_INVALID/);
 result.structuredContent.sessionId=sessionId;result._meta={'pc/browser':{viewerToken:'SYNTHETIC_FORBIDDEN_AUTHORITY'}};await assert.rejects(store.browserService().viewer(args),/BROWSER_BROKER_RESPONSE_INVALID/);
});
test('saved-profile HTTP discovery remains behind authentication and the exact observed account scope',async t=>{
 const deviceId=randomUUID();let calls=0;
 const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>{calls++;return Response.json({result:{structuredContent:{execution:'local',deviceId,profiles:[]}}});}});
 let origin;const server=http.createServer((req,res)=>handleWebApp(req,res,{store,ownerToken:key,publicUrl:'https://hub.invalid',origin,development:true}));await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const options={method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({execution:'local',deviceId})};
 assert.equal((await fetch(origin+'/app/api/browser/profiles',options)).status,401);assert.equal(calls,0);
 options.headers.cookie='pc_workspace='+issueWebSession(key).value;options.headers['x-pc-account']='different-account';assert.equal((await fetch(origin+'/app/api/browser/profiles',options)).status,401);assert.equal(calls,0);
 options.headers['x-pc-account']='connection_key';const r=await fetch(origin+'/app/api/browser/profiles',options);assert.equal(r.status,200);assert.deepEqual(await r.json(),{execution:'local',deviceId,profiles:[]});assert.equal(calls,1);
});
test('deployed app API selects the existing-hub adapter with no database credentials; old routes keep their configuration contract',async t=>{
 const names=['PC_WEB_UPSTREAM_URL','PC_OWNER_TOKEN','PC_DB_TRANSPORT','PC_SUPABASE_URL','PC_SUPABASE_KEY'];
 const previous=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 for(const name of names)delete process.env[name];process.env.PC_WEB_UPSTREAM_URL='https://hub.invalid';process.env.PC_OWNER_TOKEN=key;
 t.after(()=>{for(const [name,value]of Object.entries(previous))if(value===undefined)delete process.env[name];else process.env[name]=value;});
 let queried=0;t.mock.method(WebHubStore.prototype,'list',async()=>{queried++;return [{id:randomUUID(),label:'Owned fixture',platform:'win32',status:'online',capabilities:[]}];});
 const {default:handler}=await import('../api/index.mjs?web-upstream='+randomUUID());
 const server=http.createServer((req,res)=>handler(req,res));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const origin='http://127.0.0.1:'+server.address().port,cookie='pc_workspace='+issueWebSession(key).value;
 const response=await fetch(origin+'/app/api/devices',{headers:{cookie}});assert.equal(response.status,200);assert.equal((await response.json()).devices[0].label,'Owned fixture');assert.equal(queried,1);
 const mcp=await fetch(origin+'/mcp/hub',{headers:{authorization:'Bearer '+key}});assert.equal((await mcp.json()).error.code,'CONNECTION_NOT_CONFIGURED');assert.equal(queried,1);
});
