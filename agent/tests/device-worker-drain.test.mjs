import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DeviceWorker} from '../src/devices/worker.mjs';
test('pausing job claim drains an issued poll and its result without discarding or replaying the job',async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-worker-drain-'));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 let receive,finish,calls=0,delivered=0;const polling=new Promise(resolve=>{receive=resolve;}),working=new Promise(resolve=>{finish=resolve;});
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir,runtime:{call:async()=>{calls++;return working;}},request:async(_c,route)=>{if(route.includes('/poll'))return polling;delivered++;return {ok:true};}});
 const session=worker.session,first=worker.once({background:true});assert.equal(worker.pausePolling().inFlightPolls,1);assert.equal(worker.drainState().drained,false);
 receive({job:{id:'one',tool:'filesystem.write',args:{},deadline:Date.now()+10000,principal:'a'.repeat(64)}});await first;
 assert.equal(calls,1);assert.equal(worker.drainState().activeJobs,1);assert.equal(worker.drainState().drained,false);assert.deepEqual(await worker.once(),{paused:true});
 finish({ok:true});await Promise.all(worker.activeJobs.values());assert.equal(delivered,1);assert.equal(worker.drainState().drained,true);assert.equal(worker.session,session);worker.resumePolling();assert.equal(worker.pollingPaused,false);await worker.statusWrites;
});
test('stopping a paused running worker wakes its loop without changing the session',async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-worker-drain-'));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir,runtime:{},request:()=>assert.fail('paused poll')});worker.pausePolling();const running=worker.run();
 await worker.statusWrites;await new Promise(resolve=>setTimeout(resolve,20));worker.stop();await running;assert.equal(worker.drainState().drained,true);
});
