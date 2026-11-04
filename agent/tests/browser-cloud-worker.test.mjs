import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {tempConfig} from './helpers.mjs';
import {createBrowserCloudWorker,probeBrowserWorker} from '../src/browser/cloud-worker.mjs';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {browserError} from '../src/browser/chromium.mjs';

test('browser worker reuses verified hub identity, real startup canary and exact browser-only dispatch',{timeout:60000},async t=>{
  const config=await tempConfig({mode:'full',enableBrowserControl:true,managedBrowserHeadless:true});
  const connection={url:'https://connection.invalid',deviceId:randomUUID(),token:randomBytes(32).toString('base64url')},principal=createHash('sha256').update('synthetic-owner').digest('hex');
  let announced,completed;
  let cloud;const fixture=http.createServer((_req,res)=>res.end('<title>Owned cloud worker fixture</title><input aria-label="Cloud note">'));
  // Install teardown before startup can reject. Every owned resource still
  // receives cleanup if browser startup or another cleanup step fails.
  t.after(async()=>{const failures=[];for(const cleanup of [()=>cloud?.close(),async()=>{fixture.closeAllConnections();if(fixture.listening)await new Promise((resolve,reject)=>fixture.close(error=>error?reject(error):resolve()));},()=>fs.rm(config.__root,{recursive:true,force:true})])try{await cleanup();}catch(error){failures.push(error);}if(failures.length)throw new AggregateError(failures,'Owned cloud worker test cleanup incomplete');});
  await new Promise((resolve,reject)=>{fixture.once('error',reject);fixture.listen(0,'127.0.0.1',resolve);});
  const request=async(_c,route,{body}={})=>{if(route.endsWith('/announce'))announced=body;else if(route.endsWith('/result'))completed=body;return {ok:true};};
  cloud=await createBrowserCloudWorker({config,connection,stateDir:path.join(config.__root,'device'),request});
  assert.equal(cloud.readiness.semanticInput,true);assert.equal(cloud.readiness.frameRecorded,false);
  await cloud.announce();assert.equal(announced.tools.length,13);assert(announced.capabilities.every(n=>n==='system.health'||/^browser\./.test(n)));for(const name of ['browser.session.select_page','browser.session.diagnostics'])assert(announced.capabilities.includes(name));
  assert(!JSON.stringify(announced).includes(connection.token));
  const execute=async(tool,args,who=principal)=>{completed=null;await cloud.worker.execute({id:randomUUID(),principal:who,tool,args,deadline:Date.now()+15000});return completed.result;};
  assert.equal((await execute('shell.exec',{command:'echo forbidden'})).error.code,'BROWSER_WORKER_TOOL_UNAVAILABLE');
  assert.equal((await execute('task.run',{})).error.code,'BROWSER_WORKER_TOOL_UNAVAILABLE');
  assert.equal((await execute('browser.executors',{},'forged-human')).error.code,'DEVICE_PRINCIPAL_INVALID');
  const opened=await execute('browser.session.open',{profileId:'cloud-owned',operationId:'cloud-open-fixture',url:'http://127.0.0.1:'+fixture.address().port});assert.equal(opened.state,'ready');
  const observed=await execute('browser.session.observe',{sessionId:opened.sessionId});assert(observed.nodes.some(n=>n.role==='textbox'));
  assert.equal((await execute('browser.session.close',{sessionId:opened.sessionId})).state,'closed');
});

test('failed actual browser startup does not announce ready or leave the runtime mutex held',{timeout:30000},async()=>{
  const config=await tempConfig({mode:'full',enableBrowserControl:true,managedBrowserHeadless:true});
  const connection={url:'https://connection.invalid',deviceId:randomUUID(),token:randomBytes(32).toString('base64url')};let requests=0;
  try{
    await assert.rejects(createBrowserCloudWorker({config,connection,stateDir:path.join(config.__root,'device'),request:async()=>{requests++;},probe:()=>probeBrowserWorker({executable:path.join(config.__root,'missing-browser')})}),{code:'BROWSER_NOT_INSTALLED'});
    assert.equal(requests,0);
    const retry=await createBrowserCloudWorker({config,connection,stateDir:path.join(config.__root,'device'),request:async()=>({})});await retry.close();
  }finally{await fs.rm(config.__root,{recursive:true,force:true});}
});

test('canary cleanup attempts its owned server and root after shutdown rejection while preserving the actual startup error',async t=>{
 const config=await tempConfig(),shutdown=BrowserSessions.prototype.shutdown,createServer=http.createServer;let app,stateDir;
 t.after(async()=>{BrowserSessions.prototype.shutdown=shutdown;http.createServer=createServer;app?.closeAllConnections();if(app?.listening)await new Promise(resolve=>app.close(resolve));if(stateDir)await fs.rm(stateDir,{recursive:true,force:true});await fs.rm(config.__root,{recursive:true,force:true});});
 http.createServer=(...args)=>{app=createServer(...args);return app;};
 BrowserSessions.prototype.shutdown=async function(...args){stateDir=this.config.stateDir;await shutdown.apply(this,args);throw Object.assign(Error('owned post-shutdown failure'),{code:'OWNED_SHUTDOWN_FAILURE'});};
 await assert.rejects(probeBrowserWorker({executable:path.join(config.__root,'missing-owned-browser')}),error=>error.code==='BROWSER_NOT_INSTALLED'&&error.cleanupErrors?.includes('OWNED_SHUTDOWN_FAILURE'));
 assert.equal(app.listening,false);await assert.rejects(fs.stat(stateDir),{code:'ENOENT'});
});

test('browser worker retries one disposable startup only after complete cleanup, never after a post-open failure',async()=>{
 const open=BrowserSessions.prototype.open,observe=BrowserSessions.prototype.observe,shutdown=BrowserSessions.prototype.shutdown,roots=[];
 try{
  BrowserSessions.prototype.open=async function(){roots.push(this.config.stateDir);throw browserError(roots.length===1?'BROWSER_START_TIMEOUT':'BROWSER_CONNECTION_UNAVAILABLE');};
  await assert.rejects(probeBrowserWorker(),{code:'BROWSER_CONNECTION_UNAVAILABLE'});
  assert.equal(roots.length,2);assert.notEqual(roots[0],roots[1]);
  for(const root of roots)await assert.rejects(fs.stat(root),{code:'ENOENT'});

  roots.length=0;
  BrowserSessions.prototype.open=async function(){roots.push(this.config.stateDir);return {sessionId:'synthetic-open'};};
  BrowserSessions.prototype.observe=async()=>{throw browserError('BROWSER_CONNECTION_UNAVAILABLE');};
  await assert.rejects(probeBrowserWorker(),{code:'BROWSER_CONNECTION_UNAVAILABLE'});
  assert.equal(roots.length,1);await assert.rejects(fs.stat(roots[0]),{code:'ENOENT'});
  roots.length=0;
  BrowserSessions.prototype.open=async function(){roots.push(this.config.stateDir);throw browserError('BROWSER_START_TIMEOUT');};
  BrowserSessions.prototype.shutdown=async()=>{throw browserError('BROWSER_CLEANUP_UNCONFIRMED');};
  await assert.rejects(probeBrowserWorker(),error=>error.code==='BROWSER_START_TIMEOUT'&&error.cleanupErrors?.includes('BROWSER_CLEANUP_UNCONFIRMED'));
  assert.equal(roots.length,1);await assert.rejects(fs.stat(roots[0]),{code:'ENOENT'});
  BrowserSessions.prototype.shutdown=shutdown;
  roots.length=0;
  BrowserSessions.prototype.open=async function(){roots.push(this.config.stateDir);throw browserError('BROWSER_PROCESS_REPLACED');};
  await assert.rejects(probeBrowserWorker(),{code:'BROWSER_PROCESS_REPLACED'});
  assert.equal(roots.length,1);
 }finally{BrowserSessions.prototype.open=open;BrowserSessions.prototype.observe=observe;BrowserSessions.prototype.shutdown=shutdown;}
});
