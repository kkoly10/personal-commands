import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../src/browser/sessions.mjs';

// No screenshot or DOM click: either can mask a cold, occluded Windows widget.
// The independent server receipt, not input ACK or page text, proves the effect.
for(const mode of ['fresh','recovered','human-handback','wrong-final-text'])test('visible owned Chromium submits trusted input exactly once: '+mode,{skip:!['darwin','win32'].includes(process.platform),timeout:40000},async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-visible-form-')),nonce=randomUUID(),note='Cotonou café — '+nonce,resultFile=path.join(root,'actual-result.json');
  const effects=[],events=[];
  const server=http.createServer(async(req,res)=>{
    if(req.url==='/event'){
      let body='';for await(const b of req)body+=b;events.push(JSON.parse(body));res.end('ok');return;
    }
    res.setHeader('content-type','text/html; charset=utf-8');
    if(req.url==='/save'&&req.method==='POST'){
      let body='';for await(const b of req)body+=b;
      effects.push({note:new URLSearchParams(body).get('note'),nonce:new URLSearchParams(body).get('nonce')});
      await fs.writeFile(resultFile,JSON.stringify({effects}),{flag:'wx'});
      res.end('<h1>Saved '+nonce+'</h1>');return;
    }
    res.end('<!doctype html><meta charset="utf-8"><title>Owned visible form</title><form method="post" action="/save"><input type="hidden" name="nonce" value="'+nonce+'"><label>Note<input name="note"></label><button>Save once</button></form><script>document.addEventListener("click",e=>navigator.sendBeacon("/event",JSON.stringify({type:e.type,trusted:e.isTrusted})),true)</script>');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const manager=new BrowserSessions({stateDir:root,headless:false}),owner={ownerClientId:'visible-owned',actorKind:'ai'},human={ownerClientId:'visible-human',actorKind:'human'};
  t.after(async()=>{
    await manager.shutdown();assert.equal(manager.activeCount,0);
    server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true});
    await assert.rejects(fs.stat(root),{code:'ENOENT'});
  });
  const opened=await manager.open({profileId:'visible',operationId:'open-visible',url:'http://127.0.0.1:'+server.address().port,width:960,height:720},owner),binding={sessionId:opened.sessionId};
  if(mode==='recovered'){
    manager.sessions.get(opened.sessionId).connection.close();
    for(let i=0;i<80&&(await manager.status(binding,owner)).state!=='disconnected';i++)await delay(25);
    const recovered=await manager.recover({...binding,operationId:'recover-visible'},owner);
    assert.equal(recovered.pid,opened.pid);assert.equal(recovered.pageId,opened.pageId);assert.equal(recovered.recovery.navigationReplayed,false);
  }
  let observed=await manager.observe(binding,owner);
  if(mode==='human-handback'){
    await manager.control({...binding,controller:'human'},human);
    await assert.rejects(manager.act({...binding,operationId:'blocked-visible',observationId:observed.observationId,action:{kind:'click',ref:observed.nodes.find(n=>n.role==='button').ref}},owner),{code:'BROWSER_CONTROL_DENIED'});
    assert.equal(effects.length,0);await manager.control({...binding,controller:'agent'},human);observed=await manager.observe(binding,owner);
  }
  await manager.act({...binding,operationId:'type-visible',observationId:observed.observationId,action:{kind:'type',ref:observed.nodes.find(n=>n.role==='textbox').ref,text:note}},owner);
  observed=await manager.observe(binding,owner);
  const operation={...binding,operationId:'submit-visible',observationId:observed.observationId,action:{kind:'click',ref:observed.nodes.find(n=>n.role==='button').ref},expect:{text:mode==='wrong-final-text'?'Absent '+nonce:'Saved '+nonce}};
  const result=await manager.act(operation,owner);assert.equal(result.effectOutcome,mode==='wrong-final-text'?'unknown':'observed');
  assert.equal((await manager.act(operation,owner)).replayed,true);
  assert.deepEqual(effects,[{note,nonce}]);assert.deepEqual(JSON.parse(await fs.readFile(resultFile,'utf8')),{effects:[{note,nonce}]});
  assert.deepEqual(events,[{type:'click',trusted:true}]);
  await assert.rejects(manager.observe(binding,{ownerClientId:'unrelated',actorKind:'ai'}),{code:'BROWSER_OWNER_MISMATCH'});
});
