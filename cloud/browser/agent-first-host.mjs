// Owned-session operator harness. Real device/relay, synthetic chat host.
// No owner credential or viewer ticket is written into public evidence.
import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {build} from '../connection/node_modules/esbuild/lib/main.js';
import {WebHubStore} from '../connection/src/web-hub-store.mjs';import {createBrowserService} from '../connection/src/browser-service.mjs';
const [privateDirectory,deviceId,sessionId,execution='local',portInput='4320']=process.argv.slice(2);
if(!privateDirectory||!/^[a-f0-9-]{36}$/.test(deviceId??'')||!/^[a-f0-9-]{36}$/.test(sessionId??'')||!['local','cloud'].includes(execution))throw Error('Pass one explicit owned session');
const config=JSON.parse(await fs.readFile(path.join(privateDirectory,'control-plane.private.json'),'utf8')),store=new WebHubStore({url:config.url,ownerToken:config.owner}),service=createBrowserService(store,{ownerToken:config.owner,cloudDeviceId:config.deviceId,relayUrl:config.relayUrl,relaySecret:config.relaySecret}),bound={execution,deviceId,sessionId};
const initial=await service.call('browser.session.status',bound);if(!initial.profileId.startsWith('uat-'))throw Error('Harness only admits a disposable uat- profile');
const host=await build({entryPoints:[fileURLToPath(new URL('agent-first-host-ui.mjs',import.meta.url))],nodePaths:[fileURLToPath(new URL('../connection/node_modules',import.meta.url))],bundle:true,write:false,format:'esm',platform:'browser',minify:true});
const html=await fs.readFile(new URL('../connection/public/browser/app.html',import.meta.url)),port=Number(portInput),origin='http://127.0.0.1:'+port,events=[];
const server=http.createServer(async(req,res)=>{const send=(status,value,type='application/json')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store'});res.end(type==='application/json'?JSON.stringify(value):value);};
 try{
  if(req.headers.host!==new URL(origin).host)return send(403,{});
  const route=new URL(req.url,origin).pathname;
  if(req.method==='GET'&&route==='/')return send(200,'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Emulated iPhone · actual owned browser</title><style>body{margin:0;background:#10191f;color:white;font:12px system-ui}iframe{display:block;width:100%;height:100dvh;border:0}.guard{display:none;position:fixed;left:0;right:0;z-index:10;background:#394b59;text-align:center;align-items:center;justify-content:center;box-sizing:border-box;pointer-events:none}.expanded .guard{display:flex}.top{top:0;height:59px}.bottom{bottom:0;height:112px}</style><div class="guard top">Emulated phone safe area</div><iframe id="app" title="Live Personal Commands browser" sandbox="allow-scripts allow-same-origin"></iframe><div class="guard bottom">Emulated chat composer area</div><script type="module" src="/host.mjs"></script>','text/html');
  if(req.method==='GET'&&route==='/host.mjs')return send(200,host.outputFiles[0].text,'text/javascript');
  if(req.method==='GET'&&route==='/widget'){res.setHeader('content-security-policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src "+new URL(config.relayUrl).origin+"; img-src data: blob:; frame-ancestors "+origin);return send(200,html,'text/html');}
  if(req.method==='GET'&&route==='/api/events')return send(200,{realNativeBrowser:true,realChatHost:false,physicalPhone:false,deviceId,sessionId,events});
  if(req.method!=='POST'||req.headers.origin!==origin)return send(403,{});
  let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>4096)return send(413,{});}const value=JSON.parse(text);
  if(route==='/api/continuation'){events.push({kind:'continuation',at:Date.now(),role:value.role});return send(200,{});}
  if(route!=='/api/tool')return send(404,{});
  const {name,args={}}=value;
  if(args.deviceId!==undefined&&args.deviceId!==deviceId||args.sessionId!==undefined&&args.sessionId!==sessionId||args.execution!==undefined&&args.execution!==execution)return send(403,{});
  events.push({kind:'tool',at:Date.now(),name});
  if(name==='browser.workspace.executors'){const result=await service.executors();return send(200,{structuredContent:{...result,executors:result.executors.filter(d=>d.deviceId===deviceId)}});}
  if(name==='browser.workspace.profiles'){const result=await service.profiles({execution,deviceId});return send(200,{structuredContent:{...result,profiles:result.profiles.filter(p=>p.sessionId===sessionId)}});}
  if(!['browser.viewer.renew','browser.workspace'].includes(name))return send(403,{});
  return send(200,await service.viewer(bound));
 }catch(error){send(400,{error:{code:/^[A-Z_]+$/.test(error.code??'')?error.code:'ACCEPTANCE_UNAVAILABLE'}});}
});
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));console.log(JSON.stringify({ready:true,url:origin,deviceId,sessionId,realNativeBrowser:true,realChatHost:false,physicalPhone:false}));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>process.exit(0));});
