import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import https from 'node:https';import {spawn} from 'node:child_process';
test('cloud executor announces after runtime startup without any local MCP request',{timeout:15000},async t=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-startup-'));const dir=path.join(state,'devices/cloud');await fs.mkdir(dir,{recursive:true});
 const cert=await fs.readFile(new URL('./fixtures/device-tls/test.crt',import.meta.url),'utf8'),key=await fs.readFile(new URL('./fixtures/device-tls/test.key',import.meta.url));
 let received;const announced=new Promise(resolve=>received=resolve);
 const server=https.createServer({cert,key},async(req,res)=>{if(req.url.endsWith('/announce')){const chunks=[];for await(const c of req)chunks.push(c);received(JSON.parse(Buffer.concat(chunks)));res.writeHead(200,{'content-type':'application/json'});res.end('{}');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const connection={url:'https://127.0.0.1:'+server.address().port,deviceId:'00000000-0000-4000-8000-000000000001',token:'synthetic-device-token',ca:cert};
 await fs.writeFile(path.join(dir,'owner.json'),JSON.stringify({url:connection.url,token:'synthetic-owner-token'}));await fs.writeFile(path.join(dir,'device.json'),JSON.stringify(connection));
 const factory=new URL('../src/factory.mjs',import.meta.url).href;
 const child=spawn(process.execPath,['--input-type=module','-e',`import {getRuntime} from ${JSON.stringify(factory)};await getRuntime();setTimeout(()=>{},30000);`],{cwd:state,windowsHide:true,env:{...process.env,USERPROFILE:state,HOME:state,AGENT_STATE_DIR:state,KILL_SWITCH_FILE:path.join(state,'KILL_SWITCH'),IDEMPOTENCY_FILE:path.join(state,'idempotency.jsonl'),AUDIT_LOG_FILE:path.join(state,'audit.jsonl'),HUMAN_VERIFICATION_GUARD_FILE:path.join(state,'guard.json'),LOCAL_MCP_TOKEN:'',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',AGENT_MODE:'developer',POLICY_PROFILE:'developer',ACCESS_SCOPE:'home',ENFORCE_AUTHORIZATION_PROFILE:'false'},stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',d=>stderr+=d);let timer;
 t.after(async()=>{clearTimeout(timer);if(child.exitCode===null){const closed=new Promise(resolve=>child.once('close',resolve));child.kill();await closed;}server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(state,{recursive:true,force:true});});
 const body=await Promise.race([announced,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('No startup announcement: '+stderr)),10000);})]);
 assert.equal(typeof body.session,'string');assert(body.capabilities.includes('system.info'));assert(body.tools.some(t=>t.name==='task.run'));
});
