import https from 'node:https';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readDeviceJson} from './transport.mjs';

const hash=x=>createHash('sha256').update(String(x)).digest();
export function createDeviceHubServer(hub,{key,cert,adminToken}){
  const adminHash=hash(adminToken);
  const server=https.createServer({key,cert,minVersion:'TLSv1.2'},async(req,res)=>{
    const send=(status,value)=>{if(res.destroyed)return;res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
    try{
      if(req.headers.origin) return send(403,{error:{code:'BROWSER_ORIGIN_DENIED'}});
      const url=new URL(req.url,'https://personal-commands-hub'),token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
      if(url.pathname.startsWith('/admin/')){
        if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||!token||!timingSafeEqual(hash(token),adminHash))return send(401,{error:{code:'HUB_ADMIN_REQUIRED'}});
        if(url.pathname==='/admin/devices'&&req.method==='GET')return send(200,{devices:hub.list()});
        const body=await readDeviceJson(req);
        if(url.pathname==='/admin/invite'&&req.method==='POST')return send(200,hub.invite(body));
        if(url.pathname==='/admin/revoke'&&req.method==='POST')return send(200,await hub.revoke(body.deviceId));
        if(url.pathname==='/admin/call'&&req.method==='POST')return send(200,await hub.call(body));
      }
      if(url.pathname==='/enroll'&&req.method==='POST')return send(200,await hub.enroll(await readDeviceJson(req)));
      const match=url.pathname.match(/^\/devices\/([a-zA-Z0-9_-]{1,80})\/(poll|result)$/);
      if(match){
        const [,id,action]=match;
        if(action==='poll'&&req.method==='GET')return send(200,{job:await hub.poll(id,token,url.searchParams.get('session'))});
        if(action==='result'&&req.method==='POST')return send(200,hub.complete(id,token,await readDeviceJson(req,12*1024*1024)));
      }
      send(404,{error:{code:'NOT_FOUND'}});
    }catch(error){send(400,{error:{code:error.code??'DEVICE_REQUEST_FAILED'}});}
  });
  server.headersTimeout=10000;server.requestTimeout=30000;server.maxConnections=100;
  return server;
}
