// Disposable full-stack acceptance: real native Chromium and relay; emulated
// AppBridge host and iPhone WebKit. No owner account, profile or credentials.
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {AsyncLocalStorage} from 'node:async_hooks';
import {build} from '../node_modules/esbuild/lib/main.js';
import {AgentRuntime} from '../../../agent/src/runtime.mjs';
import {ClientRegistry} from '../../../agent/src/client-registry.mjs';
import {attachBrowserMedia,relayHumanConnector} from '../../../agent/src/browser/media-client.mjs';
import {tempConfig} from '../../../agent/tests/helpers.mjs';
import {createBrowserRelay} from '../src/browser-relay.mjs';
import {createBrowserService} from '../src/browser-service.mjs';
const [modulePath,output='output/playwright/browser-toolbar',engineList='webkit,chromium']=process.argv.slice(2),engines=engineList.split(',');
if(engines.some(x=>!['webkit','chromium'].includes(x)))throw Error('Choose only installed WebKit or Chromium engines.');
if(!modulePath)throw Error('Pass the installed Playwright module path; no dependency download is performed.');
const {webkit,chromium,devices}=createRequire(import.meta.url)(modulePath),root=path.resolve(output);await fs.mkdir(root,{recursive:true});
const config=await tempConfig({mode:'full',enableBrowserControl:true,managedBrowserHeadless:true,localMcpToken:randomBytes(32).toString('base64url')}),registry=new ClientRegistry(config).init(),proofs=new WeakMap();
const runtime=await new AgentRuntime(config,{authenticateClient:proof=>{if(!proofs.has(proof))throw Error('Unverified test identity');return registry.restoreSavedOwner(proofs.get(proof));}}).init();
const allowedOrigins=[],secret=randomBytes(32).toString('base64url'),relay=createBrowserRelay({secret,allowedOrigins}),relayUrl=await relay.listen();attachBrowserMedia(runtime,{url:relayUrl,allowLoopback:true,connectHuman:relayHumanConnector(runtime,registry,proofs)});
const deviceId=randomUUID(),store={list:async()=>[{id:deviceId,status:'online',platform:process.platform,label:'Disposable toolbar fixture',capabilities:runtime.listTools().map(t=>t.name)}],call:a=>runtime.call(a.tool,a.args)},service=createBrowserService(store,{ownerToken:'synthetic-toolbar-owner',relayUrl,relaySecret:secret,allowLoopback:true});
const host=await build({entryPoints:[fileURLToPath(new URL('../../browser/agent-first-host-ui.mjs',import.meta.url))],nodePaths:[fileURLToPath(new URL('../node_modules',import.meta.url))],bundle:true,write:false,format:'esm',platform:'browser'}),html=await fs.readFile(new URL('../public/browser/app.html',import.meta.url));
let bound,origin,loads=0,continuations=0;const captures=[],checks=[],errors=[],relayIssues=[],protocolFailures=[],trace=new AsyncLocalStorage();
const server=http.createServer(async(req,res)=>{const send=(status,value,type='application/json')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store'});res.end(type==='application/json'?JSON.stringify(value):value);};try{
 const route=new URL(req.url,origin).pathname;
 if(route==='/favicon.ico')return send(204,'','image/x-icon');
 if(route.startsWith('/fixture/')){loads++;return send(200,'<!doctype html><meta charset="utf-8"><title>Toolbar acceptance</title><h1>'+route.slice(9)+'</h1><label>Public demo note <input aria-label="Public demo note"></label><a href="/fixture/second">Next page</a>','text/html');}
 if(route==='/')return send(200,'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Toolbar acceptance host</title><style>body{margin:0;background:#10191f;color:#edf4f7}iframe{width:100%;height:100dvh;display:block;border:0}</style><iframe id="app" title="Disposable browser" sandbox="allow-scripts allow-same-origin"></iframe><script type="module" src="/host.mjs"></script>','text/html');
 if(route==='/host.mjs')return send(200,host.outputFiles[0].text,'text/javascript');
 if(route==='/widget'){res.setHeader('content-security-policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src "+new URL(relayUrl).origin+"; img-src data: blob:; frame-ancestors "+origin);return send(200,html,'text/html');}
 if(req.method!=='POST'||req.headers.origin!==origin)return send(403,{});
 let body='';for await(const part of req){body+=part;if(body.length>8192)return send(413,{});}const value=JSON.parse(body);
 if(route==='/api/continuation'){continuations++;return send(200,{});}
 if(route!=='/api/tool')return send(404,{});
 if(value.name==='browser.workspace.executors')return send(200,{structuredContent:await service.executors()});
 if(value.name==='browser.workspace.profiles')return send(200,{structuredContent:await service.profiles({execution:bound.execution,deviceId:bound.deviceId})});
 if(value.name==='browser.viewer.renew'||value.name==='browser.workspace')return send(200,await service.viewer(bound));
 return send(403,{});
 }catch(error){send(400,{error:{code:error.code??'TEST_HARNESS_FAILED'}});}
});
const wait=async check=>{for(let i=0;i<150;i++){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error('Acceptance condition timed out');};
let browser,activePage;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;allowedOrigins.push(origin);
 const opened=await service.workspace({execution:'local',deviceId,profileId:'uat-toolbar',operationId:'toolbar-fixture-open',url:origin+'/fixture/first',width:1000,height:700});bound={execution:'local',deviceId,sessionId:opened.structuredContent.sessionId};const pid=opened.structuredContent.pid,initialPage=opened.structuredContent.pageId;
 const manager=runtime.registry.browserSessions,connection=manager.sessions.get(bound.sessionId).connection,send=connection.send.bind(connection),nativeInput=manager.input.bind(manager);
 manager.input=(args,context)=>trace.run({inputKind:args.event.kind},()=>nativeInput(args,context));
 connection.send=async(method,...args)=>{try{return await send(method,...args);}catch(error){protocolFailures.push({method,inputKind:trace.getStore()?.inputKind,code:error.code});throw error;}};
 for(const engine of engines){
  browser=await (engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{channel:'chrome'}:{})});
  console.log(JSON.stringify({phase:'engine_started',engine}));
  const context=await browser.newContext(engine==='webkit'?{...devices['iPhone 13'],viewport:{width:390,height:844}}:{viewport:{width:1024,height:800}}),page=await context.newPage();activePage=page;page.on('pageerror',e=>errors.push({engine,message:e.message}));page.on('console',e=>{if(e.type()==='error')errors.push({engine,message:e.text().slice(0,400)});});
  page.on('websocket',socket=>{const actions=new Map();socket.on('framesent',e=>{try{const m=JSON.parse(e.payload);if(m.type==='request')actions.set(m.id,m.action);}catch{}});socket.on('framereceived',e=>{try{const m=JSON.parse(e.payload);if(m.error)relayIssues.push({engine,type:m.type,action:actions.get(m.id),code:m.error.code});}catch{}});});
  await page.goto(origin);const f=page.frameLocator('#app');await f.locator('#screen').waitFor({state:'visible',timeout:30000});
  const press=async selector=>{const el=f.locator(selector);await el.waitFor({state:'visible'});if(engine==='webkit')await el.tap();else await el.click();};
  const address=()=>f.locator('#url'),native=()=>runtime.call('browser.session.status',{sessionId:bound.sessionId});
  if(engine==='webkit'){
   await press('#url');assert.deepEqual(await address().evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,(await address().inputValue()).length]);
   const long=origin+'/fixture/second?public='+('long-url-'.repeat(40));await page.keyboard.insertText(long);assert.equal(await address().inputValue(),long,'Typing replaces the entire selected address');await press('#go');await wait(async()=>(await native()).url===long);await wait(()=>f.locator('#back').isEnabled());
   await press('#back');await wait(async()=>(await native()).url===origin+'/fixture/first');await wait(()=>f.locator('#forward').isEnabled());await press('#forward');await wait(async()=>(await native()).url===long);
   const before=loads;await press('#more');assert.equal((await f.locator('#more').textContent()).trim(),'');await press('#reload');await wait(()=>loads===before+1);await wait(()=>f.locator('#back').isEnabled());assert.equal(loads,before+1);
   checks.push({engine,firstTapSelectsAll:true,typingReplacesLongAddress:true,nativeBackAndForward:true,oneReload:true,iconDisclosure:true});
  }
  await press('#url');assert.deepEqual(await address().evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,(await address().inputValue()).length]);
  // A second tap/click is a caret placement, rather than another select-all.
  await press('#url');const caret=await address().evaluate(e=>[e.selectionStart,e.selectionEnd]);assert.equal(caret[0],caret[1]);
  await address().fill('example.org/unsent-draft');await press('#more');
  const internal=runtime.registry.browserSessions.sessions.get(bound.sessionId);await runtime.registry.browserSessions.evaluate(internal,"history.replaceState({},'', '/fixture/changed-by-page')");await wait(async()=>(await native()).url===origin+'/fixture/changed-by-page');await new Promise(r=>setTimeout(r,500));assert.equal(await address().inputValue(),'example.org/unsent-draft');
  await page.keyboard.press('Escape');assert.equal(await f.locator('#more').getAttribute('aria-expanded'),'false');assert.equal(await f.locator('#more').evaluate(e=>e===document.activeElement),true);
  await press('#url');await page.keyboard.press('Escape');assert.equal(await address().inputValue(),origin+'/fixture/changed-by-page');
  await press('#expand');
  const capture=async name=>{assert(!await f.locator('#message').isVisible()||!/^BROWSER_/.test(await f.locator('#message').textContent()),'No raw protocol warning remains in a healthy view');const file=engine+'-'+name+'.png';await page.screenshot({path:path.join(root,file)});captures.push(file);};
  const reachable=async id=>{const el=f.locator('#'+id);await el.scrollIntoViewIfNeeded();const b=await el.boundingBox();assert(b&&b.width>=43&&b.height>=43,id+' keeps a touch target');const vp=page.viewportSize();assert(b.x>=-1&&b.x+b.width<=vp.width+1,id+' fits width');if(engine==='webkit')assert(b.y>=58&&b.y+b.height<=vp.height-111,id+' fits protected phone area');assert(await el.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit);}),id+' is actually clickable, not underneath a sticky control');};
  for(const id of ['url','back','forward','more','expand'])await reachable(id);await capture('expanded');
  if(engine==='webkit'){
   for(const width of [320,390]){await page.setViewportSize({width,height:844});for(const id of ['url','back','forward','more'])await reachable(id);assert(await f.locator('body').evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No sideways panel overflow');await capture('width-'+width);}
   if(await f.locator('#take').isVisible())await press('#take');await press('#type');await page.setViewportSize({width:390,height:500});for(const id of ['url','text','send','return'])await reachable(id);await press('#keys summary');for(const id of ['enter','show','clear'])await reachable(id);await capture('keyboard-height');
   await page.setViewportSize({width:844,height:390});for(const id of ['url','more','return'])await reachable(id);await capture('landscape');await page.setViewportSize({width:390,height:844});await press('#typing-close');
  }
  checks.push({engine,selectAllAndCaretEditing:true,dirtyAddressRetained:true,escapeRestoresCurrentUrl:true,escapeClosesOptionsAndRestoresFocus:true,expandedControlsReachable:true});
  await context.close();await browser.close();browser=null;
 }
 const final=await runtime.call('browser.session.status',{sessionId:bound.sessionId});assert.equal(final.pid,pid);assert.equal(final.pageId,initialPage);assert.equal(final.sessionId,bound.sessionId);assert.deepEqual(errors,[]);assert.deepEqual(relayIssues.filter(e=>e.action==='input'),[],'No human input failure is hidden by a successful page load');
 const evidence={passed:true,at:new Date().toISOString(),realNativeBrowser:true,realAuthenticatedRelay:true,emulatedChatHost:true,physicalPhone:false,checks,captures,loads,continuations,sameBrowserPid:true,samePageId:true,pageErrors:errors,relayIssues};await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
}catch(error){let ui;try{const f=activePage.frameLocator('#app');ui={message:await f.locator('#message').textContent(),state:await f.locator('#state').textContent()};await activePage.screenshot({path:path.join(root,'failure.png')});}catch{}await fs.writeFile(path.join(root,'failure.json'),JSON.stringify({error:error.message,ui,checks,captures,errors,relayIssues,protocolFailures},null,2)+'\n');throw error;}
finally{await browser?.close();await runtime.close();await relay.close();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(config.__root,{recursive:true,force:true});}
