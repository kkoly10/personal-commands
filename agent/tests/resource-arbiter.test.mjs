import {directoryAlias} from './helpers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ResourceArbiter, resourcesForAction } from '../src/coordination/resource-arbiter.mjs';

const mk = (tool, args = {}, sideEffect = true) => ({tool, args, meta: {sideEffect}});
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return {promise, resolve};
}

test('ChatGPT email and Claude headless download can run concurrently', async () => {
  const coordinator = new ResourceArbiter();
  const releaseEmail = deferred();
  const releaseDownload = deferred();
  const started = [];
  const a = coordinator.run({...mk('mail.send', {to:'sample@example.invalid'}),clientId:'chatgpt'}, async () => {
    started.push('email');
    await releaseEmail.promise;
    return 'email-finished';
  });
  const b = coordinator.run({...mk('download.start', {destination:'/tmp/dummy-downloaded-file'}),clientId:'claude'}, async () => {
    started.push('download');
    await releaseDownload.promise;
    return 'download-finished';
  });
  await Promise.resolve();
  assert.deepEqual(started.sort(), ['download', 'email']);
  assert.equal(coordinator.status.active, 2);
  releaseDownload.resolve();releaseEmail.resolve();
  assert.deepEqual(await Promise.all([a,b]), ['email-finished','download-finished']);
  assert.deepEqual(coordinator.status.active,0);
});

test('two clients cannot simultaneously click the global foreground UI', async () => {
  const coordinator = new ResourceArbiter();
  const firstRelease = deferred();
  const observed = [];
  const first = coordinator.run({...mk('ui.click_element',{name:'Save'}),clientId:'chatgpt'}, async()=>{
    observed.push('first-begin');await firstRelease.promise;observed.push('first-end');
  });
  const second = coordinator.run({...mk('ui.click_element',{name:'Delete'}),clientId:'claude'}, async()=>{
    observed.push('second-begin');
  });
  await Promise.resolve();
  assert.deepEqual(observed,['first-begin']);
  assert.equal(coordinator.status.queued,1);
  firstRelease.resolve();
  await Promise.all([first,second]);
  assert.deepEqual(observed,['first-begin','first-end','second-begin']);
});

test('independent repositories operate concurrently, same repository serializes', async()=>{
  const c=new ResourceArbiter();
  const gate=deferred(),began=[];
  const a=c.run(mk('git.commit',{cwd:'/tmp/repo-korent'}),async()=>{began.push('korent-one');await gate.promise;});
  const b=c.run(mk('git.commit',{cwd:'/tmp/repo-crecy'}),async()=>{began.push('crecy');});
  const d=c.run(mk('git.add',{cwd:'/tmp/repo-korent'}),async()=>{began.push('korent-two');});
  await b;
  assert.deepEqual(began,['korent-one','crecy']);
  gate.resolve();await Promise.all([a,d]);
  assert.deepEqual(began,['korent-one','crecy','korent-two']);
});

test('Git repository subtree lock conflicts with edit inside that repository',async()=>{
  const c=new ResourceArbiter(), gate=deferred(),started=[];
  const git=c.run(mk('git.commit',{cwd:'/tmp/owner/project'}),async()=>{started.push('git');await gate.promise;});
  const fs=c.run(mk('filesystem.write',{path:'/tmp/owner/project/src/index.js'}),async()=>{started.push('fs');});
  await Promise.resolve();
  assert.deepEqual(started,['git']);
  gate.resolve();await Promise.all([git,fs]);
  assert.deepEqual(started,['git','fs']);
});

test('resource queue times out with no unintended second action',async()=>{
  const c=new ResourceArbiter({maxWaitMs:15}),gate=deferred(),started=[];
  const first=c.run(mk('ui.click_element'),async()=>{started.push('first');await gate.promise;});
  await assert.rejects(c.run(mk('ui.click_element'),async()=>started.push('second')),e=>e.code==='ACTION_RESOURCE_BUSY');
  assert.deepEqual(started,['first']);
  gate.resolve();await first;
  assert.equal(c.status.queued,0);
});

test('Private Human cancels queued AI operations, leaving active ownership for runtime cancellation',async()=>{
  const c=new ResourceArbiter(),gate=deferred(),started=[];
  const first=c.run(mk('ui.click_element'),async()=>{started.push('active');await gate.promise;});
  const queued=c.run(mk('ui.click_element'),async()=>{started.push('unsafe-after-private');});
  c.invalidateQueued('PRIVATE_HUMAN_ACTIVE');
  await assert.rejects(queued,e=>e.code==='PRIVATE_HUMAN_ACTIVE');
  assert.deepEqual(started,['active']);
  gate.resolve();await first;
});

test('opaque terminal operation cannot race a semantic side-effect',async()=>{
  const c=new ResourceArbiter(),gate=deferred(),began=[];
  const shell=c.run(mk('terminal.exec',{command:'npm test'}),async()=>{began.push('shell');await gate.promise;});
  const send=c.run(mk('mail.send',{to:'sample@example.invalid'}),async()=>{began.push('send');});
  await Promise.resolve();
  assert.deepEqual(began,['shell']);
  gate.resolve();await Promise.all([shell,send]);
  assert.deepEqual(began,['shell','send']);
});

test('a failing operation releases its resource lock for the next client',async()=>{
  const c=new ResourceArbiter();
  await assert.rejects(c.run(mk('mail.send'),async()=>{throw Error('test failure');}),/test failure/);
  assert.equal(await c.run(mk('mail.send'),async()=>42),42);
});

test('AI identity in tool arguments has no effect on resource selection',()=>{
  const a=resourcesForAction('ui.click_element',{sideEffect:true},{clientId:'owner',name:'Save'});
  const b=resourcesForAction('ui.click_element',{sideEffect:true},{clientId:'untrusted',name:'Save'});
  assert.deepEqual(a,b);
});

test('many unrelated downloads may progress in parallel', async()=>{
  const c=new ResourceArbiter();
  const gate=deferred(),started=[];
  const a=c.run(mk('download.start',{destination:'/tmp/file-a'}),async()=>{started.push('a');await gate.promise;});
  const b=c.run(mk('download.start',{destination:'/tmp/file-b'}),async()=>{started.push('b');await gate.promise;});
  await Promise.resolve();
  assert.deepEqual(started,['a','b']);
  gate.resolve();await Promise.all([a,b]);
});

test('git actions from nested folders and symlink aliases share one real repository lock',async()=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'pc-arbiter-'));
  try{
    const repo=path.join(temp,'repo'), alias=path.join(temp,'alias');
    await fs.mkdir(path.join(repo,'nested'),{recursive:true});
    await fs.mkdir(path.join(repo,'.git'));
    await directoryAlias(repo,alias);
    const a=resourcesForAction('git.commit',{sideEffect:true},{cwd:repo});
    const b=resourcesForAction('git.add',{sideEffect:true},{cwd:path.join(alias,'nested')});
    assert.deepEqual(a,b);
  }finally{await fs.rm(temp,{recursive:true,force:true});}
});

test('browser tab metadata waits for a competing agent foreground UI change',async()=>{
  const c=new ResourceArbiter(),gate=deferred(),started=[];
  const click=c.run(mk('ui.click_element',{name:'select a tab'}),async()=>{started.push('click');await gate.promise;});
  const url=c.run(mk('browser.front_url',{},false),async()=>{started.push('front-url');return 'https://example.invalid';});
  await Promise.resolve();
  assert.deepEqual(started,['click']);
  gate.resolve();
  const answer=await url;
  await click;
  assert.equal(answer,'https://example.invalid');
  assert.deepEqual(started,['click','front-url']);
});

test('stress: many competing UI operations execute exactly once without overlapping',async()=>{
  const c=new ResourceArbiter({maxQueued:160,maxWaitMs:5000});
  let active=0,maxActive=0;
  const results=await Promise.all(Array.from({length:90},(_,i)=>c.run(
    {...mk('ui.click_element',{name:'fixture-'+i}),clientId:i%2?'claude':'chatgpt'},
    async()=>{
      active++;maxActive=Math.max(maxActive,active);
      await new Promise(r=>setTimeout(r,1));
      active--;
      return i;
    }
  )));
  assert.equal(maxActive,1);
  assert.equal(new Set(results).size,90);
  assert.deepEqual(results,Array.from({length:90},(_,i)=>i));
  assert.equal(c.status.active,0);
  assert.equal(c.status.queued,0);
});

test('aborted queued request never invokes its target handler',async()=>{
  const c=new ResourceArbiter(),gate=deferred(), controller=new AbortController();
  const first=c.run(mk('mail.send'),async()=>{await gate.promise;});
  let secondRan=false;
  const second=c.run({...mk('mail.send'),signal:controller.signal},async()=>{secondRan=true;});
  const denied=assert.rejects(second,e=>e.code==='ACTION_CANCELLED');
  controller.abort();
  await denied;
  gate.resolve();await first;
  assert.equal(secondRan,false);
  assert.equal(c.status.queued,0);
});

test('human takeover cancels queued foreground work without cancelling headless downloads',async()=>{
  const c=new ResourceArbiter(), uiGate=deferred(),downloadGate=deferred(),started=[];
  const firstUi=c.run(mk('ui.click_element',{name:'busy UI'}),async()=>{started.push('first-ui');await uiGate.promise;});
  const nextUi=c.run(mk('ui.click_element',{name:'queued UI'}),async()=>{started.push('second-ui');});
  const denied=assert.rejects(nextUi,e=>e.code==='REMOTE_CONTROL_LEASE_DENIED');
  const firstDownload=c.run(mk('download.start',{destination:'/tmp/shared-file'}),async()=>{started.push('download-a');await downloadGate.promise;});
  const secondDownload=c.run(mk('download.start',{destination:'/tmp/shared-file'}),async()=>{started.push('download-b');});
  await Promise.resolve();
  assert.equal(c.status.queued,2);
  c.invalidateQueued('REMOTE_CONTROL_LEASE_DENIED',{foregroundOnly:true});
  await denied;
  assert.equal(c.status.queued,1);
  downloadGate.resolve();uiGate.resolve();
  await Promise.all([firstUi,firstDownload,secondDownload]);
  assert.equal(started.includes('second-ui'),false);
  assert.equal(started.includes('download-b'),true);
});
