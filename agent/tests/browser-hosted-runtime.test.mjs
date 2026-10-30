import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createBrowserHostedRegistry,browserHostedToolNames,assertBrowserHostedTool} from '../src/devices/browser-hosted-runtime.mjs';

test('the trusted Linux role exposes exactly browser tools and health without host or administrator capability creep',async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-hosted-registry-'));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 const config={stateDir,platform:'linux',runtimeRole:'browser-only-worker',mode:'full',enableBrowserControl:true,managedBrowserHeadless:true,managedBrowserMaxSessions:20};
 const registry=createBrowserHostedRegistry(config,{readiness:()=>({semanticInput:true,viewportCapture:true,source:'owned-synthetic-probe'})});
 assert.deepEqual([...registry.keys()].sort(),[...browserHostedToolNames].sort());assert.equal(registry.browserSessions.maxSessions,1);
 for(const name of ['filesystem.read','process.exec','shell.exec','system.admin.exec','ui.snapshot','task.run','workflow.run','routine.run']){assert.equal(registry.has(name),false);assert.throws(()=>assertBrowserHostedTool(name),{code:'BROWSER_WORKER_TOOL_UNAVAILABLE'});}
 for(const name of browserHostedToolNames)assert.equal(assertBrowserHostedTool(name),name);
 const observed=await registry.get('system.health').handler();assert.equal(observed.role,'browser-only-worker');assert.equal(observed.readiness.semanticInput,true);assert.equal(observed.cloudMediaQualified,false);assert.equal(observed.cloudRecoveryQualified,false);
});
test('an offered role string, desktop platform, non-headless browser or disabled browser cannot select the Linux service registry',()=>{
 const valid={stateDir:os.tmpdir(),platform:'linux',runtimeRole:'browser-only-worker',mode:'full',enableBrowserControl:true,managedBrowserHeadless:true};
 for(const changes of [{runtimeRole:'desktop'},{platform:'win32'},{platform:'darwin'},{mode:'developer'},{enableBrowserControl:false},{managedBrowserHeadless:false}])assert.throws(()=>createBrowserHostedRegistry({...valid,...changes}),{code:'BROWSER_WORKER_CONFIGURATION_INVALID'});
});
