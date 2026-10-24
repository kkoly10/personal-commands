import http from 'node:http';
import {WebSocketServer,WebSocket} from 'ws';
import {verifyRelayTicket} from './browser-tickets.mjs';
import {randomUUID} from 'node:crypto';
const MAX_FRAME=1500000,MAX_CONTROL=32768;
const same=(a,b)=>['channelId','deviceId','sessionId','principal','expiresAt'].every(k=>a[k]===b[k]);
// ChatGPT assigns each app a sandbox subdomain. Opt in to that host family;
// this rule does not grant a session, replace its ticket, or match other domains.
export const chatgptSandboxOrigins='https://*.web-sandbox.oaiusercontent.com';
// ChatGPT's iOS host uses its registered app ID with underscores. Keep this
// observed family narrow; arbitrary underscore labels are not sandbox origins.
const chatgptSandboxOrigin=/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?|asdk_app_[a-f0-9]{32})\.web-sandbox\.oaiusercontent\.com$/;
export const browserOriginAllowed=(origin,rules)=>typeof origin==='string'&&rules.some(rule=>rule===chatgptSandboxOrigins?chatgptSandboxOrigin.test(origin):rule===origin);
// Ephemeral media only. No owner/provider credentials, browser commands or SQL.
// TLS terminates at the operator's reverse proxy; default bind is loopback.
export function createBrowserRelay({secret,allowedOrigins=[],maxChannels=32,now=Date.now,onEvent}={}){
 if(typeof secret!=='string'||secret.length<32||!Array.isArray(allowedOrigins))throw Error('Relay configuration required');
 const channels=new Map(),sockets=new Set();
 // Bounded lifecycle diagnostics only: no ticket, header dump, URL query,
 // page, image or input contents. A logging failure cannot break the relay.
 const report=(event,details={})=>{try{onEvent?.({event,at:new Date(now()).toISOString(),...details});}catch{}};
 const context=req=>{const origin=req.headers.origin;let originKind=origin===undefined?'missing':origin==='null'?'opaque':'invalid',originHost,originPort;try{const value=new URL(origin);originKind=value.protocol==='https:'?'https':value.protocol==='http:'?'http':'other';if(/^[a-z\d_.:\[\]-]{1,253}$/i.test(value.hostname))originHost=value.hostname;if(/^\d{1,5}$/.test(value.port))originPort=value.port;}catch{}return {originKind,...(originHost?{originHost}:{}),...(originPort?{originPort}:{}),client:/iPhone|iPad|iPod/i.test(req.headers['user-agent']??'')?'ios':/Android/i.test(req.headers['user-agent']??'')?'android':'other'};};
 const server=http.createServer((req,res)=>{res.writeHead(req.url==='/healthz'?200:404,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(req.url==='/healthz'?{alive:true,media:'viewport-jpeg-wss-v1',recording:false}:{error:{code:'NOT_FOUND'}}));});
 const wss=new WebSocketServer({noServer:true,maxPayload:MAX_FRAME,perMessageDeflate:false});
 const send=(ws,value,limit=MAX_FRAME)=>{if(ws?.readyState!==WebSocket.OPEN)return false;if(ws.bufferedAmount>limit)return false;const data=JSON.stringify(value);if(Buffer.byteLength(data)>limit)return false;ws.send(data);return true;};
 server.on('upgrade',(req,socket,head)=>{const reason=req.url!=='/browser/v1/media'?'path':sockets.size>=maxChannels*2+8?'capacity':req.headers.origin&&!browserOriginAllowed(req.headers.origin,allowedOrigins)?'origin':null;if(reason){report('upgrade_rejected',{...context(req),reason});socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));});
 wss.on('connection',(ws,req)=>{
  const connectionId=randomUUID(),info={connectionId,...context(req)};report('upgrade_accepted',info);
  sockets.add(ws);let claims,channel,firstFrame=false,authTimer=setTimeout(()=>ws.close(1008,'Authentication required'),5000),expiresTimer,windowStart=now(),count=0;
  ws.on('error',()=>{});
  ws.on('message',(bytes,isBinary)=>{
   try{
    if(isBinary)throw Error();if(now()-windowStart>=1000){windowStart=now();count=0;}if(++count>60)throw Error();
    if(!claims){if(bytes.length>4096)throw Error();const auth=JSON.parse(bytes.toString());if(auth.type!=='authenticate'||Object.keys(auth).sort().join(',')!=='ticket,type')throw Error();const c=verifyRelayTicket(secret,auth.ticket,{now:now()});channel=channels.get(c.channelId);
     if(!channel){if(channels.size>=maxChannels)throw Error();channel={claims:c,used:new Set()};channels.set(c.channelId,channel);}
     if(!same(c,channel.claims)||channel.used.has(c.role))throw Error();channel.used.add(c.role);channel[c.role]=ws;claims=c;clearTimeout(authTimer);expiresTimer=setTimeout(()=>{channel.agent?.close(1008,'Connection expired');channel.viewer?.close(1008,'Connection expired');channels.delete(c.channelId);},Math.max(1,c.expiresAt-now()));expiresTimer.unref();
     send(ws,{type:'welcome',role:c.role,channelId:c.channelId,deviceId:c.deviceId,sessionId:c.sessionId},MAX_CONTROL);
     report('authenticated',{...info,role:c.role,channelId:c.channelId,deviceId:c.deviceId,sessionId:c.sessionId});
     if(channel.agent&&channel.viewer)send(channel.agent,{type:'viewer',connected:true},MAX_CONTROL);
     return;
    }
    if(claims.expiresAt<=now())throw Error();
    if(claims.role==='viewer'){
     if(bytes.length>MAX_CONTROL)throw Error();const m=JSON.parse(bytes.toString());if(m.type!=='request'||!Number.isSafeInteger(m.id)||m.id<1||!['status','control','input'].includes(m.action)||!m.args||typeof m.args!=='object'||Array.isArray(m.args))throw Error();
     if(!send(channel.agent,m,MAX_CONTROL))send(ws,{type:'response',id:m.id,error:{code:'BROWSER_EXECUTOR_UNAVAILABLE'}},MAX_CONTROL);
    }else{
     const m=JSON.parse(bytes.toString());if(!['frame','response','status','error'].includes(m.type))throw Error();if(m.type==='frame'){if(typeof m.jpeg!=='string'||m.jpeg.length>MAX_FRAME-4096||!m.frame||m.frame.sessionId!==claims.sessionId||m.frame.coordinateSpace!=='page_viewport')throw Error();if(send(channel.viewer,m)&&!firstFrame){firstFrame=true;report('first_frame_forwarded',{connectionId,channelId:claims.channelId,deviceId:claims.deviceId,sessionId:claims.sessionId});}}else send(channel.viewer,m,MAX_CONTROL);
    }
   }catch{report(claims?'protocol_rejected':'authentication_rejected',info);ws.close(1008,'Invalid browser connection');}
  });
  ws.on('close',code=>{report('connection_closed',{...info,code,...(claims?{role:claims.role,channelId:claims.channelId,sessionId:claims.sessionId}:{})});clearTimeout(authTimer);clearTimeout(expiresTimer);sockets.delete(ws);if(!claims)return;if(channel?.[claims.role]===ws)delete channel[claims.role];if(claims.role==='viewer')send(channel?.agent,{type:'viewer',connected:false},MAX_CONTROL);else{send(channel?.viewer,{type:'error',error:{code:'BROWSER_EXECUTOR_UNAVAILABLE'}},MAX_CONTROL);channel?.viewer?.close(1012,'Executor disconnected');}if(!channel?.agent&&!channel?.viewer){/* Keep used-role tombstones until expiry. */const timer=setTimeout(()=>channels.delete(claims.channelId),Math.max(1,claims.expiresAt-now()));timer.unref();}});
 });
 const heartbeat=setInterval(()=>{for(const ws of sockets){if(ws.isAlive===false){ws.terminate();continue;}ws.isAlive=false;ws.ping();}},15000);heartbeat.unref();
 wss.on('connection',ws=>{ws.isAlive=true;ws.on('pong',()=>{ws.isAlive=true;});});
 return {server,channels,listen:async({port=0,host='127.0.0.1'}={})=>{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});return 'ws://'+host+':'+server.address().port+'/browser/v1/media';},close:async()=>{clearInterval(heartbeat);for(const ws of sockets)ws.terminate();await new Promise(resolve=>wss.close(resolve));server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
