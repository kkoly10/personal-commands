import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {connectionDiagnostics} from '../src/devices/connection-diagnostics.mjs';

async function fixture(run){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-mesh-health-'));
 try{return await run(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}
}
const read=dir=>connectionDiagnostics({platform:'win32',deviceConnectionStateDir:dir},{now:Date.parse('2026-10-28T01:00:30Z'),pid:9});
test('the missing native listener report is explicitly absent, not online',()=>fixture(async dir=>{
 const status=(await read(dir)).meshRecovery;
 assert.deepEqual(status,{state:'absent'});
}));
test('bounded first-party listener telemetry carries staleness but no credentials or paths',()=>fixture(async dir=>{
 await fs.writeFile(path.join(dir,'mesh-recovery-status.json'),JSON.stringify({at:'2026-10-28T01:00:00Z',code:'LISTENING',listening:true,credential:'secret-do-not-return',providerUrl:'https://private.invalid',error:'secret-message'}));
 const status=(await read(dir)).meshRecovery;
 assert.deepEqual(status,{state:'observed',at:'2026-10-28T01:00:00.000Z',ageSeconds:30,code:'LISTENING',listening:true,providerConnectivity:'not_verified'});
 assert.ok(!JSON.stringify(status).includes('secret'));
}));
test('unknown diagnostic strings are never returned as arbitrary status or secrets',()=>fixture(async dir=>{
 await fs.writeFile(path.join(dir,'mesh-recovery-status.json'),JSON.stringify({at:'2026-10-28T01:00:00Z',code:'secret-diagnostics-from-provider',credential:'never'}));
 assert.equal((await read(dir)).meshRecovery.code,'UNCLASSIFIED');
}));
test('invalid JSON, oversized file and symlink do not expose private content',()=>fixture(async dir=>{
 const file=path.join(dir,'mesh-recovery-status.json');
 await fs.writeFile(file,'not-json');assert.equal((await read(dir)).meshRecovery.reason,'INVALID_JSON');
 await fs.writeFile(file,'x'.repeat(4096));assert.equal((await read(dir)).meshRecovery.reason,'SIZE_LIMIT');
 await fs.rm(file);const other=path.join(dir,'outside.txt');await fs.writeFile(other,'private text');await fs.symlink(other,file);
 assert.equal((await read(dir)).meshRecovery.reason,'NONREGULAR_ARTIFACT');
}));
test('Mac diagnostics do not add a Windows Mesh status field',()=>fixture(async dir=>{
 const result=await connectionDiagnostics({platform:'darwin',deviceConnectionStateDir:dir});assert.equal(Object.hasOwn(result,'meshRecovery'),false);
}));
