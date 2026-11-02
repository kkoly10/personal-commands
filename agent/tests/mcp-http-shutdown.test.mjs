import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {createHttpShutdown,httpShutdownTimeoutMs} from '../apps/mcp-http/src/shutdown.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};

test('only an actual Mac GUI preservation runtime uses the shorter service-compatible deadline',()=>{
 assert.equal(httpShutdownTimeoutMs({},'darwin'),8000);assert.equal(httpShutdownTimeoutMs({platform:'darwin',managedBrowserHeadless:false},'darwin'),8000);
 assert.equal(httpShutdownTimeoutMs({platform:'darwin'},'win32'),30000);assert.equal(httpShutdownTimeoutMs({platform:'win32'},'darwin'),30000);assert.equal(httpShutdownTimeoutMs({managedBrowserHeadless:true},'darwin'),30000);assert.equal(httpShutdownTimeoutMs({},'linux'),30000);
});

test('actual HTTP launcher awaits slow runtime persistence before exiting after fast listener close',{timeout:15000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-http-shutdown-')),receipt=path.join(root,'receipt.txt');
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const factoryUrl=new URL('../src/factory.mjs',import.meta.url).href,indexUrl=new URL('../apps/mcp-http/src/index.mjs',import.meta.url).href,stub=path.join(root,'factory.mjs'),entry=path.join(root,'entry.mjs');
 await fs.writeFile(stub,`import fs from 'node:fs';import {setTimeout as delay} from 'node:timers/promises';export async function getRuntime(){return {config:{mcpHost:'127.0.0.1',mcpPort:0,localMcpToken:'owned-disposable-fixture',mode:'full',allowedRoots:[${JSON.stringify(root)}]},close:async()=>{fs.appendFileSync(${JSON.stringify(receipt)},'start\\n');await delay(250);fs.appendFileSync(${JSON.stringify(receipt)},'persisted-and-detached\\n');}};}`);
 await fs.writeFile(entry,`import {registerHooks} from 'node:module';registerHooks({resolve(s,c,n){const r=n(s,c);return r.url===${JSON.stringify(factoryUrl)}?{...r,url:${JSON.stringify(pathToFileURL(stub).href)}}:r;}});await import(${JSON.stringify(indexUrl)});setTimeout(()=>{process.emit('SIGTERM');process.emit('SIGINT');process.emit('SIGTERM');},40);`);
 const child=spawn(process.execPath,[entry],{stdio:['ignore','pipe','pipe'],windowsHide:true});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
 const outcome=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));});
 assert.equal(outcome.code,0,stderr);assert.equal(outcome.signal,null);assert.match(stdout,/MCP HTTP listening/);
 const lines=(await fs.readFile(receipt,'utf8')).trim().split('\n');assert.deepEqual(lines,['start','persisted-and-detached'],'one slow runtime teardown must finish before production launcher exits');
});

test('one shutdown waits for both stages in either order, including reentrant signals',async t=>{
 for(const first of ['http','runtime'])await t.test(first,async()=>{
  const runtimeDone=deferred(),httpDone=deferred(),exits=[],calls=[];let shutdown,reentrant;
  shutdown=createHttpShutdown({runtime:{close:()=>{calls.push('runtime');return runtimeDone.promise;}},server:{close:callback=>{calls.push('http');reentrant=shutdown();httpDone.promise.then(()=>callback());}},exit:code=>exits.push(code),timeoutMs:1000});
  const pending=shutdown();assert.equal(shutdown(),pending);await delay(10);assert.equal(reentrant,pending);
  (first==='http'?httpDone:runtimeDone).resolve();await delay(10);assert.deepEqual(exits,[]);
  (first==='http'?runtimeDone:httpDone).resolve();const result=await pending;
  assert.equal(result.exitCode,0);assert.equal(result.reasonCode,'HTTP_SHUTDOWN_COMPLETE');assert.deepEqual(result.stages,{http:'fulfilled',runtime:'fulfilled'});assert.deepEqual(exits,[0]);assert.deepEqual(calls.sort(),['http','runtime']);
 });
});

test('a failed stage waits for the other stage and exits nonzero without exposing exception data',async t=>{
 for(const failed of ['http','runtime','sync-runtime','sync-http'])await t.test(failed,async()=>{
  const other=deferred(),exits=[],messages=[],secret=Error('PRIVATE_FIXTURE_ERROR_NOT_FOR_LOGS');
  const runtime={close:()=>{if(failed==='sync-runtime')throw secret;return failed==='runtime'?Promise.reject(secret):other.promise;}};
  const server={close:callback=>{if(failed==='sync-http')throw secret;if(failed==='http')callback(secret);else other.promise.then(()=>callback());}};
  const shutdown=createHttpShutdown({runtime,server,exit:code=>exits.push(code),report:message=>messages.push(message),timeoutMs:1000}),pending=shutdown();
  await delay(15);assert.deepEqual(exits,[]);other.resolve();const result=await pending;
  assert.equal(result.exitCode,1);assert.equal(result.reasonCode,'HTTP_SHUTDOWN_FAILED');assert.deepEqual(exits,[1]);assert.equal(messages.length,1);assert(!messages[0].includes(secret.message));
 });
});

test('a bounded deadline reports unfinished stages and never exits successfully or exits twice',async t=>{
 for(const stuck of ['http','runtime','both'])await t.test(stuck,async()=>{
  const runtimeDone=deferred(),httpDone=deferred(),exits=[],messages=[];
  const shutdown=createHttpShutdown({runtime:{close:()=>runtimeDone.promise},server:{close:callback=>{httpDone.promise.then(()=>callback());}},exit:code=>exits.push(code),report:message=>messages.push(message),timeoutMs:40});
  const pending=shutdown();if(stuck!=='http'&&stuck!=='both')httpDone.resolve();if(stuck!=='runtime'&&stuck!=='both')runtimeDone.resolve();
  const result=await pending;assert.equal(result.exitCode,1);assert.equal(result.reasonCode,'HTTP_SHUTDOWN_TIMEOUT');assert.equal(result.stages[stuck==='both'?'http':stuck],'pending');assert.deepEqual(exits,[1]);assert.equal(messages.length,1);
  runtimeDone.resolve();httpDone.resolve();await delay(10);assert.deepEqual(exits,[1]);assert.equal(shutdown(),pending);
 });
});

test('an exit callback failure cannot start or exit teardown twice',async()=>{
 let exits=0;const expected=Error('owned exit callback failure');const shutdown=createHttpShutdown({runtime:{close:async()=>{}},server:{close:callback=>callback()},exit:()=>{exits++;throw expected;},timeoutMs:1000});
 const pending=shutdown();await assert.rejects(pending,error=>error===expected);assert.equal(shutdown(),pending);await delay(10);assert.equal(exits,1);
});

test('a deferred close result is an unconfirmed shutdown rather than successful retirement',async()=>{
 const exits=[];const shutdown=createHttpShutdown({runtime:{close:async()=>({closed:false,decision:'defer'})},server:{close:callback=>callback()},exit:code=>exits.push(code),report:()=>{},timeoutMs:1000});
 const result=await shutdown();assert.equal(result.exitCode,1);assert.equal(result.reasonCode,'HTTP_SHUTDOWN_FAILED');assert.equal(result.stages.runtime,'rejected');assert.deepEqual(exits,[1]);
});

test('an installed HTTP host keeps draining after its deadline and exits only on confirmed retirement',async()=>{
 const retired=deferred(),exits=[],messages=[];let closes=0;
 const runtime={installedHost:{retireOrphanedSupervisor:()=>{closes++;return retired.promise;}},close:()=>{throw Error('Busy ordinary close must not be used');}};
 const shutdown=createHttpShutdown({runtime,server:{close:callback=>callback()},exit:code=>exits.push(code),report:message=>messages.push(message),timeoutMs:30}),pending=shutdown();
 await delay(60);assert.deepEqual(exits,[]);assert.equal(closes,1);assert(messages.some(m=>m.includes('HTTP_SHUTDOWN_WAITING_FOR_IDLE')));
 retired.resolve({closed:true});const result=await pending;assert.equal(result.exitCode,0);assert.deepEqual(exits,[0]);assert.equal(shutdown(),pending);
});

test('real HTTP and owned AgentRuntime finish delayed session persistence and release both authorities',async t=>{
 const config=await tempConfig({managedBrowserHeadless:true}),runtime=await new AgentRuntime(config).init(),manager=runtime.registry.browserSessions;await manager.init();
 const marker=path.join(config.__root,'persisted-and-detached.txt'),original=manager.shutdown.bind(manager),exits=[];manager.shutdown=async(...args)=>{await delay(120);await original(...args);await fs.writeFile(marker,'completed');};
 const server=http.createServer((_req,res)=>res.end('owned fixture'));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await runtime.close();server.closeAllConnections();if(server.listening)await new Promise(r=>server.close(r));await fs.rm(config.__root,{recursive:true,force:true});});
 const shutdown=createHttpShutdown({runtime,server,exit:code=>exits.push(code),timeoutMs:3000}),pending=shutdown();await delay(20);assert.deepEqual(exits,[]);await pending;
 assert.equal(await fs.readFile(marker,'utf8'),'completed');assert.deepEqual(exits,[0]);assert.equal(server.listening,false);assert.equal(runtime.authority.server,null);assert.equal(runtime.authority.lockFile,null);assert.equal(manager.authority.server,null);assert.equal(manager.authority.lockFile,null);
});
