import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {DeviceAuthority} from '../src/device-authority.mjs';
import {tempConfig} from './helpers.mjs';

// Real owner-only disposable profile and OS authority, with one deterministic
// teardown fault. No browser is opened and no installed service is touched.
test('failed Mac native-manager teardown retains OS custody and cannot emit a clean retirement receipt',{skip:process.platform!=='darwin'?'Mac browser-preserving teardown branch requires macOS':false,timeout:15000},async t=>{
 const config=await tempConfig();config.deviceAuthorityKey='owned-custody-failure:'+randomUUID();
 const authority=new DeviceAuthority(config),release=authority.release.bind(authority),receipt=path.join(config.__root,'owned-custody.json');
 let clean=false;
 authority.markCleanRetirement=()=>{clean=true;};
 authority.release=async()=>{if(clean)await fs.writeFile(receipt,JSON.stringify({clean:true}),{mode:0o600});await release();};
 const runtime=new AgentRuntime(config,{deviceAuthority:authority}),contender=new DeviceAuthority(config);
 t.after(async()=>{clean=false;await contender.release();await release();await fs.rm(config.__root,{recursive:true,force:true});});
 await runtime.init();
 runtime.registry.browserSessions.shutdown=async()=>{throw Object.assign(Error('owned deterministic native-manager cleanup failure'),{code:'OWNED_TEARDOWN_FAILURE'});};
 const quiesced=await runtime.tryQuiesceForUpdate();assert.equal(quiesced.decision,'quiesced');
 await assert.rejects(runtime.retireForUpdate(quiesced.permit),AggregateError);
 let contenderAcquired=false;
 try{await contender.acquire();contenderAcquired=true;}catch(error){assert.equal(error.code,'DEVICE_AUTHORITY_BUSY');}
 const observedReceipt=await fs.readFile(receipt,'utf8').then(text=>JSON.parse(text),error=>{if(error.code==='ENOENT')return null;throw error;});
 t.diagnostic(JSON.stringify({contenderAcquired,cleanReceipt:observedReceipt?.clean===true}));
 assert.equal(contenderAcquired,false,'another executor must remain excluded after unconfirmed cleanup');
 assert.equal(observedReceipt,null,'failed cleanup must not produce a clean retirement receipt');
});
