import {createHash,randomUUID} from 'node:crypto';
import {signRelayTicket} from './browser-tickets.mjs';
const fail=code=>Object.assign(Error(code),{code});
const id=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const unwrap=(value,deviceId)=>{if(value?.error)throw fail(value.error.code??'BROWSER_EXECUTOR_UNAVAILABLE');if(value?.pending)throw Object.assign(fail('BROWSER_OPERATION_PENDING'),{requestId:value.requestId,deviceId:deviceId??value.deviceId,effectOutcome:'unknown'});return value;};
export function createBrowserService(store,{ownerToken,cloudDeviceId=process.env.PC_BROWSER_CLOUD_DEVICE_ID,relayUrl=process.env.PC_BROWSER_RELAY_URL,relaySecret=process.env.PC_BROWSER_RELAY_SECRET,allowLoopback=false}={}){
 const principal=createHash('sha256').update(ownerToken).digest('hex');
 const required=['browser.executors','browser.session.open','browser.session.status','browser.session.observe','browser.session.act'];
 const mediaReady=async d=>{if(!relayUrl||d.status!=='online'||!d.capabilities.includes('browser.viewer.connect'))return false;try{const value=unwrap(await store.call({deviceId:d.id,tool:'browser.executors',args:{},principal}));return value.executors?.some(e=>e.available===true&&e.viewerRelayConfigured===true&&e.mediaProfile==='viewport-jpeg-wss-v1')===true;}catch{return false;}};
 const executors=async()=>{const rows=(await store.list()).filter(d=>d.status!=='revoked'&&required.every(n=>d.capabilities?.includes(n))).slice(0,16),result=[];for(let i=0;i<rows.length;i+=4)result.push(...await Promise.all(rows.slice(i,i+4).map(async d=>({execution:d.id===cloudDeviceId?'cloud':'local',deviceId:d.id,label:d.label,platform:d.platform,status:d.status,mediaAvailable:await mediaReady(d),automaticFailover:false}))));return {executors:result,cloudConfigured:!!cloudDeviceId,profileMigration:false};};
 const resolve=async a=>{
  if(!['local','cloud'].includes(a.execution))throw fail('BROWSER_EXECUTOR_REQUIRED');
  const deviceId=a.execution==='cloud'?cloudDeviceId:a.deviceId;
  if(!id.test(deviceId??'')||a.execution==='cloud'&&a.deviceId!==undefined&&a.deviceId!==deviceId)throw fail('BROWSER_EXECUTOR_REQUIRED');
  const device=(await store.list()).find(d=>d.id===deviceId&&d.status!=='revoked');
  if(!device||!required.every(n=>device.capabilities?.includes(n)))throw fail('BROWSER_EXECUTOR_UNAVAILABLE');
  if(device.status!=='online')throw fail('DEVICE_OFFLINE');
  if(a.execution==='local'&&deviceId===cloudDeviceId)throw fail('BROWSER_EXECUTOR_MISMATCH');
  return device;
 };
 const call=async(tool,args)=>{
  const device=await resolve(args);const {deviceId,execution,requestId,...native}=args;
  if(tool==='browser.session.open')native.execution='local';
  const result=unwrap(await store.call({deviceId:device.id,tool,args:native,principal,...(requestId?{requestId}:{})}),device.id);
  return {...result,execution,deviceId:device.id};
 };
 const viewer=async a=>{
  const device=await resolve(a);if(!device.capabilities?.includes('browser.viewer.connect'))throw fail('BROWSER_VIEWER_UPDATE_REQUIRED');
  let endpoint;try{endpoint=new URL(relayUrl);}catch{throw fail('BROWSER_RELAY_NOT_CONFIGURED');}
  if(!relaySecret||relaySecret.length<32||endpoint.pathname!=='/browser/v1/media'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.protocol!=='wss:'&&!(allowLoopback&&endpoint.protocol==='ws:'&&endpoint.hostname==='127.0.0.1'))throw fail('BROWSER_RELAY_NOT_CONFIGURED');
  const state=await call('browser.session.status',a);if(state.state==='closed')throw fail('BROWSER_SESSION_CLOSED');if(state.state!=='ready')throw fail('BROWSER_SESSION_NOT_READY');
  const claims={v:1,channelId:randomUUID(),deviceId:device.id,sessionId:a.sessionId,principal,expiresAt:Date.now()+600000};
  const agentToken=signRelayTicket(relaySecret,{...claims,role:'agent'}),viewerToken=signRelayTicket(relaySecret,{...claims,role:'viewer'});
  const attached=unwrap(await store.call({deviceId:device.id,tool:'browser.viewer.connect',args:{sessionId:a.sessionId,agentToken},principal}),device.id);
  if(attached.connected!==true||attached.channelId!==claims.channelId)throw fail('BROWSER_RELAY_UNAVAILABLE');
  const client={clientConnection:'not_observed',clientRendering:'not_observed'};
  return {content:[{type:'text',text:JSON.stringify({sessionId:a.sessionId,deviceId:device.id,execution:a.execution,state:'viewer_ready',...client,media:'viewport-jpeg-wss-v1',expiresAt:claims.expiresAt})}],structuredContent:{...state,...client,media:'viewport-jpeg-wss-v1'},_meta:{'pc/browser':{url:endpoint.href,viewerToken,channelId:claims.channelId,expiresAt:claims.expiresAt,execution:a.execution,deviceId:device.id,sessionId:a.sessionId}}};
 };
 const workspace=async a=>{
  const {sessionId,...open}=a;
  const device=await resolve(a);if(!await mediaReady(device))throw fail('BROWSER_VIEWER_NOT_READY');
  let session=sessionId?{sessionId}:null,reattachedExisting=false;
  if(!session)try{session=await call('browser.session.open',open);}catch(error){
   // A definite busy response has no new opening effect. Only this same
   // authenticated owner's exact, ready profile on this executor may attach.
   // Pending/unknown openings and recovery remain explicit separate paths.
   if(error.code!=='BROWSER_PROFILE_BUSY'||!device.capabilities.includes('browser.profiles'))throw error;
   const listed=await call('browser.profiles',{execution:a.execution,deviceId:device.id});
   const matches=Array.isArray(listed.profiles)?listed.profiles.filter(p=>p.profileId===a.profileId):[];
   if(matches.length!==1||matches[0].state!=='ready'||!id.test(matches[0].sessionId??''))throw error;
   session=matches[0];reattachedExisting=true;
  }
  if(!id.test(session.sessionId??''))throw fail('BROWSER_SESSION_NOT_READY');
  const result=await viewer({execution:a.execution,...(a.deviceId?{deviceId:a.deviceId}:{}),sessionId:session.sessionId});
  if(reattachedExisting)result.structuredContent={...result.structuredContent,reattachedExisting:true};
  return result;
 };
 const recover=async a=>{const recovered=await call('browser.session.recover',a),result=await viewer({execution:a.execution,...(a.deviceId?{deviceId:a.deviceId}:{}),sessionId:a.sessionId});result.structuredContent={...result.structuredContent,recovery:{needsNavigation:recovered.recovery?.needsNavigation===true,previousEffectsReplayed:false,sameDevice:true}};return result;};
 const profiles=async a=>{const device=await resolve(a);if(!device.capabilities.includes('browser.profiles'))throw fail('BROWSER_PROFILE_LIST_UNAVAILABLE');const value=await call('browser.profiles',a);return {execution:a.execution,deviceId:device.id,profiles:(Array.isArray(value.profiles)?value.profiles:[]).filter(p=>id.test(p.sessionId??'')&&/^[a-zA-Z0-9][\w-]{0,79}$/.test(p.profileId??'')&&['ready','disconnected','recovery_required','opening','recovering'].includes(p.state)).slice(0,64).map(({sessionId,profileId,state})=>({sessionId,profileId,state}))};};
 return {executors,profiles,call,viewer,workspace,recover};
}
