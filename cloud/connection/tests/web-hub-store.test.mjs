import test from 'node:test';
import assert from 'node:assert/strict';
import {WebHubStore} from '../src/web-hub-store.mjs';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {issueWebSession} from '../src/web-app.mjs';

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
test('SSE catalogs are parsed structurally; missing/failed metadata cannot become an empty supported catalog',async()=>{
 const good={result:{content:[{type:'text',text:JSON.stringify({tools:[{name:'filesystem.read'}]})}]}};
 const store=new WebHubStore({url:'https://hub.invalid',ownerToken:key,fetchImpl:async()=>new Response('event: message\r\ndata: '+JSON.stringify(good)+'\r\n\r\n')});assert.equal((await store.describe('owned'))[0].name,'filesystem.read');
 for(const value of [{result:{content:[]}},{result:{isError:true,content:[]}},{error:{message:'PRIVATE'}}]){store.fetch=async()=>new Response(JSON.stringify(value));await assert.rejects(store.describe('owned'),/DEVICE_CATALOG_UNAVAILABLE/);}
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
