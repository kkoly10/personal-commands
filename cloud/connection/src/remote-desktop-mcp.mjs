import {createHash} from 'node:crypto';
import * as z from 'zod/v4';

const fail=code=>{throw Object.assign(Error(code),{code});};
const uuid=z.string().uuid();
const inputTools=new Set(['ui.click_element','ui.focus_element','ui.set_text','ui.type','ui.key','ui.click_coordinates','ui.menu_click','ui.scroll']);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const completed=(value,requestId)=>record(value)&&value.requestState==='completed'&&
 uuid.safeParse(value.requestId).success&&(!requestId||value.requestId===requestId);
const sameApp=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.replace(/\.exe$/i,'').toLowerCase()===b.replace(/\.exe$/i,'').toLowerCase();
const actionSignals={
 'ui.click_element':['acted','invoked','selected','toggled','expanded'],
 'ui.focus_element':['acted','focused'],
 'ui.set_text':['valueVerified','written'],
 'ui.type':['acted','typed'],
 'ui.key':['acted','sent'],
 'ui.click_coordinates':['clicked','dragged'],
 'ui.menu_click':['clicked','invoked'],
 'ui.scroll':['scrolled']
};
function snapshotVerified(value,device,{expectedApp,expectedWindow}){
 return completed(value)&&typeof value.app==='string'&&value.app.length>0&&positive(value.pid)&&
  typeof value.window==='string'&&Array.isArray(value.elements)&&
  value.elements.every(row=>record(row)&&typeof row.role==='string'&&row.role.length>0)&&
  (value.count===undefined||value.count===value.elements.length)&&
  (device.platform!=='win32'||positive(value.windowNumber))&&
  (!expectedApp||sameApp(value.app,expectedApp))&&
  (!expectedWindow||value.window.includes(expectedWindow));
}
function captureVerified(value,path,platform,requestId){
 if(!completed(value,requestId)||value.path!==path||!positive(value.bytes))return false;
 if(platform==='darwin'){
  if(typeof value.data!=='string'||!value.data||!/^[-A-Za-z0-9+/]*={0,2}$/.test(value.data)||
     typeof value.preview!=='boolean'||!positive(value.imageBytes)||value.captureMimeType!=='image/png')return false;
  const bytes=Buffer.from(value.data,'base64');
  return bytes.length===value.imageBytes&&bytes.toString('base64')===value.data&&
   (value.preview?value.mimeType==='image/jpeg'&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff:
    value.mimeType==='image/png'&&value.imageBytes===value.bytes&&bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')));
 }
 if(value.mimeType!=='image/png'||
    !/^[a-f0-9]{64}$/.test(value.sha256??'')||!positive(value.bytes)||
    !positive(value.width)||!positive(value.height)||typeof value.inlineAvailable!=='boolean')return false;
 if(value.inlineAvailable){
  if(typeof value.data!=='string'||!value.data||!/^[-A-Za-z0-9+/]*={0,2}$/.test(value.data))return false;
  const bytes=Buffer.from(value.data,'base64');
  return value.continuation===undefined&&bytes.length===value.bytes&&bytes.toString('base64')===value.data&&
   bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&
   createHash('sha256').update(bytes).digest('hex')===value.sha256;
 }
 const c=value.continuation;
 return value.data===undefined&&record(c)&&c.tool==='filesystem.read'&&record(c.args)&&
  c.args.path===path&&c.args.expectedSha256===value.sha256&&c.args.encoding==='base64'&&
  c.args.byteOffset===0&&positive(c.args.byteLength)&&c.args.byteLength<=value.bytes;
}
function actionVerified(value,tool,args,requestId){
 if(!completed(value,requestId)||!actionSignals[tool]?.some(field=>value[field]===true))return false;
 if(value.app!==undefined&&!sameApp(value.app,args.expectedApp))return false;
 if(!record(value.target)&&value.target!==undefined)return false;
 if(record(value.target)&&(!sameApp(value.target.app,args.expectedApp)||
  args.expectedPid!==undefined&&value.target.pid!==args.expectedPid||
  args.expectedWindowNumber!==undefined&&value.target.windowNumber!==args.expectedWindowNumber))return false;
 return true;
}
function uncertain(deviceId,requestId,code,tool){
 return {error:{code},deviceId,tool,effectOutcome:'unknown',
  ...(uuid.safeParse(requestId).success?{requestId,reconciliation:{tool:'devices.receipt',arguments:{deviceId,requestId}}}:{}),
  instruction:'The native result did not prove the operation outcome. Reconcile the existing receipt and inspect the target before deciding on another action; do not retry blindly.'};
}

// This route uses the selected PC's installed runtime. It deliberately has no
// independent MeshCentral/provider input path: an offline hub presence record
// cannot attest that the human Stop or Private state is still inactive.
export function createRemoteDesktopService(store,{ownerToken}){
 const principal=createHash('sha256').update(ownerToken).digest('hex');
 const resolve=async(deviceId,required)=>{
  const device=(await store.list()).find(d=>d.id===deviceId&&d.status!=='revoked');
  if(!device)fail('DEVICE_UNKNOWN');
  if(device.status!=='online')fail('DEVICE_OFFLINE');
  if(!required.every(tool=>device.capabilities?.includes(tool)))fail('REMOTE_DESKTOP_TOOLS_UNAVAILABLE');
  return device;
 };
 const invoke=async(deviceId,tool,args,requestId)=>{
  const value=await store.call({deviceId,tool,args,principal,...(requestId?{requestId}:{})});
  if(value?.error)return value;
  if(value?.pending){
   const receiptId=requestId??value.requestId;
   if(!uuid.safeParse(receiptId).success||value.requestId&&value.requestId!==receiptId)return uncertain(deviceId,requestId,'REMOTE_DESKTOP_RECEIPT_UNVERIFIED',tool);
   return {...value,deviceId,effectOutcome:'unknown',reconciliation:{tool:'devices.receipt',arguments:{deviceId,requestId:receiptId}}};
  }
  return value;
 };
 const observe=async({deviceId,path,expectedApp,expectedWindow,requestId})=>{
  const device=await resolve(deviceId,['ui.snapshot','screen.capture']);
  const snapshot=await invoke(deviceId,'ui.snapshot',{...(expectedApp?{expectedApp}:{}),...(expectedWindow?{expectedWindow}:{}),includeValues:false,maxElements:300});
  if(snapshot?.error||snapshot?.pending)return {deviceId,phase:'snapshot',...snapshot};
  if(!snapshotVerified(snapshot,device,{expectedApp,expectedWindow}))fail('REMOTE_DESKTOP_SNAPSHOT_UNVERIFIED');
  const capture=await invoke(deviceId,'screen.capture',{path,returnBase64:true},requestId);
  if(capture?.error||capture?.pending)return {deviceId,phase:'capture',snapshot,...capture};
  if(!captureVerified(capture,path,device.platform,requestId))return {...uncertain(deviceId,requestId??capture?.requestId,'REMOTE_DESKTOP_CAPTURE_UNVERIFIED','screen.capture'),phase:'capture',snapshot};
  const inline=device.platform==='darwin'||capture.inlineAvailable;
  return {...capture,deviceId,snapshot,observationScope:'SEQUENTIAL_NATIVE_UI_SNAPSHOT_AND_ORIGINAL_SCREEN_CAPTURE',outcomeVerified:'CAPTURE_ONLY',imageDelivered:inline,imageDelivery:device.platform==='darwin'&&capture.preview?'INLINE_PREVIEW':inline?'INLINE_IMAGE':'DIGEST_BOUND_FILE_CONTINUATION',targetState:'FRESH_NATIVE_POLICY_CHECKS',offlineFallback:false};
 };
 const act=async({deviceId,tool,args,requestId})=>{
  if(!inputTools.has(tool))fail('REMOTE_DESKTOP_INPUT_TOOL_INVALID');
  const device=await resolve(deviceId,[tool]);
  if(!args||typeof args!=='object'||Array.isArray(args)||typeof args.expectedApp!=='string'||!args.expectedApp.trim())fail('REMOTE_DESKTOP_TARGET_REQUIRED');
  if(device.platform==='win32'&&(!Number.isSafeInteger(args.expectedPid)||args.expectedPid<1||!Number.isSafeInteger(args.expectedWindowNumber)||args.expectedWindowNumber<1))fail('REMOTE_DESKTOP_TARGET_REQUIRED');
  if(args.operationId!==undefined&&args.operationId!==requestId)fail('REMOTE_DESKTOP_OPERATION_ID_CONFLICT');
  const result=await invoke(deviceId,tool,{...args,operationId:requestId},requestId);
  if(!result?.error&&!result?.pending&&!actionVerified(result,tool,args,requestId))return {...uncertain(deviceId,requestId,'REMOTE_DESKTOP_ACTION_UNVERIFIED',tool),verificationScope:'NATIVE_RESULT_UNVERIFIED'};
  return {...result,deviceId,tool,verificationScope:result?.pending?'RECONCILE_RECEIPT':result?.error?'NATIVE_ERROR_OUTCOME_UNVERIFIED':'NATIVE_TOOL_RESULT_ONLY',instruction:'Inspect the actual target after input. An input acknowledgement does not prove the requested application outcome.'};
 };
 return {observe,act};
}

export function registerRemoteDesktopTools(server,store,{ownerToken,wrap}){
 const service=createRemoteDesktopService(store,{ownerToken});
 server.registerTool('remote.desktop.observe',{description:'Observe the selected ONLINE Personal Commands computer through its installed agent. Returns the current accessibility snapshot and a screen image. Windows returns an original PNG inline or a digest-bound file continuation; macOS may return a bounded JPEG preview while saving the original PNG at the requested path. Requires a capture path within that computer\'s permitted filesystem roots. Local Stop, Private, Full Control, screen and UI policies remain in force. The snapshot and image are sequential, not an atomic frame. Offline independent remote-control enrollment is not implied.',inputSchema:z.strictObject({deviceId:uuid,path:z.string().min(1).max(4096),expectedApp:z.string().min(1).max(256).optional(),expectedWindow:z.string().min(1).max(512).optional(),requestId:uuid.optional()}),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},wrap(service.observe,'remote.desktop.observe'));
 server.registerTool('remote.desktop.act',{description:'Send one UI action to the exact ONLINE Personal Commands computer through its installed agent. Requires expectedApp; Windows additionally requires expectedPid and expectedWindowNumber from a fresh ui.snapshot. Native target and owner-control checks remain in force. Preserve requestId for receipt reconciliation. This is not a shell or elevated command. Input delivery alone does not prove the target outcome; reobserve afterward. No offline MeshCentral fallback.',inputSchema:z.strictObject({deviceId:uuid,tool:z.enum([...inputTools]),args:z.record(z.string(),z.unknown()),requestId:uuid}),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}},wrap(service.act,'remote.desktop.act'));
}
