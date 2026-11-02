import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {RuntimeBridge,currentRuntimeChild} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/devices/runtime-bridge.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),config=await tempConfig(),children=[],checks=[];let highest=1;
const broken=path.join(config.__root,'owned-init-failure.mjs');
await fs.writeFile(broken,`const on=process.on.bind(process);process.on=(event,listener)=>on(event,event==='message'?message=>{if(message.type==='activate')message={...message,config:{...message.config,idempotencyFile:message.config.stateDir}};listener(message);}:listener);await import(${JSON.stringify(pathToFileURL(currentRuntimeChild).href)});`);
const oldDigest=sha('old-verified-release');
const verifyRelease=async(input,context={})=>{
 checks.push({input,purpose:context.purpose,expectedReleaseDigest:context.expectedReleaseDigest??null});
 if(input==='broken'&&context.purpose==='stage')highest=2;
 if(input==='old'&&highest===2){if(context.purpose!=='rollback')throw Object.assign(Error('fresh downgrade denied'),{code:'RELEASE_DOWNGRADE_REJECTED'});assert.equal(context.expectedReleaseDigest,oldDigest);}
 return {childPath:input==='old'?currentRuntimeChild:broken,releaseDigest:input==='old'?oldDigest:sha('broken'),sourceCommit:(input==='old'?'1':'2').repeat(40),treeDigest:sha(input+'-tree')};
};
const bridge=await new RuntimeBridge({config,deviceToken:'owned-fixture-device-token-123456',stateDir:path.join(config.__root,'intents'),verifyRelease,spawnChild:(...args)=>{const c=fork(...args);children.push(c);return c;}}).init();
try{
 await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease('old'));const oldPid=bridge.childPid;
 const candidate=await bridge.stageVerifiedRelease('broken');const outcome=await bridge.activateVerifiedRelease(candidate);
 assert.equal(outcome.decision,'rolled_back');assert.notEqual(bridge.childPid,oldPid);assert.equal(bridge.unavailable,false);assert.equal(bridge.activeRuntimeMetadata().release.sourceCommit,'1'.repeat(40));
 const rollbackChecks=checks.filter(c=>c.purpose==='rollback');assert(rollbackChecks.length>=2);assert(rollbackChecks.every(c=>c.expectedReleaseDigest===oldDigest));
 console.log(JSON.stringify({probe:'rollback_explicit_pinned_previous_context',highestSequence:highest,outcome,sourceCommit:bridge.activeRuntimeMetadata().release.sourceCommit,rollbackChecks}));
 assert.equal((await bridge.retire()).decision,'retired');
}finally{bridge.controlWatcher?.close();for(const c of children)if(c.exitCode===null&&!c.killed)c.kill();await Promise.all(children.map(c=>c.exitCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r))));assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});}