import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {createHash} from 'node:crypto';
import {RuntimeBridge,currentRuntimeChild} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/devices/runtime-bridge.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),config=await tempConfig(),children=[];
const brokenFile=path.join(config.__root,'owned-preflight-pass-activation-fail.mjs');
await fs.writeFile(brokenFile,`process.on('message',m=>{process.send({protocol:1,generation:m.generation,nonce:m.nonce,sequence:m.sequence,...(m.type==='preflight'?{type:'result',result:{state:'preflight',protocol:1}}:{type:'error',error:{code:'FIXTURE_ACTIVATION_FAILED'}})});});`);
const bridge=await new RuntimeBridge({config,deviceToken:'owned-fixture-device-token-123456',stateDir:path.join(config.__root,'intents'),verifyRelease:async which=>{const childPath=which==='old'?currentRuntimeChild:brokenFile;return {childPath,releaseDigest:sha(await fs.readFile(childPath))};},spawnChild:(...args)=>{const c=fork(...args);children.push(c);return c;},controlTimeoutMs:1000}).init();
try{
 await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease('old'));
 const oldPid=bridge.childPid,candidate=await bridge.stageVerifiedRelease('broken');
 let activationCode;try{await bridge.activateVerifiedRelease(candidate);}catch(e){activationCode=e.code;}
 let callCode;try{await bridge.call('system.info',{}, {clientId:'hub-'+'a'.repeat(64),deviceJob:{requestId:'after-failure',deadline:Date.now()+5000,principal:'a'.repeat(64)}});}catch(e){callCode=e.code;}
 let discardCode;try{await bridge.discardStage(candidate);}catch(e){discardCode=e.code;}
 const hostRetire=await bridge.retire();
 console.log(JSON.stringify({probe:'candidate_activation_failure_after_old_teardown',oldPid,oldExitCode:children[0].exitCode,candidatePid:candidate.pid,candidateStillLive:children[1].exitCode===null,activationCode,activePid:bridge.childPid,unavailable:bridge.unavailable,callCode,discardCode,hostRetire}));
}finally{
 for(const c of children)if(c.exitCode===null&&!c.killed)c.kill();
 await Promise.all(children.map(c=>c.exitCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r))));
 assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});
}