import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {BrowserSessions} from '../../../agent/src/browser/sessions.mjs';

test('actual legacy worker cannot restore the key-era client through the versioned entry or email return',{timeout:60000},async t=>{
 const publicRoot=path.resolve(fileURLToPath(new URL('../public/',import.meta.url)));
 const legacyWorker=await fs.readFile(new URL('./fixtures/workspace-sw-legacy-20261023.js',import.meta.url));
 const legacyHtml='<html><body><h1>Legacy fixture loading</h1><script type="module" src="/app/app.mjs"></script></body></html>';
 const legacyApp="const marker=crypto.randomUUID();document.body.innerHTML='<h1>Legacy offline shell fixture</h1>';navigator.serviceWorker.register('/app/sw.js',{scope:'/app/'}).then(()=>navigator.serviceWorker.ready).then(()=>{document.body.innerHTML='<h1>Legacy cache ready</h1><p>Legacy load '+marker+'</p>';});";
 const parent=process.platform==='win32'?path.join(path.parse(os.tmpdir()).root,'PCWebQA'):os.tmpdir();await fs.mkdir(parent,{recursive:true});
 let runtime,manager;
 const owner={ownerClientId:'owned-pwa-upgrade-'+randomUUID(),actorKind:'ai'};
 let modern=false,signedIn=false,origin;
 const device={id:randomUUID(),label:'Owned upgrade fixture Mac',platform:'darwin',status:'online',capabilities:[],lastSeen:new Date().toISOString()};
 const server=http.createServer(async(req,res)=>{try{
  const url=new URL(req.url,origin),send=(status,body,type='text/html; charset=utf-8')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store'});res.end(body);};
  if(url.pathname==='/owned-provider-return')return send(200,'<h1>Owned provider return fixture</h1>');
  if(url.pathname.startsWith('/app/api/')){
   let value,status=200;
   if(url.pathname.endsWith('/auth/config'))value={provider:'supabase',emailLink:true,signInUrl:origin+'/app/?app=1'};
   else if(url.pathname.endsWith('/session')){status=signedIn?200:401;value=signedIn?{authenticated:true,user:{id:'11111111-1111-4111-8111-111111111111',email:'owned-upgrade@example.test'},workspace:{id:randomUUID()},expiresAt:Date.now()+3600000}:{error:{code:'WEB_SESSION_REQUIRED'}};}
   else if(url.pathname.endsWith('/devices'))value={devices:[device],observedAt:new Date().toISOString()};
   else if(url.pathname.endsWith('/connection'))value={hubUrl:'https://hub.invalid/mcp/hub',nativeUrlPattern:'https://hub.invalid/mcp/device/{deviceId}'};
   else if(url.pathname.endsWith('/catalog'))value={device,tools:[],observedAt:new Date().toISOString()};
   else{status=404;value={error:{code:'FIXTURE_ROUTE_NOT_IMPLEMENTED'}};}
   return send(status,JSON.stringify(value),'application/json');
  }
  if(!modern&&url.pathname==='/app/sw.js')return send(200,legacyWorker,'text/javascript');
  if(!modern&&['/app/','/app/index.html'].includes(url.pathname))return send(200,legacyHtml);
  if(!modern&&url.pathname==='/app/app.mjs')return send(200,legacyApp,'text/javascript');
  const relative=url.pathname==='/app/'?'app/index.html':url.pathname.slice(1),target=path.resolve(publicRoot,relative);
  if(!target.startsWith(publicRoot+path.sep))return send(404,'');
  try{const bytes=await fs.readFile(target),type=target.endsWith('.mjs')||target.endsWith('.js')?'text/javascript':target.endsWith('.css')?'text/css':target.endsWith('.svg')?'image/svg+xml':target.endsWith('.png')?'image/png':target.endsWith('.webmanifest')?'application/manifest+json':'text/html';return send(200,bytes,type);}catch{return send(404,'');}
 }catch{res.writeHead(500);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await manager?.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));if(runtime)await fs.rm(runtime,{recursive:true,force:true});});
 // Linux isolates both manager and profile authority with ports derived from
 // disposable paths. A parallel fixture can occasionally hash to either port.
 // Authority acquisition precedes browser launch and page effects, so only
 // that refusal can select another fresh fixture state.
 let opened;
 for(let attempt=0;attempt<8;attempt++){
  runtime=await fs.mkdtemp(path.join(parent,'pc-upgrade-'));
  manager=new BrowserSessions({stateDir:runtime,headless:true});
  try{opened=await manager.open({profileId:'owned-legacy-upgrade',operationId:'upgrade-'+randomUUID(),url:origin+'/app/'},owner);break;}
  catch(error){
   if(error.code!=='DEVICE_AUTHORITY_BUSY'||attempt===7)throw error;
   await manager.shutdown();
   await fs.rm(runtime,{recursive:true,force:true});runtime=undefined;manager=undefined;
  }
 }
 const binding={sessionId:opened.sessionId};
 const observe=()=>manager.observe(binding,owner);
 async function until(text,predicate=o=>o.nodes.some(n=>n.name.includes(text))){for(let i=0;i<100;i++){const o=await observe();if(predicate(o))return o;await new Promise(r=>setTimeout(r,100));}throw Error('Not observed: '+text);}
 async function navigate(suffix){const o=await observe();await manager.act({...binding,observationId:o.observationId,operationId:'navigate-'+randomUUID(),action:{kind:'navigate',url:origin+suffix}},owner);}
 const marker=o=>o.nodes.find(n=>n.name.startsWith('Legacy load '))?.name;
 let old=await until('Legacy cache ready');await navigate('/app/');old=await until('a newly executed legacy cached client',o=>!!marker(o)&&marker(o)!==marker(old));modern=true;
 const previousMarker=marker(old);await navigate('/app/');await until('a newly executed stale client after server update',o=>!!marker(o)&&marker(o)!==previousMarker);
 t.diagnostic('Positive stale-cache control: real legacy worker still serves its frozen client after the server updates.');
 await navigate('/app/?app=1');await until('Sign in with email');
 await navigate('/owned-provider-return');await until('Owned provider return fixture');signedIn=true;await navigate('/app/?app=1#devices');await until('owned-upgrade@example.test');await until(device.label);
 const final=await observe();assert.equal(final.nodes.some(n=>n.name.includes('Legacy cache ready')),false);assert(final.url.endsWith('/app/?app=1#devices'));
 t.diagnostic('Verified normal HTTPS/loopback app delivery and callback navigation, using an owned synthetic account; no browser-internal inspection or real email. Legacy worker SHA256 '+createHash('sha256').update(legacyWorker).digest('hex'));
});
