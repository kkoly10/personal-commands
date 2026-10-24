// Loopback-only, synthetic MCP/relay fixture. Requires an owned, neutral JPEG.
// It reads no credentials, controls no device and never contacts production.
import http from 'node:http';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {WebSocketServer} from 'ws';
const jpeg=await fs.readFile(process.argv[2]),port=4336,origin='http://127.0.0.1:'+port,width=Number(process.argv[3]??1200),height=Number(process.argv[4]??800);let shortTickets=process.argv.includes('--rotate-soon')?2:0;
if(jpeg.length>1000000||jpeg[0]!==255||jpeg[1]!==216)throw Error('Provide a bounded neutral JPEG from an owned fixture.');
if(!Number.isInteger(width)||width<320||width>3840||!Number.isInteger(height)||height<240||height>2160)throw Error('Provide the actual owned JPEG viewport dimensions.');
const host=await build({entryPoints:[fileURLToPath(new URL('browser-polish-host-ui.mjs',import.meta.url))],bundle:true,write:false,format:'esm',platform:'browser',minify:true});
const events=[],sessions=new Map(),cloudId='33333333-3333-4333-8333-333333333333',initialId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const state=id=>{if(!sessions.has(id))sessions.set(id,{sessionId:id,state:'ready',profileId:'layout-only',controller:'agent',leaseEpoch:1,pageId:'fixture-page',documentGeneration:1,viewportGeneration:1,url:'https://example.com/'});return sessions.get(id);};
const result=args=>{const sessionId=args.sessionId??initialId,value=state(sessionId);return {structuredContent:{...value},_meta:{'pc/browser':{sessionId,execution:args.execution??'cloud',deviceId:args.deviceId??cloudId,url:'ws://127.0.0.1:'+port+'/viewer/'+sessionId,viewerToken:'synthetic-layout-ticket',expiresAt:Date.now()+(shortTickets-->0?62000:600000)}}};};
const server=http.createServer(async(req,res)=>{
 const send=(status,value,type='application/json')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store'});res.end(type==='application/json'?JSON.stringify(value):value);};
 try{
  if(req.headers.host!=='127.0.0.1:'+port)return send(403,{});
  const url=new URL(req.url,origin);
  if(url.pathname==='/'&&req.method==='GET')return send(200,'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Personal Commands · synthetic polish check</title><style>body{margin:0;background:#10191f;font:12px system-ui;color:white}iframe{display:block;width:100%;height:100dvh;border:0}.guard{display:none;position:fixed;left:0;right:0;z-index:10;background:#394b59;color:white;text-align:center;align-items:center;justify-content:center;padding:8px;box-sizing:border-box}.expanded .guard{display:flex}.top{top:0;height:59px}.bottom{bottom:0;height:112px}</style><div class="guard top">Synthetic host top area · 59px</div><iframe id="app" title="Browser panel under test" sandbox="allow-scripts allow-same-origin"></iframe><div class="guard bottom">Synthetic host composer area · 112px<br>No account or native browser is connected.</div><script type="module" src="/host.mjs"></script>','text/html');
  if(url.pathname==='/host.mjs')return send(200,host.outputFiles[0].text,'text/javascript');
  if(url.pathname==='/fixture/page'&&req.method==='GET')return send(200,'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Owned browser interaction fixture</title><style>body{margin:0;background:#f4f7f8;color:#18313d;font:20px/1.5 system-ui}main{max-width:720px;margin:90px auto;padding:36px;background:white;border:1px solid #cbd6dc;border-radius:12px}small{color:#536d78}h1{font-size:36px;line-height:1.2}label{display:grid;gap:8px}input,button{font:inherit;padding:12px;border:1px solid #56717e;border-radius:6px}button{margin-top:16px;background:#c2eddf}output{display:block;margin-top:20px}</style><main><small>Personal Commands · owned test page</small><h1>Browser interaction test</h1><p>This page contains synthetic data. No real account is connected.</p><label>Test field<input id="fixture-value" autocomplete="off" placeholder="Enter a test value"></label><button id="fixture-save" type="button">Save test value</button><output id="fixture-result">Waiting for test input.</output></main><script>document.getElementById("fixture-save").onclick=()=>{document.getElementById("fixture-result").textContent="Saved test value: "+document.getElementById("fixture-value").value;};</script>','text/html');
  if(url.pathname==='/widget'||url.pathname==='/standalone')return send(200,await fs.readFile(new URL('../public/browser/app.html',import.meta.url)),'text/html');
  if(url.pathname==='/app/api/session')return send(200,{authenticated:false,error:{code:'WEB_SESSION_REQUIRED'}});
  if(url.pathname==='/fixture/events'&&req.method==='GET')return send(200,{synthetic:true,events});
  if(req.method!=='POST'||req.headers.origin!==origin)return send(404,{});
  let text='';for await(const part of req){text+=part;if(Buffer.byteLength(text)>4096)return send(413,{});}const value=JSON.parse(text);
  if(url.pathname==='/fixture/drop-view'){events.push({kind:'injected_connection_drop'});for(const ws of sockets.clients)ws.terminate();return send(200,{synthetic:true,dropped:true});}
  if(url.pathname==='/fixture/continuation'){events.push({kind:'continuation',role:value.role});return send(200,{});}
  if(url.pathname!=='/fixture/tool')return send(404,{});
  const {name,args={}}=value;events.push({kind:'tool',name,deviceId:args.deviceId,sessionId:args.sessionId});
  if(name==='browser.workspace.executors')return send(200,{structuredContent:{executors:[{execution:'local',deviceId:'11111111-1111-4111-8111-111111111111',platform:'darwin',label:'Mac · test',status:'online',mediaAvailable:true},{execution:'local',deviceId:'22222222-2222-4222-8222-222222222222',platform:'win32',label:'Windows · test',status:'online',mediaAvailable:true},{execution:'cloud',deviceId:cloudId,platform:'linux',label:'Cloud · test',status:'online',mediaAvailable:true}]}});
  if(name==='browser.workspace.profiles')return send(200,{structuredContent:{execution:args.execution,deviceId:args.deviceId,profiles:[{sessionId:initialId,profileId:'layout-only',state:'ready'}]}});
  if(['browser.workspace','browser.viewer.renew','browser.workspace.recover'].includes(name))return send(200,result(args));
  send(400,{isError:true});
 }catch{send(400,{error:{code:'SYNTHETIC_FIXTURE_FAILED'}});}
});
const sockets=new WebSocketServer({noServer:true});
server.on('upgrade',(req,socket,head)=>{if(req.headers.host!=='127.0.0.1:'+port||!req.url.startsWith('/viewer/'))return socket.destroy();sockets.handleUpgrade(req,socket,head,ws=>sockets.emit('connection',ws,req));});
sockets.on('connection',(ws,req)=>{
 const value=state(req.url.split('/').at(-1)),send=value=>{if(ws.readyState===1)ws.send(JSON.stringify(value));};let timer;
 ws.on('message',raw=>{try{const message=JSON.parse(raw);if(message.type==='authenticate'){send({type:'welcome'});send({type:'status',value});const frame=()=>send({type:'frame',jpeg:jpeg.toString('base64'),frame:{sessionId:value.sessionId,width,height,pageId:value.pageId,documentGeneration:value.documentGeneration,viewportGeneration:value.viewportGeneration}});frame();timer=setInterval(frame,1000);return;}
  if(message.type!=='request')return;const {action,args={}}=message;
  if(action==='control'){value.controller=args.controller;value.leaseEpoch++;events.push({kind:'control',controller:args.controller});}
  if(action==='input'){events.push({kind:'input',eventKind:args.event?.kind,textLength:args.event?.text?.length});if(args.event?.kind==='navigate'){value.url=args.event.url;value.documentGeneration++;send({type:'status',value});}}
  send({type:'response',id:message.id,value:action==='input'?{delivered:true,sequence:args.sequence}:{...value}});
 }catch{send({type:'error',error:{code:'SYNTHETIC_INPUT_INVALID'}});}});
 ws.on('close',()=>clearInterval(timer));
});
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));console.log(JSON.stringify({url:origin,synthetic:true,nativeDevicesUsed:false}));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{for(const ws of sockets.clients)ws.terminate();server.closeAllConnections();server.close(()=>process.exit(0));});
