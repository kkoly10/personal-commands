import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {AgentRuntime} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/runtime.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
const config=await tempConfig(),runtime=await new AgentRuntime(config).init();
const put=async index=>{const id=createHash('sha256').update(String(index)).digest('hex');await fs.writeFile(path.join(runtime.tasks.dir,id+'.json'),JSON.stringify({version:1,id,fingerprint:'valid-completed-fixture',status:'completed',steps:1,completedSteps:1}),{mode:0o600});};
try{
 await Promise.all(Array.from({length:256},(_,i)=>put(i)));
 const at256=await runtime.tryQuiesceForUpdate();assert.equal(at256.decision,'quiesced');runtime.resumeAfterUpdateDeferral();
 await put(256);
 const at257=await runtime.tryQuiesceForUpdate();
 console.log(JSON.stringify({probe:'completed_task_history_capacity',at256:at256.decision,at257:at257.decision,activeTasks:runtime.activeTasks.size,resourceState:at257.readiness.resourceState,taskJournalCount:at257.readiness.counts.taskJournal,unavailable:at257.readiness.unavailable,reasons:at257.readiness.reasons}));
}finally{await runtime.close();assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});}