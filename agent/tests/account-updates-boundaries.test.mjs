import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {rig,makeRoot,effects} from './fixtures/account-update-fixture.mjs';

test('ordinary operation IDs cannot collide with inherited JavaScript properties',async t=>{
 const {supervisor:s,root}=await rig(t);for(const id of ['constructor','toString','hasOwnProperty']){const r=await s.submit(id,{marker:id});assert.equal(r.operationId,id);const replay=await s.submit(id,{marker:id});assert.equal(replay.replayed,true);}assert.equal((await effects(root)).length,3);
});

test('readiness metadata is not misrepresented as measured connection continuity',async t=>{
 const {supervisor:s}=await rig(t);const status=s.status();assert.equal(Object.hasOwn(status,'connectionPreservedByDesign'),false);assert.equal(status.transportOwner,'prototype-supervisor');assert.equal(status.liveCloudContinuityVerified,false);
});

test('demo refuses an existing evidence path before claiming or executing a new run',async()=>{
 const root=await makeRoot(),out=path.join(root,'existing-evidence.json');await fs.writeFile(out,'{"preserve":true}\n');try{const r=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/prototype-account-updates.mjs',import.meta.url)),'--expected-hostname',os.hostname(),'--out',out],{encoding:'utf8',timeout:2000});assert.equal(r.error,undefined);assert.notEqual(r.status,0);assert.match(r.stderr,/EVIDENCE_ALREADY_EXISTS/);assert.equal(await fs.readFile(out,'utf8'),'{"preserve":true}\n');assert.equal(await fs.lstat(out+'.claim').then(()=>true,e=>e.code!=='ENOENT'),false);}finally{await fs.rm(root,{recursive:true,force:true});}
});
