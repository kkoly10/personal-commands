import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import handler from '../api/index.mjs';
test('hosted browser entry accepts the platform-normalized slash form with the exact media CSP',async t=>{
 const previous=process.env.PC_BROWSER_RELAY_URL;process.env.PC_BROWSER_RELAY_URL='wss://relay.example.test/browser/v1/media';t.after(()=>{if(previous===undefined)delete process.env.PC_BROWSER_RELAY_URL;else process.env.PC_BROWSER_RELAY_URL=previous;});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 for(const path of ['/browser','/browser/']){
  const r=await fetch('http://127.0.0.1:'+server.address().port+path);assert.equal(r.status,200,path);assert.match(r.headers.get('content-type'),/^text\/html/);assert(r.headers.get('content-security-policy').includes('connect-src \'self\' wss://relay.example.test'));assert((await r.text()).includes('Take control'));assert.equal(r.headers.get('cache-control'),'no-store');
 }
});
