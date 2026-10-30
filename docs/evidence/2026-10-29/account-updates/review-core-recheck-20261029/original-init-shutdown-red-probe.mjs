import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {rig} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/fixtures/account-update-fixture.mjs';
import {PrototypeUpdateSupervisor,prototypeChildCount} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/updates/prototype-supervisor.mjs';
const setup=await rig(null);const {supervisor:s,root,channel}=setup;let failing,replacement,originalStop;
try {
 await setup.close();
 failing=new PrototypeUpdateSupervisor({...s.options,hooks:{beforePersist:async()=>{throw Object.assign(Error('init final persist fault'),{code:'FIXTURE_INIT_PERSIST_FAILED'});}}});
 const start=failing.start.bind(failing);
 failing.start=async(...args)=>{const worker=await start(...args);originalStop=worker.stop.bind(worker);worker.stop=async()=>{throw Object.assign(Error('shutdown failed'),{code:'FIXTURE_STOP_FAILED'});};return worker;};
 await assert.rejects(failing.init(),{code:'FIXTURE_INIT_PERSIST_FAILED'});
 const firstPid=failing.current.child.pid;
 replacement=await new PrototypeUpdateSupervisor({...s.options}).init();
 console.log(JSON.stringify({probe:'init_releases_authority_after_shutdown_failure',firstPid,firstWorkerExited:failing.current.exited,retiredCount:failing.retired.size,firstAuthorityReleased:!failing.mutex.server&&!failing.mutex.lockFile,replacementPid:replacement.current.child.pid,liveChildren:prototypeChildCount()}));
} finally {
 if(failing?.current){failing.current.stop=originalStop;await failing.current.stop();}
 await replacement?.close();await setup.close();await channel.close();
 assert(path.basename(root).startsWith('pc-update-fixture-'));
 await fs.rm(root,{recursive:true,force:true});
 console.log(JSON.stringify({cleanupChildren:prototypeChildCount()}));
}