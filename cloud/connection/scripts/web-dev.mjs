import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {handleWebApp} from '../src/web-app.mjs';

const root = fileURLToPath(new URL('../public', import.meta.url));
const publicUrl = process.env.PC_PUBLIC_URL ?? 'https://personal-commands-connection.vercel.app';
const target = new URL(publicUrl);
if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash || target.pathname !== '/') throw Error('A clean HTTPS hub origin is required.');
let ownerToken = process.env.PC_OWNER_TOKEN;
if (!ownerToken && process.argv.includes('--live') && process.platform === 'win32') {
  // Existing owner material only. Never create, rotate or print credentials.
  const encrypted = await fs.readFile(path.join(os.homedir(), '.personal-commands-device', 'cloud-service.dpapi'), 'utf8');
  const {windowsHelper} = await import('../../../agent/src/platform/windows.mjs');
  const value = JSON.parse(await windowsHelper('secret', encrypted, ['-Action', 'unprotect']));
  ownerToken = value.owner;
}
if (typeof ownerToken !== 'string' || ownerToken.length < 24) throw Error('Existing PC_OWNER_TOKEN or --live with the existing Windows owner vault is required.');
async function upstream(route, {body, timeout = 65000} = {}) {
  const response = await fetch(target.origin + route, {method:body?'POST':'GET', headers:{authorization:'Bearer '+ownerToken, ...(body?{'content-type':'application/json',accept:'application/json, text/event-stream'}:{})}, ...(body?{body:JSON.stringify(body)}:{}), signal:AbortSignal.timeout(timeout)});
  const raw = await response.text(); let value;
  try {value=JSON.parse(raw.includes('\ndata:')||raw.startsWith('data:')?raw.split('\n').findLast(s=>s.startsWith('data:')).slice(5):raw);} catch {throw Object.assign(Error('Hub response unavailable'),{code:'CONNECTION_DATABASE_UNAVAILABLE'});}
  if(!response.ok)throw Object.assign(Error('Hub request failed'),{code:value.error?.code??'CONNECTION_DATABASE_UNAVAILABLE'});
  return value;
}
const store = {
  async list(){return (await upstream('/admin/devices')).devices;},
  async describe(deviceId){
    const result=await upstream('/mcp/hub',{body:{jsonrpc:'2.0',id:randomUUID(),method:'tools/call',params:{name:'devices.capabilities',arguments:{deviceId}}}});
    if(result.error||result.result?.isError)throw Object.assign(Error('Catalog unavailable'),{code:'DEVICE_CATALOG_UNAVAILABLE'});
    const text=result.result?.content?.filter(c=>c.type==='text').at(-1)?.text;
    try{return JSON.parse(text).tools;}catch{throw Object.assign(Error('Catalog unavailable'),{code:'DEVICE_CATALOG_UNAVAILABLE'});}
  },
  async call(args){try{return await upstream('/admin/call',{body:args});}catch(error){throw Object.assign(error,{requestId:args.requestId,deviceId:args.deviceId,effectOutcome:'unknown'});}},
  receipt(deviceId,requestId){return upstream('/admin/receipt',{body:{deviceId,requestId}});},
  invite(body){return upstream('/admin/invite',{body});}
};
let origin;
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
  const started=Date.now(),pathname=new URL(req.url,origin).pathname;
  res.once('finish',()=>process.stdout.write(JSON.stringify({method:req.method,path:pathname,status:res.statusCode,elapsedMs:Date.now()-started})+'\n'));
  try{
    if(req.headers.host!==new URL(origin).host){res.writeHead(403);res.end();return;}
    if(pathname.startsWith('/app/api/'))return await handleWebApp(req,res,{store,ownerToken,publicUrl:target.origin,origin,development:true});
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
    if(pathname==='/app'){res.writeHead(308,{location:'/app/'});res.end();return;}
    const relative=decodeURIComponent(pathname).replace(/^\/+/,''),file=path.resolve(root,relative.endsWith('/')?relative+'index.html':relative||'index.html');
    if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(404);res.end();return;}
    const bytes=await fs.readFile(file);
    res.writeHead(200,{'content-type':types[path.extname(file)]??'application/octet-stream','cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"});res.end(req.method==='HEAD'?undefined:bytes);
  }catch{if(!res.headersSent)res.writeHead(404,{'content-type':'text/plain'});res.end('Not available.');}
});
const port=Number(process.env.PORT??4319);
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
process.stdout.write(JSON.stringify({service:'Personal Commands web workspace',url:origin+'/app/',upstream:target.origin,mode:'existing_live_hub'})+'\n');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>process.exit(0));});
