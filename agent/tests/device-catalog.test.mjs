import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createMcpHandler} from '@modelcontextprotocol/server';
import {AgentRuntime} from '../src/runtime.mjs';
import {buildMcpServer} from '../src/mcp-server.mjs';
import {sourceDeviceCatalog} from '../src/devices/catalog.mjs';
import {tempConfig} from './helpers.mjs';

test('generated device catalog preserves every actual native MCP entry point and schema',async t=>{
 const config=await tempConfig({platform:'darwin'}),runtime=new AgentRuntime(config);
 const handler=createMcpHandler(()=>buildMcpServer(runtime));
 t.after(async()=>{runtime.closed=true;await handler.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const response=await handler.fetch(new Request('http://127.0.0.1/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':'2025-03-26'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})}));
 const text=await response.text();assert.equal(response.status,200,text);
 const wire=JSON.parse(text.startsWith('event:')||text.startsWith('data:')?text.split('\n').findLast(x=>x.startsWith('data:')).slice(5):text);
 const actual=wire.result.tools.filter(x=>!x.name.startsWith('devices.')).sort((a,b)=>a.name.localeCompare(b.name));
 const generated=sourceDeviceCatalog(runtime).sort((a,b)=>a.name.localeCompare(b.name));
 assert.deepEqual(generated.map(t=>t.name),actual.map(t=>t.name));
 // The SDK adds a JSON Schema dialect declaration to equivalent schemas.
 const contract=({$schema,...schema})=>schema;
 for(const expected of actual){const tool=generated.find(t=>t.name===expected.name);assert.deepEqual(contract(JSON.parse(JSON.stringify(tool.inputSchema))),contract(expected.inputSchema),expected.name);}
 const retained=JSON.parse(await fs.readFile(new URL('../../cloud/connection/tool-catalog.json',import.meta.url),'utf8'));
 assert.deepEqual(retained.map(x=>x.name).sort(),generated.map(x=>x.name).sort());
 for(const tool of generated){const written=retained.find(x=>x.name===tool.name);assert.deepEqual(written.inputSchema,tool.inputSchema,tool.name+' retained schema');assert.deepEqual(written.annotations,tool.annotations,tool.name+' annotations');}
 for(const name of ['agent.capabilities','task.run','routine.save','documents.read','ui.system_dialogs'])assert(generated.some(x=>x.name===name),name);
});
test('catalog generation refuses duplicate runtime and extra entry points',()=>{
 assert.throws(()=>sourceDeviceCatalog({listTools:()=>[{name:'agent.capabilities'}]}),/DEVICE_CATALOG_DUPLICATE/);
});
