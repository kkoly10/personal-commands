import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import http from 'node:http';import {randomUUID} from 'node:crypto';import {BrowserSessions} from '../src/browser/sessions.mjs';
for(const mode of ['natural','one-context-loss','permanent-context-loss','wrong-final-text','sensitive-destination'])test('actual HTML form navigation verifies final outcome without resubmitting: '+mode,{timeout:30000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-form-navigation-')),nonce=randomUUID(),note='Owned café '+nonce,resultFile=path.join(root,'actual-form-result.json');let submissions=0;
 const server=http.createServer(async(req,res)=>{
  res.setHeader('content-type','text/html; charset=utf-8');
  if(req.url==='/submit'&&req.method==='POST'){
   let body='';for await(const data of req)body+=data;submissions++;
   await fs.writeFile(resultFile,JSON.stringify({note:new URLSearchParams(body).get('note'),submissions}),{flag:'wx'});
   res.end((mode==='sensitive-destination'?'<title>Passwords</title><p>Reveal saved password</p>':'')+'<h1>Saved '+nonce+'</h1>');return;
  }
  res.end('<meta charset="utf-8"><title>Owned form fixture</title><form action="/submit" method="post"><label>Note<input name="note"></label><button>Save once</button></form>');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const manager=new BrowserSessions({stateDir:root,headless:true}),owner={ownerClientId:'owned-form',actorKind:'ai'};
 t.after(async()=>{await manager.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true});});
 const opened=await manager.open({profileId:'owned-form',operationId:'open-form',url:'http://127.0.0.1:'+server.address().port},owner),binding={sessionId:opened.sessionId};
 let observed=await manager.observe(binding,owner);await manager.act({...binding,operationId:'type-form',observationId:observed.observationId,action:{kind:'type',ref:observed.nodes.find(n=>n.role==='textbox').ref,text:note}},owner);
 observed=await manager.observe(binding,owner);const session=manager.sessions.get(opened.sessionId),send=session.send;let released=false,faults=0;
 if(mode.includes('context-loss'))session.send=async(method,args)=>{if(method==='Input.dispatchMouseEvent'&&args.type==='mouseReleased')released=true;if(released&&method==='Runtime.evaluate'&&(mode==='permanent-context-loss'||faults++===0))return send(method,{...args,contextId:-999999});return send(method,args);};
 const args={...binding,operationId:'submit-form',observationId:observed.observationId,action:{kind:'click',ref:observed.nodes.find(n=>n.role==='button').ref},expect:{text:mode==='wrong-final-text'?'absent '+nonce:'Saved '+nonce}};
 if(mode==='sensitive-destination')await assert.rejects(manager.act(args,owner),{code:'SENSITIVE_UI_BLOCKED'});
 else{
  const result=await manager.act(args,owner);assert.equal(result.effectOutcome,['wrong-final-text','permanent-context-loss'].includes(mode)?'unknown':'observed');
  if(mode.includes('context-loss'))assert(result.verificationReadRetries>=1);
  const replay=await manager.act(args,owner);assert.equal(replay.replayed,true);assert.equal(replay.effectOutcome,result.effectOutcome);
 }
 assert.equal(submissions,1);assert.deepEqual(JSON.parse(await fs.readFile(resultFile,'utf8')),{note,submissions:1});assert((await manager.status(binding,owner)).url.endsWith('/submit'));
});
