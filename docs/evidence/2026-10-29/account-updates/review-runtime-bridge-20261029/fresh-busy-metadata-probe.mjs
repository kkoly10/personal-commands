import fs from 'node:fs/promises';import path from 'node:path';import {fork} from 'node:child_process';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {RuntimeBridge,currentRuntimeChild} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/devices/runtime-bridge.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),config=await tempConfig(),children=[];
const bridge=await new RuntimeBridge({config,deviceToken:'owned-fixture-device-token-123456',stateDir:path.join(config.__root,'intents'),verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:sha('live-readiness')}),spawnChild:(...args)=>{const c=fork(...args);children.push(c);return c;}}).init();
try{
 await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease('live'));
 const initial=bridge.activeRuntimeMetadata();assert.equal(initial.readiness.counts.processes,0);
 const principal='a'.repeat(64);await bridge.call('process.start',{executable:'node',cwd:config.__root,args:['-e','setTimeout(()=>{},900)'],operationId:'owned-readiness-process'},{clientId:'hub-'+principal,deviceJob:{requestId:'live-readiness-process',deadline:Date.now()+5000,principal}});
 const busy=(await bridge.refreshActiveRuntimeMetadata()).metadata;assert.equal(busy.readiness.counts.processes,1);assert.equal(busy.pid,initial.pid);assert.notEqual(busy.observedAt,initial.observedAt);
 assert.equal((await bridge.retire()).decision,'defer');
 let idle;const deadline=Date.now()+5000;while(Date.now()<deadline){idle=(await bridge.refreshActiveRuntimeMetadata()).metadata;if(idle.readiness.counts.processes===0)break;await new Promise(r=>setTimeout(r,30));}
 assert.equal(idle.readiness.counts.processes,0);assert.equal((await bridge.retire()).decision,'retired');
 console.log(JSON.stringify({probe:'fresh_metadata_observes_real_retained_process',initialProcesses:0,busyProcesses:busy.readiness.counts.processes,finalProcesses:idle.readiness.counts.processes,sameChildPid:busy.pid===initial.pid,observedAtChanged:true,retirementWhileBusy:'defer',retirementAfterExit:'retired'}));
}finally{bridge.controlWatcher?.close();for(const c of children)if(c.exitCode===null&&!c.killed)c.kill();await Promise.all(children.map(c=>c.exitCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r))));assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});}