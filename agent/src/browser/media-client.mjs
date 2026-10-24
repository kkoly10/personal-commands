import {WebSocket} from 'ws';
import {randomBytes} from 'node:crypto';
import {browserError} from './chromium.mjs';
const safeCode=e=>/^[A-Z][A-Z0-9_]+$/.test(e?.code??'')?e.code:'BROWSER_VIEWER_UNAVAILABLE';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
// Trusted host-only wiring. Neither MCP arguments nor viewer messages construct
// this callback. The existing registry still verifies kind, generation/revoke.
export function relayHumanConnector(agent,registry,proofs){
 return async()=>{
  const clientId='browser-relay-human';let record=registry.read().clients.find(c=>c.clientId===clientId);
  // A random digest has no issued raw bearer credential. Never hash a public
  // constant here: the ordinary local HTTP verifier would accept that string.
  if(!record){registry.enroll({clientId,kind:'human',digest:randomBytes(32).toString('hex')});record=registry.read().clients.find(c=>c.clientId===clientId);}
  registry.restoreSavedOwner(record);if(record.kind!=='human')throw browserError('BROWSER_VIEWER_IDENTITY_INVALID');
  const proof=Object.freeze({});proofs.set(proof,{clientId,kind:'human',generation:record.generation});return agent.connectClient(proof);
 };
}
export function attachBrowserMedia(agent,{connectHuman,url=agent.config.browserRelayUrl,allowLoopback=false}={}){
 const manager=agent.registry.browserSessions;if(!manager||!url)return null;
 let endpoint;try{endpoint=new URL(url);}catch{throw browserError('BROWSER_RELAY_CONFIGURATION_INVALID');}
 if(endpoint.username||endpoint.password||endpoint.hash||endpoint.search||endpoint.pathname!=='/browser/v1/media'||endpoint.protocol!=='wss:'&&!(allowLoopback&&endpoint.protocol==='ws:'&&endpoint.hostname==='127.0.0.1'))throw browserError('BROWSER_RELAY_CONFIGURATION_INVALID');
 if(typeof connectHuman!=='function')throw browserError('BROWSER_VIEWER_IDENTITY_REQUIRED');
 const entries=new Map();let closed=false,connecting=Promise.resolve();
 const send=(e,m)=>{if(!e.alive||e.ws.readyState!==WebSocket.OPEN||e.ws.bufferedAmount>1500000)return false;const s=JSON.stringify(m);if(Buffer.byteLength(s)>1500000)return false;e.ws.send(s);return true;};
 const detach=async e=>{if(e.detaching)return e.detaching;e.alive=false;clearInterval(e.timer);e.client?.revoke();e.ws.close();return e.detaching=(async()=>{await e.tail.catch(()=>{});await manager.viewerDisconnected(e.sessionId).catch(()=>{});})();};
 async function start(args,c){
  await manager.fence(c);const owned=manager.session(args,c);if(owned.state!=='ready')throw browserError('BROWSER_SESSION_NOT_READY');
  let claims;try{if(typeof args.agentToken!=='string'||args.agentToken.length>2048)throw Error();claims=JSON.parse(Buffer.from(args.agentToken.split('.')[0],'base64url'));if(claims.v!==1||claims.role!=='agent'||![claims.channelId,claims.deviceId,claims.sessionId].every(x=>uuid.test(x??''))||claims.sessionId!==args.sessionId||claims.expiresAt<=Date.now()||claims.expiresAt>Date.now()+900000)throw Error();}catch{throw browserError('BROWSER_RELAY_TICKET_INVALID');}
  const old=entries.get(args.sessionId);if(old?.channelId===claims.channelId)return {sessionId:args.sessionId,channelId:claims.channelId,connected:old.alive};if(old)await detach(old);
  if(closed)throw browserError('BROWSER_RUNTIME_CLOSED');
  const ws=new WebSocket(endpoint,{maxPayload:32768,perMessageDeflate:false,handshakeTimeout:10000});
  const e={ws,sessionId:args.sessionId,channelId:claims.channelId,alive:true,viewer:false,tail:Promise.resolve(),queued:0,client:null};entries.set(args.sessionId,e);
  const ready=new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>{reject(browserError('BROWSER_RELAY_TIMEOUT'));void detach(e);},12000);
   ws.once('open',()=>send(e,{type:'authenticate',ticket:args.agentToken}));
   ws.once('error',()=>{clearTimeout(timeout);reject(browserError('BROWSER_RELAY_UNAVAILABLE'));});
   ws.once('close',()=>{clearTimeout(timeout);reject(browserError('BROWSER_RELAY_UNAVAILABLE'));});
   ws.on('message',bytes=>{
    let m;try{m=JSON.parse(bytes.toString());}catch{void detach(e);return;}
    if(m.type==='welcome'){
     if(e.client||m.role!=='agent'||m.channelId!==claims.channelId||m.sessionId!==claims.sessionId||m.deviceId!==claims.deviceId){void detach(e);return;}
     e.tail=e.tail.then(async()=>{e.client=await connectHuman();if(!e.alive){e.client.revoke();throw browserError('BROWSER_RELAY_UNAVAILABLE');}clearTimeout(timeout);resolve({sessionId:e.sessionId,channelId:e.channelId,connected:true,media:'viewport-jpeg-wss-v1'});}).catch(error=>{clearTimeout(timeout);reject(error);void detach(e);});return;
    }
    if(m.type==='viewer'){
     e.viewer=m.connected===true;
     if(!e.viewer){e.client?.revoke();e.client=null;e.tail=e.tail.catch(()=>{}).then(()=>manager.viewerDisconnected(e.sessionId));}
     return;
    }
    if(m.type!=='request'||!e.viewer||!Number.isSafeInteger(m.id)||!['status','control','input'].includes(m.action)||e.queued>=32){void detach(e);return;}
    e.queued++;e.tail=e.tail.catch(()=>{}).then(async()=>{
     if(!e.alive||!e.viewer)throw browserError('BROWSER_VIEWER_DISCONNECTED');
     e.client??=await connectHuman();
     const result=await e.client.browser(m.action,{...m.args,sessionId:e.sessionId});if(!e.alive||!e.viewer)throw browserError('BROWSER_VIEWER_DISCONNECTED');send(e,{type:'response',id:m.id,value:result});
    }).catch(error=>send(e,{type:'response',id:m.id,error:{code:safeCode(error)}})).finally(()=>e.queued--);
   });
  });
  ws.on('error',()=>{});ws.once('close',()=>{void detach(e);});
  let capturing=false;
  e.timer=setInterval(async()=>{if(capturing||!e.alive||!e.viewer||ws.bufferedAmount>500000)return;capturing=true;try{
   await e.tail.catch(()=>{});if(!e.alive||!e.viewer)return;e.client??=await connectHuman();const state=await e.client.browser('status',{sessionId:e.sessionId}),capture=await e.client.browser('capture',{sessionId:e.sessionId});
   if(!e.alive||!e.viewer)return;const {bytes,...frame}=capture;send(e,{type:'status',value:state});send(e,{type:'frame',frame,jpeg:bytes.toString('base64')});
  }catch(error){send(e,{type:'error',error:{code:safeCode(error)}});}finally{capturing=false;}},350);e.timer.unref();
  return ready;
 }
 const api={connect:(args,c)=>{const result=connecting.catch(()=>{}).then(()=>start(args,c));connecting=result.catch(()=>{});return result;},disconnect:async sessionId=>{const e=entries.get(sessionId);if(e)await detach(e);},close:async()=>{closed=true;await Promise.all([...entries.values()].map(detach));},entries};manager.media=api;return api;
}
