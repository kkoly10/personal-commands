import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {createHash} from 'node:crypto';
import {RuntimeBridge,currentRuntimeChild} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/devices/runtime-bridge.mjs';
import {DeviceWorker} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/devices/worker.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),config=await tempConfig(),children=[];
const bridge=await new RuntimeBridge({config,deviceToken:'owned-fixture-device-token-123456',stateDir:path.join(config.__root,'intents'),verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:sha(await fs.readFile(currentRuntimeChild))}),spawnChild:(...args)=>{const c=fork(...args);children.push(c);return c;},controlTimeoutMs:1000}).init();
try{
 await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease('old'));
 const job={id:'read-missing-file',principal:'a'.repeat(64),deadline:Date.now()+5000,tool:'filesystem.read',args:{path:path.join(config.__root,'absent.txt')}};
 let uploadedResult;
 const worker=new DeviceWorker({config:{deviceId:'owned-fixture'},runtime:bridge,stateDir:config.__root,request:async(_config,url,options)=>{if(url.includes('/poll?'))return {job};uploadedResult=options.body.result;return {ok:true};}});
 await worker.once();
 const candidate=await bridge.stageVerifiedRelease('next'),activation=await bridge.activateVerifiedRelease(candidate);
 const row=JSON.parse(await fs.readFile(path.join(bridge.stateDir,sha(job.id)+'.json'),'utf8'));
 console.log(JSON.stringify({probe:'explicit_readonly_error_and_confirmed_cloud_ack',uploadedResult,unknownJobs:bridge.unknownJobs.size,intentState:row.state,activation}));
}finally{
 bridge.controlWatcher?.close();for(const c of children)if(c.exitCode===null&&!c.killed)c.kill();
 await Promise.all(children.map(c=>c.exitCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r))));
 assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});
}