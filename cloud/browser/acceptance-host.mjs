// Loopback-only developer harness for ONE disposable, already-open cloud
// fixture session. This is not a production login or a ChatGPT host acceptance.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from '../connection/node_modules/esbuild/lib/main.js';
import {WebHubStore} from '../connection/src/web-hub-store.mjs';
import {createBrowserService} from '../connection/src/browser-service.mjs';
const root=path.resolve(process.argv[2]??'output/browser-cloud'),config=JSON.parse(await fs.readFile(path.join(root,'control-plane.private.json'),'utf8')),bound=JSON.parse(await fs.readFile(path.join(root,'viewer.private.json'),'utf8'));
const service=createBrowserService(new WebHubStore({url:config.url,ownerToken:config.owner}),{ownerToken:config.owner,cloudDeviceId:config.deviceId,relayUrl:config.relayUrl,relaySecret:config.relaySecret});
const bundle=await build({entryPoints:[fileURLToPath(new URL('acceptance-host-ui.mjs',import.meta.url))],nodePaths:[fileURLToPath(new URL('../connection/node_modules',import.meta.url))],bundle:true,write:false,format:'esm',platform:'browser',minify:true});
const html=await fs.readFile(new URL('../connection/public/browser/app.html',import.meta.url));
const port=4320,origin='http://127.0.0.1:'+port;
const server=http.createServer(async(req,res)=>{
 const send=(status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
 try{
  if(req.headers.host!==new URL(origin).host)return send(403,{});
  if(req.url==='/'&&req.method==='GET'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end('<!doctype html><meta charset="utf-8"><title>Personal Commands · Browser acceptance</title><style>body{margin:0;padding:16px;background:#080f14;color:#c7d9e4;font:13px system-ui}p{max-width:1200px;margin:0 auto 12px}iframe{display:block;width:100%;max-width:1200px;height:1000px;border:1px solid #34505f;border-radius:12px;margin:auto}</style><p id="status">Development acceptance · connecting standard MCP Apps bridge…</p><iframe id="app" title="Personal Commands Browser" sandbox="allow-scripts allow-same-origin"></iframe><script type="module" src="/host.mjs"></script>');return;}
  if(req.url==='/host.mjs'&&req.method==='GET'){res.writeHead(200,{'content-type':'text/javascript'});res.end(bundle.outputFiles[0].text);return;}
  if(req.url==='/widget'&&req.method==='GET'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-store','content-security-policy':`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src ${new URL(config.relayUrl).origin}; img-src data: blob:; frame-ancestors ${origin}`});res.end(html);return;}
  if(req.url==='/api/tool'&&req.method==='POST'&&req.headers.origin===origin){
   let text='';for await(const part of req){text+=part;if(Buffer.byteLength(text)>4096)return send(413,{});}const {name,args={}}=JSON.parse(text);
   if(name==='browser.workspace.executors'){const value=await service.executors();return send(200,{content:[{type:'text',text:'Owned cloud qualification executor'}],structuredContent:{...value,executors:value.executors.filter(d=>d.deviceId===bound.deviceId)}});}
   if(!['browser.viewer.renew','browser.workspace.recover'].includes(name)||args.deviceId!==undefined&&args.deviceId!==bound.deviceId||args.sessionId!==undefined&&args.sessionId!==bound.sessionId)return send(403,{});
   if(name==='browser.workspace.recover'){if(!/^[a-zA-Z0-9][\w-]{7,79}$/.test(args.operationId??''))return send(400,{});return send(200,await service.recover({execution:'cloud',sessionId:bound.sessionId,deviceId:bound.deviceId,operationId:args.operationId}));}
   return send(200,await service.viewer({execution:'cloud',sessionId:bound.sessionId,deviceId:bound.deviceId}));
  }
  send(404,{});
 }catch(error){send(400,{error:{code:/^[A-Z_]+$/.test(error.code??'')?error.code:'ACCEPTANCE_UNAVAILABLE'}});}
});
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));console.log(JSON.stringify({url:origin,onlyDisposableSession:true,realChatHost:false}));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>process.exit(0));});
