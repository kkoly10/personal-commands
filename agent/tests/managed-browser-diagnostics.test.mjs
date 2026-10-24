import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {setTimeout as delay} from 'node:timers/promises';import {BrowserSessions} from '../src/browser/sessions.mjs';
test('developer diagnostics explain a broken preview without returning request credentials or bodies', {timeout:45000},async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-diagnostics-'));
 const server=http.createServer((req,res)=>{if(req.url.startsWith('/api/missing')){res.writeHead(404);res.end('synthetic-private-response-body');return;}res.setHeader('content-type','text/html');res.end('<title>Developer diagnostics fixture</title><script>console.error("Preview route missing");fetch("/api/missing?token=synthetic-query-value",{headers:{Authorization:"Bearer synthetic-header-value"}});setTimeout(()=>{throw Error("Synthetic preview failure")},100)</script><p>Broken preview</p>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const manager=new BrowserSessions({stateDir,headless:true}),c={ownerClientId:'diagnostics-owner',actorKind:'ai'};
 t.after(async()=>{await manager.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(stateDir,{recursive:true,force:true});});
 const s=await manager.open({profileId:'uat-diagnostics',operationId:'open-diagnostics',url:'http://127.0.0.1:'+server.address().port},c),binding={sessionId:s.sessionId};
 let d;for(let i=0;i<50;i++){d=await manager.diagnostics(binding,c);if(d.entries.some(e=>e.kind==='http_error')&&d.entries.some(e=>e.kind==='exception'))break;await delay(50);}
 assert(d.entries.some(e=>e.kind==='console'&&e.message==='Preview route missing'));assert(d.entries.some(e=>e.kind==='http_error'&&e.status===404&&e.url.endsWith('/api/missing')));assert(d.entries.some(e=>e.kind==='exception'&&e.message.includes('Synthetic preview failure')));
 for(const value of ['synthetic-query-value','synthetic-header-value','synthetic-private-response-body'])assert(!JSON.stringify(d).includes(value));
 assert.equal(d.pageId,s.pageId);assert.equal(d.persistent,false);assert.equal(d.contentTrust,'UNTRUSTED_PAGE_DATA');
 await assert.rejects(manager.diagnostics(binding,{ownerClientId:'another-owner',actorKind:'ai'}),{code:'BROWSER_OWNER_MISMATCH'});
});
