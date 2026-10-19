import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {ResourceArbiter,workspaceLease} from '../src/coordination/resource-arbiter.mjs';
import fs from 'node:fs/promises';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const request=(clientId,tool='terminal.exec',args={})=>({clientId,actorKind:'ai',tool,args,meta:{sideEffect:true}});

test('background job owner can continue development; another client cannot borrow that ownership',async()=>{
  const arbiter=new ResourceArbiter({maxWaitMs:30}),done=deferred();
  const workspace=path.resolve('owned-fixture');
  try{
    await arbiter.run(request('owner','process.start'),async lease=>{
      lease.retainUntil(done.promise,workspaceLease(workspace),{allowOwnerContinuation:true});
    });
    assert.equal(await arbiter.run(request('owner'),async()=>42),42);
    await assert.rejects(arbiter.run(request('other','terminal.exec',{clientId:'owner'}),async()=>assert.fail('borrowed ownership')),{code:'ACTION_RESOURCE_BUSY'});
    await assert.rejects(arbiter.run({...request('owner'),actorKind:'human'},async()=>assert.fail('borrowed actor')),{code:'ACTION_RESOURCE_BUSY'});
  }finally{done.resolve();await arbiter.whenIdle();}
});

test('owner continuation makes progress behind a waiter blocked by its own background job',async()=>{
  const arbiter=new ResourceArbiter({maxWaitMs:200}),done=deferred();
  try{
    await arbiter.run(request('owner','process.start'),async lease=>lease.retainUntil(done.promise,workspaceLease(path.resolve('owned-fixture')),{allowOwnerContinuation:true}));
    const other=arbiter.run(request('other'),async()=>9);
    const observed=other.then(value=>({value}),error=>({error}));
    assert.equal(await arbiter.run(request('owner'),async()=>7),7);
    done.resolve();assert.deepEqual(await observed,{value:9});
  }finally{done.resolve();await arbiter.whenIdle();}
});

test('ordinary same-owner foreground calls remain serialized and retained leases default to exclusive',async()=>{
  const arbiter=new ResourceArbiter({maxWaitMs:25}),gate=deferred();
  const first=arbiter.run(request('owner','ui.click_element'),async()=>gate.promise);
  try{await assert.rejects(arbiter.run(request('owner','ui.key'),async()=>assert.fail('overlapping UI')),{code:'ACTION_RESOURCE_BUSY'});}
  finally{gate.resolve();await first;}
  const done=deferred();
  try{
    await arbiter.run(request('owner','process.start'),async lease=>lease.retainUntil(done.promise,workspaceLease(path.resolve('owned-fixture'))));
    await assert.rejects(arbiter.run(request('owner'),async()=>assert.fail('implicit reentry')),{code:'ACTION_RESOURCE_BUSY'});
  }finally{done.resolve();await arbiter.whenIdle();}
});

test('runtime wires explicit cooperative server mode without accepting client identity in arguments',async()=>{
  const config=await tempConfig({platform:process.platform,mode:'full',enableHostShell:true});
  const runtime=await new AgentRuntime(config,{authenticateClient:async proof=>({verified:true,kind:'ai',clientId:proof})}).init();
  const owner=await runtime.connectClient('development-owner'),other=await runtime.connectClient('other-owner');
  runtime.coordinator.maxWaitMs=40;
  try{
    const server=await owner.call('process.start',{executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],cwd:config.__root,workspaceAccess:'owner_continuation'});
    await owner.call('process.read',{sessionId:server.sessionId});
    await owner.call('terminal.read',{sessionId:server.sessionId});
    assert.equal(runtime.coordinator.status.active,1,'Reading a running job acquired another lifetime lease');
    await owner.call('filesystem.write',{path:path.join(config.__root,'live-edit.txt'),content:'edited while server runs'});
    const checked=await owner.call('terminal.exec',{cwd:config.__root,command:process.platform==='win32'?"Write-Output 'cooperative-shell'":"printf cooperative-shell"});
    assert.equal(checked.exitCode,0);assert.match(checked.rendered,/cooperative-shell/);
    assert.equal(runtime.processManager.get(server.sessionId).status,'running');
    await assert.rejects(other.call('filesystem.write',{path:path.join(config.__root,'wrong-client'),content:'no'}),{code:'ACTION_RESOURCE_BUSY'});
    await assert.rejects(other.call('process.start',{executable:process.execPath,args:[],cwd:config.__root,clientId:'development-owner'}),{code:'INVALID_ARGUMENT'});
    await owner.call('process.terminate',{sessionId:server.sessionId});
  }finally{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});}
});
