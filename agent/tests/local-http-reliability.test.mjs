import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createLocalHttpTools} from '../src/tools/local-http.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

async function fixture(t){
 const server=http.createServer((req,res)=>{
   if(req.url==='/redirect'){res.writeHead(302,{location:'https://example.invalid/exfiltrate'});res.end();return;}
   if(req.url==='/large'){res.writeHead(200,{'content-type':'text/plain'});res.end('x'.repeat(20000));return;}
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
   res.end(JSON.stringify({ok:true,path:req.url,method:req.method,cookie:req.headers.cookie??null}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return {server,base:'http://127.0.0.1:'+server.address().port};
}

test('read-only local GET returns bounded API response without cookies',async t=>{
 const f=await fixture(t);
 const probe=await createLocalHttpTools().get({url:f.base+'/api/tasks'});
 assert.equal(probe.status,200);
 assert.equal(probe.ok,true);
 assert.equal(probe.contentType,'application/json');
 assert.deepEqual(JSON.parse(probe.text),{ok:true,path:'/api/tasks',method:'GET',cookie:null});
});

test('local HTTP probe refuses nonlocal targets and URL credentials',async()=>{
 const tool=createLocalHttpTools();
 for(const url of ['https://127.0.0.1:4000/','http://localhost:4000/',
   'http://0.0.0.0:4000/','http://127.0.0.1:80/',
   'http://127.0.0.1:4000/?token=secret',
   'http://user:pw@127.0.0.1:4000/',
   'http://127.0.0.1:4000/#secret','file:///etc/passwd']) {
   await assert.rejects(tool.get({url}),e=>['LOCAL_HTTP_TARGET_DENIED','LOCAL_HTTP_URL_INVALID'].includes(e.code),url);
 }
});

test('local HTTP redirect is not followed and oversized reply fails closed',async t=>{
 const f=await fixture(t);
 const tprobe=createLocalHttpTools();
 const redirect=await tprobe.get({url:f.base+'/redirect'});
 assert.equal(redirect.redirectBlocked,true);
 assert.equal(redirect.ok,false);
 await assert.rejects(tprobe.get({url:f.base+'/large'}),e=>e.code==='LOCAL_HTTP_RESPONSE_TOO_LARGE');
});

test('long-running managed server does not block independent localhost read-only probe',async t=>{
 const f=await fixture(t);
 const c=await tempConfig();
 const runtime=await new AgentRuntime(c).init();
 t.after(async()=>{await runtime.close()});
 const long=await runtime.call('process.start',{
   executable:process.execPath,
   args:['-e','setInterval(()=>{},1000)'],
   cwd:c.__root,operationId:'fixture-server-kept-running-test'
 });
 try {
   assert.equal(long.status,'running');
   const result=await runtime.call('dev.http_probe',{url:f.base+'/api/tasks'});
   assert.equal(result.status,200);
   assert.equal(JSON.parse(result.text).ok,true);
   assert.equal(runtime.processManager.get(long.sessionId).status,'running');
 }finally{
   await runtime.call('process.terminate',{sessionId:long.sessionId,signal:'SIGTERM',operationId:'fixture-server-terminate-test'});
   await runtime.processManager.waitForExit(long.sessionId);
 }
});
