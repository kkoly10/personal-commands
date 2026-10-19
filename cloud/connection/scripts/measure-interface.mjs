import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {connectionMcpHandler} from '../src/mcp.mjs';
import {boundMcpHandler} from '../src/bound-mcp.mjs';
import catalog from '../tool-catalog.json' with {type:'json'};

// Source-contract measurement only. This fixture never submits an operation,
// contacts a real account or estimates model tokens/real-world success rates.
const deviceId=randomUUID(),rows=[{id:deviceId,platform:'darwin',status:'online',capabilities:catalog.map(t=>t.name)}];
const store={list:async()=>rows,describe:async()=>catalog,call:async()=>{throw Error('NO_EFFECTS_ALLOWED');}};
const options={defaultDeviceId:deviceId,deviceId,ownerToken:'synthetic-only'};
const handlers={'/legacy':connectionMcpHandler(store,options),'/hub':connectionMcpHandler(store,{...options,surface:'hub'}),'/native':await boundMcpHandler(store,options),'/specialist':await boundMcpHandler(store,{...options,toolNames:['filesystem.read','filesystem.write','git.status','terminal.exec']})};
const server=http.createServer((req,res)=>handlers[req.url](req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
 const surfaces={};
 for(const route of Object.keys(handlers)){
  const r=await fetch('http://127.0.0.1:'+server.address().port+route,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})}),text=await r.text();
  if(r.status!==200)throw Error('MEASUREMENT_FAILED');
  const body=JSON.parse(text.includes('data:')?text.split('\n').findLast(l=>l.startsWith('data:')).slice(5):text);
  surfaces[route.slice(1)]={tools:body.result.tools.length,toolDefinitionJsonBytes:Buffer.byteLength(JSON.stringify(body.result.tools))};
 }
 const argumentsNative={path:'/owned/example.txt'},wrapped={deviceId,tool:'filesystem.read',args:argumentsNative};
 console.log(JSON.stringify({fixture:'source MCP metadata; not deployed/client/model acceptance',surfaces,callArguments:{wrappedJsonBytes:Buffer.byteLength(JSON.stringify(wrapped)),nativeJsonBytes:Buffer.byteLength(JSON.stringify(argumentsNative))},nativeConnectionSetup:'Select/bind once per connection; each operation uses native tool arguments. Optional stable retry UUID is transport metadata.'},null,2));
}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
