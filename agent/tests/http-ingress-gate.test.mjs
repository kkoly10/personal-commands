import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createHttpIngressGate} from '../apps/mcp-http/src/ingress.mjs';
test('live SSE response defers supervisor replacement and idle admission is gated before shutdown',async t=>{
 const gate=createHttpIngressGate();const server=http.createServer((req,res)=>{if(!gate.enter(req,res))return;if(req.url==='/stream'){res.writeHead(200,{'content-type':'text/event-stream'});res.write('data: owned fixture\n\n');}else res.end('ready');});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});const origin='http://127.0.0.1:'+server.address().port;
 const abort=new AbortController(),stream=await fetch(origin+'/stream',{signal:abort.signal});assert.equal(stream.status,200);assert.equal(gate.status().activeResponses,1);assert.deepEqual(gate.prepare(),{decision:'defer',reason:'SUPERVISOR_CLIENT_SESSION_ACTIVE'});
 abort.abort();await stream.body.cancel().catch(()=>{});for(let i=0;i<100&&gate.status().activeResponses;i++)await new Promise(resolve=>setTimeout(resolve,10));
 const paused=gate.prepare();assert.equal(paused.decision,'quiesced');assert.equal((await fetch(origin)).status,503);paused.resume();assert.equal((await fetch(origin)).status,200);
});
