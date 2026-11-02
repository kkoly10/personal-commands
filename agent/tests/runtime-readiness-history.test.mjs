import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');

test('257 completed tasks/downloads/browsers/documents and over 10000 effect identities remain idle without deleting history',async t=>{
  const config=await tempConfig(),runtime=await new AgentRuntime(config).init();
  t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
  const downloads=path.join(config.stateDir,'downloads'),browsers=path.join(config.stateDir,'managed-browser','receipts'),documents=path.join(config.stateDir,'documents');
  for(const directory of [downloads,browsers,documents])await fs.mkdir(directory,{recursive:true,mode:0o700});
  const artifact={version:1,path:'fixture-manifest',sha256:'a'.repeat(64),inputSha256:'b'.repeat(64),files:[{name:'fixture.pdf',sha256:'c'.repeat(64),size:12}],reconciled:true};
  // Valid command metadata exceeds the former aggregate 8 MiB budget. No
  // source document or output bytes are read merely to qualify an update.
  for(let start=0;start<257;start+=32)await Promise.all(Array.from({length:Math.min(32,257-start)},async(_,offset)=>{
    const index=start+offset,id=hash('completed-task-'+index),downloadId=randomUUID(),browserId=randomUUID(),job=path.join(documents,id),command=Buffer.from(JSON.stringify({fixtureSpecification:'x'.repeat(34000),index}));
    await fs.writeFile(path.join(runtime.tasks.dir,id+'.json'),JSON.stringify({version:1,id,status:'completed',fingerprint:'fixture',steps:1,completedSteps:1}),{mode:0o600});
    await fs.writeFile(path.join(downloads,downloadId+'.json'),JSON.stringify({id:downloadId,status:'completed'}),{mode:0o600});
    await fs.writeFile(path.join(browsers,browserId+'.json'),JSON.stringify({sessionId:browserId,state:'closed',operations:[],downloads:[]}),{mode:0o600});
    await fs.mkdir(job,{mode:0o700});await fs.writeFile(path.join(job,'command.json'),command,{mode:0o600});await fs.writeFile(path.join(job,'confirmed.json'),JSON.stringify({commandSha256:hash(command),artifact}),{mode:0o600});
  }));
  const rows=Array.from({length:10001},(_,index)=>({operationId:'completed-effect-'+index,tool:'filesystem.write',fingerprint:'d'.repeat(64),status:'completed',ts:new Date().toISOString(),resultStored:false,resultHash:'e'.repeat(64)}));
  await fs.writeFile(config.idempotencyFile,rows.map(row=>JSON.stringify(row)).join('\n')+'\n',{mode:0o600});
  await runtime.idempotency._withLock(()=>runtime.idempotency._reloadUnlocked());assert.equal(runtime.idempotency.entries.size,10001);
  const snapshot=await runtime.updateReadinessSnapshot();assert.equal(snapshot.resourceState,'observed_idle');assert.deepEqual(snapshot.unavailable,[]);assert.deepEqual(snapshot.unsampled,[]);
  for(const key of ['taskJournal','downloadJournal','browserJournal','documentJournal','idempotency','idempotencyJournal'])assert.equal(snapshot.counts[key],0,key);
  const permit=await runtime.tryQuiesceForUpdate();assert.equal(permit.decision,'quiesced');runtime.resumeAfterUpdateDeferral();
  assert.equal((await fs.readdir(runtime.tasks.dir)).length,257);assert.equal((await fs.readdir(downloads)).length,257);assert.equal((await fs.readdir(documents)).length,257);
  const oversized=path.join(runtime.tasks.dir,hash('oversized-task')+'.json');await fs.writeFile(oversized,'x'.repeat(65537),{mode:0o600});
  const invalid=await runtime.tryQuiesceForUpdate();assert.equal(invalid.decision,'defer');assert.ok(invalid.readiness.unavailable.includes('taskJournal'));assert.equal(runtime.closed,false);
});
