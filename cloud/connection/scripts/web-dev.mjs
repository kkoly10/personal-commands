import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {handleWebApp} from '../src/web-app.mjs';
import {WebHubStore} from '../src/web-hub-store.mjs';
import {WorkspaceAuth} from '../src/workspace-auth.mjs';
import {serveBrowserEntry} from '../src/browser-entry.mjs';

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
const store = new WebHubStore({url:target.origin,ownerToken});
const auth = process.env.PC_AUTH_SUPABASE_URL ? new WorkspaceAuth({url:process.env.PC_AUTH_SUPABASE_URL,key:process.env.PC_AUTH_SUPABASE_KEY,ownerToken,hubUrl:target.origin}) : undefined;
let origin;
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.mp4':'video/mp4','.webm':'video/webm','.vtt':'text/vtt; charset=utf-8','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
  const started=Date.now(),pathname=new URL(req.url,origin).pathname;
  res.once('finish',()=>process.stdout.write(JSON.stringify({method:req.method,path:pathname,status:res.statusCode,elapsedMs:Date.now()-started})+'\n'));
  try{
    if(req.headers.host!==new URL(origin).host){res.writeHead(403);res.end();return;}
    if(await serveBrowserEntry(req,res,{relayUrl:process.env.PC_BROWSER_RELAY_URL}))return;
    if(pathname.startsWith('/app/api/'))return await handleWebApp(req,res,{store,ownerToken,publicUrl:target.origin,origin,auth,development:true});
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
    if(pathname==='/app'){res.writeHead(308,{location:'/app/'});res.end();return;}
    const relative=decodeURIComponent(pathname).replace(/^\/+/,''),file=path.resolve(root,relative.endsWith('/')?relative+'index.html':relative||'index.html');
    if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(404);res.end();return;}
    const bytes=await fs.readFile(file);
    const headers={'content-type':types[path.extname(file)]??'application/octet-stream','cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"};
    if(/\.(mp4|webm)$/.test(file)){
      headers['accept-ranges']='bytes';
      if(req.headers.range){const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);let start,end;
        if(m&&m[1]){start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),bytes.length-1):bytes.length-1;}
        else if(m&&m[2]){start=Math.max(0,bytes.length-Number(m[2]));end=bytes.length-1;}
        if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=bytes.length||end<start){res.writeHead(416,{...headers,'content-range':'bytes */'+bytes.length});res.end();return;}
        res.writeHead(206,{...headers,'content-range':`bytes ${start}-${end}/${bytes.length}`,'content-length':end-start+1});res.end(req.method==='HEAD'?undefined:bytes.subarray(start,end+1));return;
      }
    }
    res.writeHead(200,{...headers,'content-length':bytes.length});res.end(req.method==='HEAD'?undefined:bytes);
  }catch{if(!res.headersSent)res.writeHead(404,{'content-type':'text/plain'});res.end('Not available.');}
});
const port=Number(process.env.PORT??4319);
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
process.stdout.write(JSON.stringify({service:'Personal Commands web workspace',url:origin+'/app/',upstream:target.origin,mode:'existing_live_hub'})+'\n');
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{server.closeAllConnections();server.close(()=>process.exit(0));});
