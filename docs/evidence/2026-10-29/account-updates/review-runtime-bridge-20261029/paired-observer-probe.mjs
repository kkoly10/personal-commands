import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {AgentRuntime} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/runtime.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
for(const observe of [false,true]){
 const config=await tempConfig(),runtime=await new AgentRuntime(config).init();let done=false,observations=0;
 try{
  const observer=observe?(async()=>{while(!done){await runtime.updateReadinessSnapshot();observations++;}})():Promise.resolve();
  const jobs=Array.from({length:16},(_,i)=>runtime.runTask({operationId:'paired-task-'+i,steps:[{tool:'filesystem.write',args:{path:path.join(config.__root,'effect-'+i+'.txt'),content:'once-'+i}}]}));
  const results=await Promise.allSettled(jobs);done=true;await observer;
  const failures=results.filter(r=>r.status==='rejected'||r.value.status!=='completed');
  assert.equal(failures.length,0,JSON.stringify(failures));
  for(let i=0;i<16;i++)assert.equal(await fs.readFile(path.join(config.__root,'effect-'+i+'.txt'),'utf8'),'once-'+i);
  assert.equal(runtime.activeTasks.size,0);assert.equal((await runtime.tryQuiesceForUpdate()).decision,'quiesced');runtime.resumeAfterUpdateDeferral();
  console.log(JSON.stringify({probe:'paired_real_task_observer_interference',observerEnabled:observe,tasks:16,completed:16,independentFileChecks:16,observations,taskFailures:0,finalQuiesce:'quiesced'}));
 }finally{done=true;await runtime.close();assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});}
}