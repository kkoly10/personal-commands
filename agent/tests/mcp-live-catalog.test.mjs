import test from 'node:test';
import assert from 'node:assert/strict';
import {InMemoryTransport,LATEST_PROTOCOL_VERSION} from '@modelcontextprotocol/server';
import {buildMcpServer} from '../src/mcp-server.mjs';

test('an existing MCP session learns changed, added and removed native tools after a runtime catalog update',async t=>{
 const descriptor=(name,inputSchema={type:'object',properties:{},additionalProperties:false})=>({name,description:'Owned live catalog fixture',inputSchema,meta:{annotations:{readOnlyHint:true}}});
 const listeners=new Set(),runtime={config:{version:'0.4.0'},registry:new Map([['fixture.alpha',descriptor('fixture.alpha')]]),onCatalogChanged:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);}};
 let generation=1;
 const server=buildMcpServer(runtime,{client:{call:async(name,args)=>({name,args,generation})}}),[peer,transport]=InMemoryTransport.createLinkedPair(),pending=new Map();let nextId=0,notifications=0;
 peer.onmessage=message=>{if(message.method==='notifications/tools/list_changed')notifications++;const waiter=pending.get(message.id);if(!waiter)return;pending.delete(message.id);clearTimeout(waiter.timer);if(message.error)waiter.reject(Error(JSON.stringify(message.error)));else waiter.resolve(message.result);};
 const request=(method,params={})=>new Promise((resolve,reject)=>{const id=++nextId,timer=setTimeout(()=>{pending.delete(id);reject(Error('Owned MCP request timed out'));},5000);pending.set(id,{resolve,reject,timer});void peer.send({jsonrpc:'2.0',id,method,params}).catch(reject);});
 t.after(async()=>{await server.close();await peer.close();});
 await server.connect(transport);await peer.start();
 const initialized=await request('initialize',{protocolVersion:LATEST_PROTOCOL_VERSION,capabilities:{},clientInfo:{name:'owned-live-catalog-test',version:'1'}});
 assert.equal(initialized.capabilities.tools.listChanged,true);await peer.send({jsonrpc:'2.0',method:'notifications/initialized'});
 assert((await request('tools/list')).tools.some(t=>t.name==='fixture.alpha'));
 const updated={type:'object',properties:{message:{type:'string'}},required:['message'],additionalProperties:false};
 runtime.registry=new Map([['fixture.alpha',descriptor('fixture.alpha',updated)],['fixture.beta',descriptor('fixture.beta')]]);generation++;for(const listener of listeners)listener();
 const listed=await request('tools/list');assert(listed.tools.some(t=>t.name==='fixture.beta'));assert.deepEqual(listed.tools.find(t=>t.name==='fixture.alpha').inputSchema.required,['message']);
 const result=await request('tools/call',{name:'fixture.alpha',arguments:{message:'new schema'}});assert.equal(JSON.parse(result.content[0].text).generation,2);
 runtime.registry.delete('fixture.alpha');for(const listener of listeners)listener();
 assert(!(await request('tools/list')).tools.some(t=>t.name==='fixture.alpha'));assert(notifications>0);
 await server.close();assert.equal(listeners.size,0);
});
