import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {verifiedBrowserClick,clickTargetInspectionSource} from '../src/browser/actionability.mjs';

const fixture = mode => `<!doctype html><meta charset="utf-8"><title>Owned actionability ${mode}</title>
<style>body{margin:0;font:16px sans-serif}#target{position:absolute;left:60px;top:120px;width:260px;height:60px}#cover{position:fixed;left:55px;top:110px;width:${mode==='partial'?'200':'280'}px;height:80px;background:#ddd;z-index:10}#nav{position:fixed;left:0;top:0;width:40px;height:350px;background:#ccc;z-index:20}#nav:hover{width:230px}#nav button{margin-top:15px;width:35px;height:50px}#results{position:absolute;left:500px;top:20px}</style>
${mode==='hover'?'<nav id="nav"><button aria-label="Open editor">Edit</button></nav>':''}
<button id="target" aria-label="Schema public" ${mode==='disabled'?'disabled':''}>Schema public</button>
${['partial','full','transient','cancel','navigation'].includes(mode)?'<div id="cover" aria-label="Owned covering panel"></div>':''}
<output id="results">Ready</output><script>
const mode=${JSON.stringify(mode)};window.events=[];document.addEventListener('click',e=>{const id=e.target.id||e.target.closest('nav')?.id||'other';const entry={id,trusted:e.isTrusted};events.push(entry);fetch('/event',{method:'POST',body:JSON.stringify({mode,...entry})});results.textContent='events '+events.length;});
if(mode==='hover-cover')target.addEventListener('pointerenter',()=>{if(!document.getElementById('cover')){const c=document.createElement('div');c.id='cover';document.body.append(c)}});
if(mode==='shift')target.addEventListener('pointerenter',()=>{target.style.left='380px'},{once:true});
</script>`;

async function harness(t){
 const events=[];const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-actionability-'));
 const server=http.createServer(async(req,res)=>{if(req.url==='/event'){let text='';for await(const chunk of req)text+=chunk;events.push(JSON.parse(text));res.end('ok');return;}res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fixture(new URL(req.url,'http://127.0.0.1').pathname.slice(1)));});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const m=new BrowserSessions({stateDir:root,headless:true}),owner={ownerClientId:'owned-actionability-test',actorKind:'ai'};
 t.after(async()=>{await m.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true});});
 const opened=await m.open({profileId:'owned-actionability',operationId:'owned-actionability-open',url:'http://127.0.0.1:'+server.address().port+'/partial'},owner);
 const binding={sessionId:opened.sessionId},s=m.sessions.get(opened.sessionId);let operation=0;
 async function observe(){return m.observe(binding,owner);}
 async function act(name='Schema public',role='button',ctx=owner){const o=await observe();const matches=o.nodes.filter(n=>n.name===name&&n.role===role);assert.equal(matches.length,1);return m.act({...binding,operationId:'owned-actionability-'+(++operation),observationId:o.observationId,action:{kind:'click',ref:matches[0].ref}},ctx);}
 async function navigate(mode){const o=await observe();await m.act({...binding,operationId:'owned-navigation-'+(++operation),observationId:o.observationId,action:{kind:'navigate',url:'http://127.0.0.1:'+server.address().port+'/'+mode}},owner);}
 async function count(mode,id){await delay(80);return events.filter(e=>e.mode===mode&&e.id===id);}
 return {m,s,owner,binding,act,navigate,count,observe,events};
}

async function withSlowClickCdp(session,run,onProbe=()=>{}){
 const original=session.send;
 session.send=async(method,args)=>{
  const probe=method==='Runtime.callFunctionOn'&&args.functionDeclaration===clickTargetInspectionSource;
  if(probe||method==='Input.dispatchMouseEvent'&&args.type==='mouseMoved'){if(probe)onProbe();await delay(600);}
  return original(method,args);
 };
 try{return await run();}finally{session.send=original;}
}

test('verified browser clicks handle visible edges, hover and transient layout without forcing overlays',{timeout:60000},async t=>{
 const h=await harness(t);
 await t.test('an uncovered part remains usable when the center is obscured',async()=>{await h.act();const events=await h.count('partial','target');assert.equal(events.length,1);assert.equal(events[0].trusted,true);assert.equal((await h.count('partial','cover')).length,0);});
 await t.test('hover-expanded sidebar does not trap the next selector action',async()=>{await h.navigate('hover');await h.act('Open editor');await h.act();assert.equal((await h.count('hover','target')).length,1);});
 await t.test('temporary full cover is awaited before exactly one click',async()=>{await h.navigate('transient');await h.m.evaluate(h.s,"setTimeout(()=>document.getElementById('cover').remove(),600);true");await h.act();assert.equal((await h.count('transient','target')).length,1);assert.equal((await h.count('transient','cover')).length,0);});
 await t.test('permanent full cover never receives a forced click',async()=>{await h.navigate('full');await assert.rejects(h.act(),{code:'BROWSER_ELEMENT_OBSCURED'});assert.equal((await h.count('full','target')).length,0);assert.equal((await h.count('full','cover')).length,0);});
 await t.test('an overlay that appears on hover is rechecked before pressing',async()=>{await h.navigate('hover-cover');await assert.rejects(h.act(),{code:'BROWSER_ELEMENT_OBSCURED'});assert.equal((await h.count('hover-cover','target')).length,0);assert.equal((await h.count('hover-cover','cover')).length,0);});
 await t.test('a target moving on hover is remeasured without duplicate events',async()=>{await h.navigate('shift');await h.act();assert.equal((await h.count('shift','target')).length,1);});
 await t.test('successful slow authorization guards do not masquerade as unstable geometry',async()=>{
  await h.navigate('slow-guard');let guards=0;
  await h.act('Schema public','button',{...h.owner,assertActive:async()=>{guards++;await delay(220);}});
  const events=await h.count('slow-guard','target');assert.equal(events.length,1);assert.equal(events[0].trusted,true);assert(guards>3);
 });
 await t.test('successful slow CDP responses still produce one click after stable fresh samples',async()=>{
  await h.navigate('slow-cdp');let probes=0;
  await withSlowClickCdp(h.s,()=>h.act(),()=>{probes++;});
  const events=await h.count('slow-cdp','target');assert.equal(events.length,1);assert.equal(events[0].trusted,true);assert.equal(probes,4);
 });
 await t.test('cancellation during a slow CDP read is rechecked before any click',async()=>{
  await h.navigate('slow-cdp-cancel');let cancelled=false,timer,probes=0;
  try{await withSlowClickCdp(h.s,()=>assert.rejects(h.act('Schema public','button',{...h.owner,assertActive:async()=>{if(cancelled)throw Object.assign(Error('Owned slow CDP cancellation'),{code:'TASK_CANCELLED'});}}),{code:'TASK_CANCELLED'}),()=>{probes++;timer=setTimeout(()=>{cancelled=true;},150);});}finally{clearTimeout(timer);}
  assert.equal(probes,1);assert.equal((await h.count('slow-cdp-cancel','target')).length,0);
 });
 await t.test('slow CDP still checks a new overlay after the durable journal save',async()=>{
  await h.navigate('slow-cdp-overlay');const original=h.m.save.bind(h.m);let armed=true;
  h.m.save=async session=>{await original(session);if(armed&&session.held.has('left')){armed=false;await h.m.evaluate(session,"const c=document.createElement('div');c.id='cover';document.body.append(c);true");}};
  try{await withSlowClickCdp(h.s,()=>assert.rejects(h.act(),{code:'BROWSER_ELEMENT_OBSCURED'}));}finally{h.m.save=original;}
  assert.equal(armed,false);assert.equal((await h.count('slow-cdp-overlay','target')).length,0);assert.equal((await h.count('slow-cdp-overlay','cover')).length,0);
 });
 await t.test('a slow guard still cancels after the fresh hit probe and before input',async()=>{
  await h.navigate('slow-cancel');const original=h.s.send;let cancelled=false,probes=0,presses=0;
  h.s.send=async(method,args)=>{if(method==='Input.dispatchMouseEvent'&&args.type==='mousePressed')presses++;const result=await original(method,args);if(method==='Runtime.callFunctionOn'&&args.functionDeclaration===clickTargetInspectionSource){probes++;cancelled=true;}return result;};
  try{await assert.rejects(h.act('Schema public','button',{...h.owner,assertActive:async()=>{await delay(220);if(cancelled)throw Object.assign(Error('Owned slow cancellation'),{code:'TASK_CANCELLED'});}}),{code:'TASK_CANCELLED'});}finally{h.s.send=original;}
  assert.equal(probes,1);assert.equal(presses,0);assert.equal((await h.count('slow-cancel','target')).length,0);
 });
 await t.test('a slow authorized path still rejects an overlay appearing after the durable journal save',async()=>{
  await h.navigate('slow-overlay');const original=h.m.save.bind(h.m);let armed=true;
  h.m.save=async session=>{await original(session);if(armed&&session.held.has('left')){armed=false;await h.m.evaluate(session,"const c=document.createElement('div');c.id='cover';document.body.append(c);true");}};
  try{await assert.rejects(h.act('Schema public','button',{...h.owner,assertActive:async()=>{await delay(220);}}),{code:'BROWSER_ELEMENT_OBSCURED'});}finally{h.m.save=original;}
  assert.equal(armed,false);assert.equal((await h.count('slow-overlay','target')).length,0);assert.equal((await h.count('slow-overlay','cover')).length,0);
 });
 await t.test('disabled target remains blocked',async()=>{await h.navigate('disabled');await assert.rejects(h.act(),{code:'BROWSER_ELEMENT_DISABLED'});assert.equal((await h.count('disabled','target')).length,0);});
 await t.test('stop during actionability waiting cancels before input',async()=>{await h.navigate('cancel');let stopped=false;const timer=setTimeout(()=>{stopped=true},150);try{await assert.rejects(h.act('Schema public','button',{...h.owner,assertActive:async()=>{if(stopped)throw Object.assign(Error('Owned cancellation'),{code:'TASK_CANCELLED'})}}),{code:'TASK_CANCELLED'});}finally{clearTimeout(timer)}assert.equal((await h.count('cancel','target')).length,0);});
 await t.test('same operation replay does not produce another browser event',async()=>{await h.navigate('replay');const o=await h.observe();const request={...h.binding,operationId:'owned-replayed-click',observationId:o.observationId,action:{kind:'click',ref:o.nodes.find(n=>n.name==='Schema public'&&n.role==='button').ref}};await h.m.act(request,h.owner);const again=await h.m.act(request,h.owner);assert.equal(again.replayed,true);assert.equal((await h.count('replay','target')).length,1);});
 await t.test('clipped target uses a point inside the actual visible part',async()=>{await h.navigate('clipped');await h.m.evaluate(h.s,"const box=document.createElement('div');box.style='position:absolute;left:60px;top:120px;width:70px;height:65px;overflow:hidden';document.body.append(box);box.append(target);target.style.left='0px';target.style.top='0px';true");await h.act();assert.equal((await h.count('clipped','target')).length,1);});
 await t.test('last-moment cover after journal save prevents the press',async()=>{await h.navigate('journal-race');const original=h.m.save.bind(h.m);let armed=true;h.m.save=async session=>{await original(session);if(armed&&session.held.has('left')){armed=false;await h.m.evaluate(session,"const c=document.createElement('div');c.id='cover';document.body.append(c);true");}};try{await assert.rejects(h.act(),{code:'BROWSER_ELEMENT_OBSCURED'});}finally{h.m.save=original;}assert.equal((await h.count('journal-race','target')).length,0);assert.equal((await h.count('journal-race','cover')).length,0);});
 await t.test('removing the target while waiting never clicks its replacement',async()=>{await h.navigate('cancel');await h.m.evaluate(h.s,"setTimeout(()=>{target.remove();const b=document.createElement('button');b.id='replacement';b.textContent='Replacement';document.body.append(b)},150);true");await assert.rejects(h.act(),e=>['BROWSER_ELEMENT_STALE','BROWSER_PROTOCOL_FAILED'].includes(e.code));assert.equal((await h.count('cancel','replacement')).length,0);});
 await t.test('a changed control epoch interrupts the pre-click wait',async()=>{await h.navigate('cancel');const epoch=h.s.epoch;const timer=setTimeout(()=>{h.s.epoch++},150);try{await assert.rejects(h.act(),{code:'BROWSER_CONTROL_DENIED'});}finally{clearTimeout(timer);h.s.epoch=epoch;}assert.equal((await h.count('cancel','target')).length,0);});
 await t.test('navigation during waiting never reuses the target in a new document',async()=>{await h.navigate('navigation');await h.m.evaluate(h.s,"setTimeout(()=>location.href='/replacement',150);true");await assert.rejects(h.act(),e=>['BROWSER_OBSERVATION_STALE','BROWSER_ELEMENT_STALE','BROWSER_PROTOCOL_FAILED'].includes(e.code));assert.equal((await h.count('replacement','target')).length,0);});
});

test('an authorization guard beyond the absolute ceiling cannot dispatch input when it eventually settles',{timeout:16000},async()=>{
 const calls=[],session={pageId:'owned-page',documentGeneration:1,viewportGeneration:1,held:new Set(),send:async method=>{calls.push(method);return {};}};
 let finish;const pendingGuard=new Promise(resolve=>{finish=resolve;});
 await assert.rejects(verifiedBrowserClick(session,{},()=>pendingGuard,async()=>{}),{code:'BROWSER_ACTIONABILITY_TIMEOUT'});
 finish();await delay(50);
 assert.deepEqual(calls,[]);assert.equal(session.held.size,0);
});
