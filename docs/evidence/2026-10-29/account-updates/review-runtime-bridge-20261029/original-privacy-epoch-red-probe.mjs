import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {AgentRuntime} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/runtime.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
const config=await tempConfig(),runtime=await new AgentRuntime(config).init();
try{
 clearInterval(runtime.killWatcher);
 const task=await runtime.tasks.begin({clientId:'local-review',operationId:'completed-proof',fingerprint:'f',steps:1});
 await runtime.tasks.update(task.id,{status:'completed',completedSteps:1});
 let entered,release;const blocked=new Promise(r=>{release=r;}),whenEntered=new Promise(r=>{entered=r;});
 const read=runtime.tasks._read.bind(runtime.tasks);runtime.tasks._read=async(...args)=>{entered();await blocked;return read(...args);};
 const generationBefore=runtime.privacy.generation;
 const pending=runtime.tryQuiesceForUpdate();await whenEntered;
 runtime.privacy.setRemote(true);runtime.privacy.setRemote(false);
 release();const quiesced=await pending;
 runtime.tasks._read=read;
 const retired=await runtime.retireForUpdate(quiesced.permit);
 console.log(JSON.stringify({probe:'privacy_on_off_across_update_sampling',generationBefore,generationAfter:runtime.privacy.generation,quiesceDecision:quiesced.decision,readinessReasons:quiesced.readiness.reasons,retireDecision:retired.decision,runtimeClosed:runtime.closed}));
}finally{await runtime.close();assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});}