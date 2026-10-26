import {createHash} from 'node:crypto';
import * as z from 'zod/v4';

const fail=code=>{throw Object.assign(Error(code),{code});};
const uuid=z.string().uuid();
const inputTools=new Set(['ui.click_element','ui.focus_element','ui.set_text','ui.type','ui.key','ui.click_coordinates','ui.menu_click','ui.scroll']);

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
  if(value?.pending)return {...value,deviceId,effectOutcome:'unknown',reconciliation:{tool:'devices.receipt',arguments:{deviceId,requestId:value.requestId??requestId}}};
  return value;
 };
 const observe=async({deviceId,path,expectedApp,expectedWindow,requestId})=>{
  await resolve(deviceId,['ui.snapshot','screen.capture']);
  const snapshot=await invoke(deviceId,'ui.snapshot',{...(expectedApp?{expectedApp}:{}),...(expectedWindow?{expectedWindow}:{}),includeValues:false,maxElements:300});
  if(snapshot?.error||snapshot?.pending)return {deviceId,phase:'snapshot',...snapshot};
  const capture=await invoke(deviceId,'screen.capture',{path,returnBase64:true},requestId);
  if(capture?.error||capture?.pending)return {deviceId,phase:'capture',snapshot,...capture};
  return {...capture,deviceId,snapshot,observationScope:'SEQUENTIAL_NATIVE_UI_SNAPSHOT_AND_ORIGINAL_SCREEN_CAPTURE',outcomeVerified:'CAPTURE_ONLY',imageDelivered:typeof capture.data==='string'&&capture.data.length>0,imageDelivery:typeof capture.data==='string'&&capture.data.length>0?'INLINE_IMAGE':'DIGEST_BOUND_FILE_CONTINUATION',targetState:'FRESH_NATIVE_POLICY_CHECKS',offlineFallback:false};
 };
 const act=async({deviceId,tool,args,requestId})=>{
  if(!inputTools.has(tool))fail('REMOTE_DESKTOP_INPUT_TOOL_INVALID');
  const device=await resolve(deviceId,[tool]);
  if(!args||typeof args!=='object'||Array.isArray(args)||typeof args.expectedApp!=='string'||!args.expectedApp.trim())fail('REMOTE_DESKTOP_TARGET_REQUIRED');
  if(device.platform==='win32'&&(!Number.isSafeInteger(args.expectedPid)||args.expectedPid<1||!Number.isSafeInteger(args.expectedWindowNumber)||args.expectedWindowNumber<1))fail('REMOTE_DESKTOP_TARGET_REQUIRED');
  if(args.operationId!==undefined&&args.operationId!==requestId)fail('REMOTE_DESKTOP_OPERATION_ID_CONFLICT');
  const result=await invoke(deviceId,tool,{...args,operationId:requestId},requestId);
  return {...result,deviceId,tool,verificationScope:result?.pending?'RECONCILE_RECEIPT':result?.error?'NATIVE_ERROR_OUTCOME_UNVERIFIED':'NATIVE_TOOL_RESULT_ONLY',instruction:'Inspect the actual target after input. An input acknowledgement does not prove the requested application outcome.'};
 };
 return {observe,act};
}

export function registerRemoteDesktopTools(server,store,{ownerToken,wrap}){
 const service=createRemoteDesktopService(store,{ownerToken});
 server.registerTool('remote.desktop.observe',{description:'Observe the selected ONLINE Personal Commands computer through its installed agent. Returns an original screen image and the current accessibility snapshot. Requires a capture path within that computer\'s permitted filesystem roots. Local Stop, Private, Full Control, screen and UI policies remain in force. The snapshot and image are sequential, not an atomic frame. Offline independent remote-control enrollment is not implied.',inputSchema:z.strictObject({deviceId:uuid,path:z.string().min(1).max(4096),expectedApp:z.string().min(1).max(256).optional(),expectedWindow:z.string().min(1).max(512).optional(),requestId:uuid.optional()}),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},wrap(service.observe,'remote.desktop.observe'));
 server.registerTool('remote.desktop.act',{description:'Send one UI action to the exact ONLINE Personal Commands computer through its installed agent. Requires expectedApp; Windows additionally requires expectedPid and expectedWindowNumber from a fresh ui.snapshot. Native target and owner-control checks remain in force. Preserve requestId for receipt reconciliation. This is not a shell or elevated command. Input delivery alone does not prove the target outcome; reobserve afterward. No offline MeshCentral fallback.',inputSchema:z.strictObject({deviceId:uuid,tool:z.enum([...inputTools]),args:z.record(z.string(),z.unknown()),requestId:uuid}),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}},wrap(service.act,'remote.desktop.act'));
}
