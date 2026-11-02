import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {RuntimeBridge,currentRuntimeChild} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/devices/runtime-bridge.mjs';
import {tempConfig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/helpers.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex'),config=await tempConfig(),children=[];
let armOld=false,entered,release,cloudCatalogGeneration;const blocked=new Promise(r=>{release=r;}),whenEntered=new Promise(r=>{entered=r;});
const bridge=await new RuntimeBridge({config,deviceToken:'owned-metadata-fixture-token-123456',stateDir:path.join(config.__root,'intents'),verifyRelease:async input=>({childPath:currentRuntimeChild,releaseDigest:sha(input)}),spawnChild:(...args)=>{const c=fork(...args);children.push(c);return c;},onRuntimeActivated:async metadata=>{if(armOld&&metadata.generation===1){entered();await blocked;}cloudCatalogGeneration=metadata.generation;}}).init();
try{
 await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease('old'));
 const next=await bridge.stageVerifiedRelease('new');armOld=true;
 const refresh=bridge.refreshActiveRuntimeMetadata();await whenEntered;
 const activation=await bridge.activateVerifiedRelease(next);
 assert.equal(activation.decision,'defer');assert.equal(activation.reason,'RUNTIME_TRANSITION_ACTIVE');const catalogAfterActivation=cloudCatalogGeneration;
 release();await refresh;const retried=await bridge.activateVerifiedRelease(next);assert.equal(retried.decision,'activated');assert.equal(cloudCatalogGeneration,2);
 console.log(JSON.stringify({probe:'concurrent_metadata_publication_and_activation',activation,activeGeneration:bridge.activeRuntimeMetadata().generation,catalogAfterActivation,catalogAfterRetry:cloudCatalogGeneration,retried}));
}catch(e){console.log(JSON.stringify({probeError:e.code??e.message}));throw e;}finally{
 release();bridge.controlWatcher?.close();for(const c of children)if(c.exitCode===null&&!c.killed)c.kill();await Promise.all(children.map(c=>c.exitCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r))));
 assert(path.basename(config.__root).startsWith('komlan-agent-test-'));await fs.rm(config.__root,{recursive:true,force:true});
}