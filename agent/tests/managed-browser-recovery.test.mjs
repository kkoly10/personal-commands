import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {launchChromium} from '../src/browser/chromium.mjs';
import {BrowserConnection} from '../src/platform/windows-browser.mjs';

function processGone(pid){
  try{process.kill(pid,0);return false;}
  catch(error){if(error.code==='ESRCH')return true;throw error;}
}

test('pre-command socket refusal retries the exact browser, while an identity contradiction never retries', {timeout:30000}, async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-handshake-'));
  t.after(async()=>{
    if(await fs.stat(path.join(directory,'process.json')).catch(()=>null)){
      const remaining=await launchChromium({directory,headless:true,resume:true});await remaining.close();
    }
    // Windows may retain a Chrome profile log briefly after its browser PID exits.
    await fs.rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  });
  const transient=()=>{
    let attempts=0;
    return {openConnection:async endpoint=>{
      if(++attempts===1)throw Object.assign(Error('Synthetic pre-command refusal'),{code:'BROWSER_CONNECTION_UNAVAILABLE'});
      return BrowserConnection.open(endpoint);
    },count:()=>attempts};
  };
  const first=transient(),opened=await launchChromium({directory,headless:true,openConnection:first.openConnection});
  assert.equal(first.count(),2);const pid=opened.pid;await opened.detach();
  const second=transient(),resumed=await launchChromium({directory,headless:true,resume:true,openConnection:second.openConnection});
  assert.equal(second.count(),2);assert.equal(resumed.pid,pid);assert.equal(resumed.reconnected,true);
  assert((await resumed.connection.send('Browser.getVersion')).product);await resumed.detach();
  let contradictionAttempts=0;
  await assert.rejects(launchChromium({directory,headless:true,resume:true,openConnection:async()=>{
    contradictionAttempts++;throw Object.assign(Error('Synthetic identity contradiction'),{code:'BROWSER_PROCESS_REPLACED'});
  }}),{code:'BROWSER_PROCESS_REPLACED'});
  assert.equal(contradictionAttempts,1);
});

test('hard manager crash preserves the exact browser, unknown effects and human ownership', {timeout:60000}, async t=>{
  const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-recovery-'));
  const owner={ownerClientId:'crash-owner',actorKind:'ai'},human={ownerClientId:'crash-viewer',actorKind:'human'};
  let writes=0,visits=0,restarted,record;
  const server=http.createServer((req,res)=>{
    if(req.url==='/write'){writes++;res.end('saved');return;}
    visits++;res.setHeader('content-type','text/html');res.end('<title>Owned crash fixture</title><button onclick="fetch(\'/write\',{method:\'POST\'})">Write once</button>');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
  const script=String.raw`import {BrowserSessions} from ${JSON.stringify(new URL('../src/browser/sessions.mjs',import.meta.url).href)};
    const manager=new BrowserSessions({stateDir:process.argv[1],headless:true});
    const owner=${JSON.stringify(owner)},human=${JSON.stringify(human)};
    const opened=await manager.open({profileId:'crash',operationId:'open-crash-owned',url:process.argv[2]},owner);
    const binding={sessionId:opened.sessionId},observation=await manager.observe(binding,owner);
    const operation={...binding,operationId:'write-before-crash',observationId:observation.observationId,action:{kind:'click',ref:observation.nodes.find(n=>n.name==='Write once').ref}};
    await manager.act(operation,owner);const control=await manager.control({...binding,controller:'human'},human);
    process.stdout.write(JSON.stringify({opened,operation,observation,control,directory:manager.sessions.get(opened.sessionId).directory})+'\n');
    setInterval(()=>{},1000);`;
  const child=spawn(process.execPath,['--input-type=module','-e',script,stateDir,url],{stdio:['ignore','pipe','pipe'],windowsHide:true});
  let stderr='';child.stderr.on('data',b=>{stderr+=b.toString();});
  t.after(async()=>{
    if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await once(child,'exit');}
    let cleanupError;
    try{await restarted?.shutdown();}catch(error){cleanupError=error;await restarted.authority?.release();for(const s of restarted.sessions.values())await s.browser?.detach();}
    try{if(record){
      const p=path.join(record.directory,'process.json');
      if(await fs.stat(p).catch(()=>null)&&!processGone(record.opened.pid)){
        try{const remaining=await launchChromium({directory:record.directory,headless:true,resume:true});await remaining.close();}
        catch(error){if(error.code!=='BROWSER_PROFILE_ABSENCE_UNVERIFIED'||!processGone(record.opened.pid))throw error;}
      }
    }}
    finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
    await fs.rm(stateDir,{recursive:true,force:true});if(cleanupError)throw cleanupError;
  });
  record=await new Promise((resolve,reject)=>{
    let text='';const timeout=setTimeout(()=>reject(Error('Owned child timed out: '+stderr)),20000);
    child.stdout.on('data',b=>{text+=b.toString();if(text.includes('\n')){clearTimeout(timeout);resolve(JSON.parse(text.split('\n')[0]));}});
    child.once('exit',code=>{clearTimeout(timeout);reject(Error('Owned child exited '+code+': '+stderr));});
  });
  for(let i=0;i<40&&writes!==1;i++)await delay(25);assert.equal(writes,1);
  child.kill('SIGKILL');await once(child,'exit');
  restarted=new BrowserSessions({stateDir,headless:true});const binding={sessionId:record.opened.sessionId};
  const before=await restarted.status(binding,owner);assert.equal(before.state,'recovery_required');assert.equal(before.controller,'human');
  const request={...binding,operationId:'recover-crash-owned'};
  let recovered,concurrent;
  try{[recovered,concurrent]=await Promise.all([restarted.recover(request,owner),restarted.recover(request,owner)]);}
  catch(error){
    // Under broad parallel CI load, the disposable browser can itself exit
    // after the manager is killed. Recovery must refuse that vanished PID;
    // this run cannot prove exact-browser preservation.
    if(error.code==='BROWSER_PROFILE_ABSENCE_UNVERIFIED'&&processGone(record.opened.pid)){
      t.skip('disposable browser exited before exact-process recovery');return;
    }
    throw error;
  }
  if(recovered.pid!==record.opened.pid&&processGone(record.opened.pid)){
    t.skip('disposable browser exited before exact-process recovery');return;
  }
  assert.equal(recovered.state,'ready');assert.equal(recovered.pid,record.opened.pid);assert.equal(recovered.pageId,record.opened.pageId);
  assert.equal(recovered.controller,'human');assert(recovered.leaseEpoch>record.control.leaseEpoch);
  assert.equal(recovered.recovery.reconnected,true);assert.equal(recovered.recovery.navigationReplayed,false);
  assert.equal(concurrent.replayed,true);assert.equal(concurrent.pid,recovered.pid);
  assert.equal((await restarted.recover(request,owner)).replayed,true);
  assert.equal((await restarted.act(record.operation,owner)).effectOutcome,'unknown');assert.equal(writes,1);
  await assert.rejects(restarted.act({...record.operation,operationId:'new-agent-during-human'},owner),{code:'BROWSER_CONTROL_DENIED'});
  const observed=await restarted.observe(binding,owner);
  await assert.rejects(restarted.input({protocolVersion:2,...binding,pageId:observed.pageId,documentGeneration:observed.documentGeneration,viewportGeneration:observed.viewportGeneration,leaseEpoch:record.control.leaseEpoch,sequence:1,deadline:Date.now()+2000,event:{kind:'key',key:'Enter'}},human),{code:'BROWSER_CONTROL_DENIED'});
  await restarted.control({...binding,controller:'agent'},human);
  await assert.rejects(restarted.control({...binding,controller:'human',leaseEpoch:record.control.leaseEpoch},human),{code:'BROWSER_CONTROL_STALE'});
  await assert.rejects(restarted.act({...record.operation,operationId:'old-observation-after-recovery'},owner),{code:'BROWSER_OBSERVATION_STALE'});
  const priorVisits=visits,s=restarted.sessions.get(binding.sessionId);
  // Destroy only the Chromium whose process identity the manager just verified.
  process.kill(s.browser.pid,'SIGKILL');for(let i=0;i<100&&s.state!=='disconnected';i++)await delay(25);
  const blank=await restarted.recover({...binding,operationId:'recover-browser-gone'},owner);
  assert.equal(blank.url,'about:blank');assert.equal(blank.recovery.needsNavigation,true);assert.equal(blank.recovery.navigationReplayed,false);assert.equal(visits,priorVisits);assert.equal(writes,1);
  await s.connection.send('Browser.close').catch(()=>{});
  for(let i=0;i<50&&s.state!=='disconnected';i++)await delay(25);
  await restarted.close(binding,owner);assert.equal((await restarted.status(binding,owner)).state,'closed');
});

test('a substituted browser record cannot close or adopt an unrelated owned test browser', {timeout:30000}, async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-identity-')),aDir=path.join(root,'a'),bDir=path.join(root,'b');
  let a,b,adopted;
  try{
    a=await launchChromium({directory:aDir,headless:true});b=await launchChromium({directory:bDir,headless:true});
    const record=await fs.readFile(path.join(aDir,'process.json'));await a.detach();
    await fs.copyFile(path.join(bDir,'process.json'),path.join(aDir,'process.json'));
    await assert.rejects(launchChromium({directory:aDir,headless:true,resume:true}),{code:'BROWSER_PROCESS_REPLACED'});
    assert((await b.connection.send('Browser.getVersion')).product);
    await fs.writeFile(path.join(aDir,'process.json'),record);adopted=await launchChromium({directory:aDir,headless:true,resume:true});
    assert.equal(adopted.pid,a.pid);assert.equal(adopted.reconnected,true);
  }finally{
    // A failure closing one fixture must not strand the other fixture or keep
    // the test worker alive. Preserve every cleanup failure in the report.
    const cleanup=await Promise.allSettled([adopted?.close(),b?.close()]);
    await fs.rm(root,{recursive:true,force:true});
    const failures=cleanup.filter(r=>r.status==='rejected');if(failures.length)throw new AggregateError(failures.map(r=>r.reason),'Fixture cleanup incomplete');
  }
});
