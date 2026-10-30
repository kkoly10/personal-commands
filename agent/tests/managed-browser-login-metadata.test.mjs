import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {BrowserSessions} from '../src/browser/sessions.mjs';

test('real managed login inspection returns usable controls without protected or revealed field values',{timeout:60000},async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-login-metadata-'));
 const masked='synthetic-masked-login-value',revealed='synthetic-revealed-confirmation-value';
 const server=http.createServer((req,res)=>{
  res.setHeader('content-type','text/html; charset=utf-8');
  if(req.url==='/vault')return res.end('<title>API Keys</title><input type="password" aria-label="Password"><button>Show saved password</button>');
  if(req.url==='/ordinary')return res.end('<title>Project settings</title><label>Project name<input value="ordinary-project-value"></label>');
  const extra=req.url==='/mixed'?'<label>New password<input type="text" value="'+revealed+'"></label><button>Hide password</button>':'';
  res.end('<!doctype html><title>Sign in</title><label>Email<input value="fixture@example.invalid"></label>'+extra+'<label>Password<input type="password" value="'+masked+'"></label><button><span>Show password</span></button><button>Continue with GitHub</button>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const manager=new BrowserSessions({stateDir,headless:true}),owner={ownerClientId:'login-metadata-fixture',actorKind:'ai'};
 t.after(async()=>{await manager.shutdown();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(stateDir,{recursive:true,force:true});});
 const opened=await manager.open({profileId:'login-metadata',url:url+'/login',operationId:'login-open',width:900,height:600},owner);
 const binding={sessionId:opened.sessionId};
 let observed=await manager.observe(binding,owner);
 assert.equal(observed.valuesOmitted,true);
 assert(observed.nodes.some(node=>node.password===true&&node.secureInput===true&&node.ref));
 assert(observed.nodes.some(node=>node.role==='button'&&node.name==='Continue with GitHub'&&node.ref));
 assert(observed.nodes.every(node=>node.value===undefined));
 assert.equal(JSON.stringify(observed).includes(masked),false);
 const browserSession=manager.sessions.get(opened.sessionId),send=browserSession.send.bind(browserSession);let screenshots=0;
 browserSession.send=(method,params)=>{if(method==='Page.captureScreenshot')screenshots++;return send(method,params);};
 await assert.rejects(manager.capture(binding,owner),{code:'SENSITIVE_UI_BLOCKED'});
 assert.equal(screenshots,0);
 for(const route of ['/mixed','/ordinary','/vault']){
  await manager.act({...binding,operationId:'route-'+route.slice(1),observationId:observed.observationId,action:{kind:'navigate',url:url+route}},owner);
  if(route==='/vault'){
   await assert.rejects(manager.observe(binding,owner),error=>error.code==='SENSITIVE_UI_BLOCKED'&&error.details?.reasonCode==='SECRET_WINDOW');
   break;
  }
  observed=await manager.observe(binding,owner);
  if(route==='/mixed'){
   assert.equal(observed.valuesOmitted,true);
   assert(observed.nodes.every(node=>node.value===undefined));
   assert.equal(JSON.stringify(observed).includes(masked),false);
   assert.equal(JSON.stringify(observed).includes(revealed),false);
   await assert.rejects(manager.capture(binding,owner),{code:'SENSITIVE_UI_BLOCKED'});
   assert.equal(screenshots,0,'metadata permission must not expose the revealed password through an image');
  }else{
   assert.equal(observed.valuesOmitted,undefined);
   assert(observed.nodes.some(node=>node.value==='ordinary-project-value'));
  }
 }
});
