import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {PROTOCOL_VERSION_META_KEY,CLIENT_CAPABILITIES_META_KEY,SUBSCRIPTION_ID_META_KEY} from '@modelcontextprotocol/server';
import {createClientHttpHandler} from '../src/client-http.mjs';

// The pinned SDK's modern subscription protocol, separate from its legacy
// LATEST_PROTOCOL_VERSION initialization handshake, is revision 2026-07-28.
const revision='2026-07-28';
const descriptor=(name,required=false)=>({name,description:'Owned HTTP catalog fixture',inputSchema:{type:'object',properties:required?{message:{type:'string'}}:{},...(required?{required:['message']}:{ }),additionalProperties:false},meta:{annotations:{readOnlyHint:true}}});
async function fixture(t){
 const listeners=new Set(),token='owned-http-fixture-credential-123456789';let connects=0,generation=1,revoked=false;
 const principal={clientId:'owned-ai',kind:'ai',generation:1};
 const runtime={config:{version:'0.4.0'},catalogGeneration:1,registry:new Map([['fixture.alpha',descriptor('fixture.alpha')]]),
  clientRegistry:{authenticate:value=>{if(value!==token||revoked)throw Error('synthetic forbidden');return principal;},restoreSavedOwner:identity=>{if(revoked||identity.generation!==principal.generation)throw Error('synthetic revoked');return principal;}},
  onCatalogChanged:listener=>{listeners.add(listener);return ()=>listeners.delete(listener);},
  connectClient:async()=>{connects++;await new Promise(resolve=>setTimeout(resolve,5));return {call:async(name,args)=>({name,args,generation}),revoke:()=>{}};}
 };
 const handler=createClientHttpHandler(runtime),server=http.createServer((req,res)=>{void handler(req,res).catch(()=>{res.writeHead(500);res.end();});});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await handler.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 let id=1;
 const request=(method,params={},options={})=>fetch('http://127.0.0.1:'+server.address().port+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':revision,'mcp-method':method,...(method==='tools/call'?{'mcp-name':params.name}:{})},body:JSON.stringify({jsonrpc:'2.0',id:id++,method,params:{...params,_meta:{[PROTOCOL_VERSION_META_KEY]:revision,[CLIENT_CAPABILITIES_META_KEY]:{}}}}),...options});
 const rpc=async(method,params={})=>{const response=await request(method,params),text=await response.text();assert.equal(response.status,200,text);const result=response.headers.get('content-type').includes('text/event-stream')?JSON.parse(text.split('\n').filter(line=>line.startsWith('data:')).at(-1).slice(5)):JSON.parse(text);assert(!result.error,JSON.stringify(result));return result.result;};
 const change=registry=>{runtime.registry=registry;runtime.catalogGeneration++;generation++;for(const listener of listeners)listener();};
 return {runtime,listeners,handler,request,rpc,change,connects:()=>connects,revoke:()=>{revoked=true;}};
}
async function frames(response){
 assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/event-stream/);const reader=response.body.getReader();let buffer='';
 return {reader,next:async()=>{for(;;){const end=buffer.indexOf('\n\n');if(end>=0){const frame=buffer.slice(0,end);buffer=buffer.slice(end+2);const data=frame.split('\n').find(line=>line.startsWith('data:'));if(data)return JSON.parse(data.slice(5));continue;}let timer;const part=await Promise.race([reader.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Owned HTTP subscription frame timed out')),3000);})]).finally(()=>clearTimeout(timer));if(part.done)throw Error('Owned subscription closed before expected notification');buffer+=new TextDecoder().decode(part.value);}}};
}

test('actual HTTP subscription and authenticated client survive catalog swaps on one event bus',{timeout:10000},async t=>{
 const f=await fixture(t),abort=new AbortController();t.after(()=>abort.abort());
 // Force simultaneous first requests: only one authenticated connection/bus
 // may be installed for this principal generation.
 const [response,initial]=await Promise.all([f.request('subscriptions/listen',{notifications:{toolsListChanged:true}},{signal:abort.signal}),f.rpc('tools/list')]);
 assert(initial.tools.some(tool=>tool.name==='fixture.alpha'));const stream=await frames(response);const ack=await stream.next();assert.equal(ack.method,'notifications/subscriptions/acknowledged');assert.equal(ack.params.notifications.toolsListChanged,true);const subscriptionId=ack.params._meta[SUBSCRIPTION_ID_META_KEY];assert.equal(f.connects(),1);
 f.change(new Map([['fixture.alpha',descriptor('fixture.alpha',true)],['fixture.beta',descriptor('fixture.beta')]]));
 const first=await stream.next();assert.equal(first.method,'notifications/tools/list_changed');assert.equal(first.params._meta[SUBSCRIPTION_ID_META_KEY],subscriptionId);
 const changed=await f.rpc('tools/list');assert(changed.tools.some(tool=>tool.name==='fixture.beta'));assert.deepEqual(changed.tools.find(tool=>tool.name==='fixture.alpha').inputSchema.required,['message']);
 const call=await f.rpc('tools/call',{name:'fixture.alpha',arguments:{message:'new schema'}});assert.equal(JSON.parse(call.content[0].text).generation,2);assert.equal(f.connects(),1);
 f.change(new Map([['fixture.beta',descriptor('fixture.beta')]]));assert.equal((await stream.next()).params._meta[SUBSCRIPTION_ID_META_KEY],subscriptionId);assert(!(await f.rpc('tools/list')).tools.some(tool=>tool.name==='fixture.alpha'));assert.equal(f.connects(),1);
 abort.abort();await stream.reader.cancel().catch(()=>{});await f.handler.close();assert.equal(f.listeners.size,0);
});

test('an already-open HTTP subscription closes on revocation before publishing another catalog notification',{timeout:10000},async t=>{
 const f=await fixture(t),abort=new AbortController();t.after(()=>abort.abort());const stream=await frames(await f.request('subscriptions/listen',{notifications:{toolsListChanged:true}},{signal:abort.signal}));await stream.next();
 f.revoke();f.change(new Map([['fixture.private',descriptor('fixture.private')]]));
 const complete=await stream.next();assert.equal(complete.result.resultType,'complete');assert.equal(complete.method,undefined);assert.equal(f.listeners.size,0);await stream.reader.cancel().catch(()=>{});
});
