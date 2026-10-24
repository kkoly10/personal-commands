import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import handler from '../api/index.mjs';
import {serveBrowserEntry} from '../src/browser-entry.mjs';
test('hosted browser entry accepts the platform-normalized slash form with the exact media CSP',async t=>{
 const previous=process.env.PC_BROWSER_RELAY_URL;process.env.PC_BROWSER_RELAY_URL='wss://relay.example.test/browser/v1/media';t.after(()=>{if(previous===undefined)delete process.env.PC_BROWSER_RELAY_URL;else process.env.PC_BROWSER_RELAY_URL=previous;});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 for(const path of ['/browser','/browser/']){
  const r=await fetch('http://127.0.0.1:'+server.address().port+path);assert.equal(r.status,200,path);assert.match(r.headers.get('content-type'),/^text\/html/);assert(r.headers.get('content-security-policy').includes('connect-src \'self\' wss://relay.example.test'));assert((await r.text()).includes('Take control'));assert.equal(r.headers.get('cache-control'),'no-store');
 }
});
test('shared browser entry allows only the exact secure media origin and serves HEAD without a body',async t=>{
 let relayUrl='wss://relay.example.test/browser/v1/media';
 const server=http.createServer(async(req,res)=>{if(!await serveBrowserEntry(req,res,{relayUrl})){res.writeHead(404);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const origin='http://127.0.0.1:'+server.address().port;
 let response=await fetch(origin+'/browser/',{method:'HEAD'});assert.equal(response.status,200);assert.equal(await response.text(),'');assert(response.headers.get('content-security-policy').includes("connect-src 'self' wss://relay.example.test;"));
 for(relayUrl of [undefined,'ws://relay.example.test/media','https://relay.example.test','wss://credential:private@relay.example.test/media','wss://bad origin.test','data:text/plain,unsafe']){
  response=await fetch(origin+'/browser');assert.equal(response.status,200);assert(response.headers.get('content-security-policy').includes("connect-src 'self';"));
 }
 response=await fetch(origin+'/browser-other');assert.equal(response.status,404);
 response=await fetch(origin+'/browser',{method:'POST'});assert.equal(response.status,404);
});
