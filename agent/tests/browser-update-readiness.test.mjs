import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {createBrowserHostedRegistry,browserHostedToolNames} from '../src/devices/browser-hosted-runtime.mjs';
import {tempConfig} from './helpers.mjs';
import {loadConfig} from '../src/config.mjs';

test('idle browser-only role observes absent desktop managers as unsupported and retains durable-state checks',async t=>{
 const config=await tempConfig({platform:'linux',runtimeRole:'browser-only-worker',mode:'full',enableBrowserControl:true,managedBrowserHeadless:true});
 const runtime=new AgentRuntime(config,{registryFactory:createBrowserHostedRegistry});
 t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 await runtime.init({pauseRoutines:true});
 assert.deepEqual([...runtime.registry.keys()].sort(),[...browserHostedToolNames].sort());
 const observed=await runtime.updateReadinessSnapshot();
 assert.equal(observed.counts.downloads,0);
 assert.equal(observed.counts.searches,0);
 assert.equal(observed.resourceState,'observed_idle');
 const quiesced=await runtime.tryQuiesceForUpdate();assert.equal(quiesced.decision,'quiesced');runtime.resumeAfterUpdateDeferral();
 runtime.registry.set('download.list',{name:'download.list'});
 assert.notEqual((await runtime.updateReadinessSnapshot()).resourceState,'observed_idle','a desktop tool leaked into the role must not inherit unsupported-manager exemptions');runtime.registry.delete('download.list');
 const sessionId=randomUUID();runtime.registry.browserSessions.sessions.set(sessionId,{id:sessionId,state:'ready',controller:'agent',operations:new Map(),downloads:new Map()});
 const busy=await runtime.updateReadinessSnapshot();assert.equal(busy.counts.browsers,1);assert.notEqual(busy.resourceState,'observed_idle');runtime.registry.browserSessions.sessions.delete(sessionId);
 const id=randomUUID(),directory=path.join(config.stateDir,'downloads');await fs.mkdir(directory,{recursive:true,mode:0o700});await fs.writeFile(path.join(directory,id+'.json'),JSON.stringify({id,status:'running'}),{mode:0o600});
 const legacy=await runtime.updateReadinessSnapshot();assert.notEqual(legacy.resourceState,'observed_idle','a durable unresolved desktop receipt must not disappear merely because its manager is unsupported');
 assert.notEqual((await runtime.tryQuiesceForUpdate()).decision,'quiesced');
});

test('the Linux service role cannot change the actual Mac or Windows desktop configuration',{skip:process.platform==='linux'?'This guard is exercised on actual desktop operating systems':false},async()=>{
 await assert.rejects(loadConfig({runtimeRole:'browser-only-worker'}),{code:'CONFIG_INVALID'});
});
