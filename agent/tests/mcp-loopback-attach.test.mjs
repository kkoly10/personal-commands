import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {Readable,Writable} from 'node:stream';
import {loopbackMcpEndpoint,runLoopbackProxy} from '../scripts/mcp-loopback-proxy.mjs';

async function fixture(t,handler){
 const server=http.createServer(handler);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return 'http://127.0.0.1:'+server.address().port+'/mcp';
}
async function run(endpoint,requests,readToken=()=> 'owned-fixture-token'){
 let text='';
 await runLoopbackProxy({endpoint,readToken,input:Readable.from(requests.map(r=>JSON.stringify(r)+'\n')),output:new Writable({write(chunk,_encoding,done){text+=chunk;done();}})});
 return text.trim().split('\n').filter(Boolean).map(JSON.parse);
}
const request={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'system.health',arguments:{}}};
test('loopback attach rejects nonlocal endpoints before accessing credentials',async()=>{
 for(const endpoint of ['https://127.0.0.1:8790/mcp','http://example.invalid/mcp','http://192.168.1.2:8790/mcp','http://user:pw@127.0.0.1:8790/mcp','http://127.0.0.1:8790/mcp?x=y','http://127.0.0.1:8790/mcp#x','http://127.0.0.1:8790/other']){
  let reads=0;
  await assert.rejects(run(endpoint,[request],()=>{reads++;return 'synthetic';}),{code:'MCP_LOOPBACK_URL_INVALID'});
  assert.equal(reads,0);
 }
 assert.equal(loopbackMcpEndpoint('http://localhost:8790/mcp').hostname,'127.0.0.1');
 assert.equal(loopbackMcpEndpoint('http://[::1]:8790/mcp').hostname,'[::1]');
});
test('stdio attach forwards one exact authenticated request and handles JSON and SSE responses',async t=>{
 const seen=[];
 const endpoint=await fixture(t,async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const message=JSON.parse(raw);seen.push(message);
  assert.equal(req.url,'/mcp');assert.equal(req.headers.authorization,'Bearer owned-fixture-token');
  const reply=JSON.stringify({jsonrpc:'2.0',id:message.id,result:{ok:true}});
  res.setHeader('content-type',message.id===1?'application/json':'text/event-stream');
  res.end(message.id===1?reply:'data: '+reply+'\n\n');
 });
 const other={...request,id:2};
 const responses=await run(endpoint,[request,other]);
 assert.deepEqual(seen.sort((a,b)=>a.id-b.id),[request,other]);
 assert.deepEqual(responses.sort((a,b)=>a.id-b.id),[1,2].map(id=>({jsonrpc:'2.0',id,result:{ok:true}})));
});
test('redirects and lost replies never resend bearer or repeat the effect',async t=>{
 let destinationCalls=0,attempts=0;
 const target=await fixture(t,(_req,res)=>{destinationCalls++;res.end('{}');});
 const endpoint=await fixture(t,(req,res)=>{
  attempts++;
  req.resume();
  if(attempts===1){res.writeHead(302,{location:target});res.end();}else req.socket.destroy();
 });
 const first=await run(endpoint,[request]);
 assert.equal(first[0].error.message,'Loopback MCP HTTP 302');assert.equal(destinationCalls,0);
 const second=await run(endpoint,[request]);
 assert.match(second[0].error.message,/reconcile an uncertain effect/);assert.equal(attempts,2);
});
