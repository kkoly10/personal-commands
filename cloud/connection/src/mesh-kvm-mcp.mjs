import {createHash,randomUUID} from 'node:crypto';
import * as z from 'zod/v4';
import {sidecarCapturePath} from './mesh-recovery-rpc.mjs';

const uuid=z.string().uuid();
const inputTools=Object.freeze([
 'ui.focus_app','ui.click_element','ui.focus_element','ui.set_text',
 'ui.type','ui.key','ui.click_coordinates','ui.scroll'
]);
const inputs=new Set(inputTools);
const signals={
 'ui.click_element':['acted','invoked','selected','toggled','expanded'],
 'ui.focus_element':['acted','focused'],
 'ui.set_text':['written'],
 'ui.type':['acted','typed'],
 'ui.key':['acted','sent'],
 'ui.click_coordinates':['clicked','dragged'],
 'ui.scroll':['scrolled']
};
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const safeErrorCode=value=>typeof value==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(value)?value:undefined;
const sameApp=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.replace(/\.exe$/i,'').toLowerCase()===b.replace(/\.exe$/i,'').toLowerCase();
const fail=code=>{throw Object.assign(Error(code),{code});};
const completed=(value,deviceId,requestId,tool)=>record(value)&&value.deviceId===deviceId&&value.requestId===requestId&&value.tool===tool&&
 value.effectOutcome==='completed'&&value.targetReplyVerified===true&&record(value.result);

function snapshotVerified(value,deviceId,requestId,{expectedApp,expectedWindow}){
 if(!completed(value,deviceId,requestId,'ui.snapshot'))return false;
 const result=value.result;
 return typeof result.app==='string'&&result.app.length>0&&positive(result.pid)&&
  typeof result.window==='string'&&positive(result.windowNumber)&&Array.isArray(result.elements)&&
  result.elements.every(row=>record(row)&&typeof row.role==='string'&&row.role.length>0)&&
  (!expectedApp||sameApp(result.app,expectedApp))&&(!expectedWindow||result.window.includes(expectedWindow));
}
function nativeSnapshotTimeout(value,deviceId,requestId,{expectedApp,expectedWindow}){
 // UIA can stall while the independent screen provider remains available.
 // Only this authenticated read-only native timeout permits partial observation;
 // selectors, owner/policy denials, malformed replies and transport uncertainty
 // must not silently become a whole-desktop capture.
 const receiptFields=new Set(['deviceId','requestId','tool','error','effectOutcome','retrySafe','targetReplyVerified','reconciliation']);
 return expectedApp===undefined&&expectedWindow===undefined&&record(value)&&
  Object.keys(value).every(key=>receiptFields.has(key))&&value.deviceId===deviceId&&value.requestId===requestId&&
  value.tool==='ui.snapshot'&&value.targetReplyVerified===true&&value.effectOutcome==='not_started'&&value.retrySafe===false&&
  record(value.error)&&Object.keys(value.error).length===1&&value.error.code==='WINDOWS_ACTION_OUTCOME_UNCERTAIN';
}
function imageVerified(value,deviceId,requestId){
 if(!completed(value,deviceId,requestId,'screen.capture'))return false;
 const result=value.result;
 if(result.mimeType!=='image/png'||result.visualObservationVerified!==true||result.imageDelivered!==true||
  !positive(result.bytes)||!/^[a-f0-9]{64}$/.test(result.sha256??'')||
  typeof result.data!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(result.data))return false;
 const bytes=Buffer.from(result.data,'base64');
 return bytes.length===result.bytes&&bytes.toString('base64')===result.data&&
  bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&
  createHash('sha256').update(bytes).digest('hex')===result.sha256;
}
function actionVerified(value,deviceId,requestId,tool,args){
 if(!completed(value,deviceId,requestId,tool))return false;
 const result=value.result;
 if(tool==='ui.focus_app')return sameApp(result.app,args.app)&&result.pid===args.expectedPid&&result.windowNumber===args.expectedWindowNumber;
 if(!signals[tool]?.some(field=>result[field]===true))return false;
 if(result.app!==undefined&&!sameApp(result.app,args.expectedApp))return false;
 if(result.target!==undefined&&(!record(result.target)||!sameApp(result.target.app,args.expectedApp)||
  result.target.pid!==args.expectedPid||result.target.windowNumber!==args.expectedWindowNumber))return false;
 return true;
}

// This route is an explicit, independently enrolled Mesh KVM product surface.
// It does not touch the normal device dispatch or infer authorization from a
// cloud presence record. The target rechecks Full, Stop, Private, Disconnect,
// credential state and its own UI policy on every native invocation.
export function createMeshKvmService(meshRecovery,{ownerToken}){
 const principal=createHash('sha256').update(ownerToken).digest('hex');
 const invoke=(deviceId,requestId,tool,args)=>{
  if(!meshRecovery?.kvmCall)fail('MESH_KVM_NOT_CONFIGURED');
  return meshRecovery.kvmCall({deviceId,requestId,principal,tool,args});
 };
 const observe=async({deviceId,requestId,expectedApp,expectedWindow})=>{
  const snapshotId=randomUUID();
  const snapshot=await invoke(deviceId,snapshotId,'ui.snapshot',{
   ...(expectedApp?{expectedApp}:{}),...(expectedWindow?{expectedWindow}:{}),
   includeValues:false,maxElements:300
  });
  const screenOnly=nativeSnapshotTimeout(snapshot,deviceId,snapshotId,{expectedApp,expectedWindow});
  if(snapshot?.error&&!screenOnly)return {deviceId,requestId,tool:'mesh.kvm.observe',phase:'snapshot',
   error:snapshot.error,effectOutcome:snapshot.effectOutcome??'unknown',retrySafe:false,observationVerified:false};
  if(!screenOnly&&!snapshotVerified(snapshot,deviceId,snapshotId,{expectedApp,expectedWindow}))
   return {deviceId,requestId,tool:'mesh.kvm.observe',phase:'snapshot',error:{code:'MESH_KVM_SNAPSHOT_UNVERIFIED'},
    effectOutcome:'completed_result_unavailable',retrySafe:false,observationVerified:false};
  const capture=await invoke(deviceId,requestId,'screen.capture',{returnBase64:true});
  if(capture?.error)return {deviceId,requestId,tool:'mesh.kvm.observe',phase:'capture',error:capture.error,
   ...(capture.error.code==='MESH_IMAGE_READBACK_UNAVAILABLE'&&safeErrorCode(capture.readbackReasonCode)?
    {readbackReasonCode:capture.readbackReasonCode}:{}),
   effectOutcome:capture.effectOutcome??'unknown',retrySafe:false,observationVerified:false};
  if(!imageVerified(capture,deviceId,requestId)){
   const c=capture?.result;
   const continuation=capture?.effectOutcome==='completed'&&c?.imageDelivery==='DIGEST_BOUND_CONTINUATION'&&
    c?.imageDelivered===false&&c?.visualObservationVerified===false&&sidecarCapturePath(c.path)&&
    positive(c.bytes)&&/^[a-f0-9]{64}$/.test(c.sha256??'')?
    {path:c.path,bytes:c.bytes,sha256:c.sha256,tool:'mesh.kvm.read_capture',arguments:{deviceId,path:c.path,sha256:c.sha256,byteOffset:0,byteLength:65536}}:undefined;
   return {deviceId,requestId,tool:'mesh.kvm.observe',phase:'capture',
    ...(continuation?{continuation}:{}),error:{code:'MESH_KVM_IMAGE_UNAVAILABLE'},
    effectOutcome:capture?.effectOutcome??'unknown',retrySafe:false,observationVerified:false,
    instruction:continuation?'Read the existing capture through mesh.kvm.read_capture and verify the whole PNG digest after assembling its pages. Do not recapture to recover this image.':'The original capture was not delivered as an image. Inspect the target before retrying; do not recapture an uncertain effect.'};
  }
  return {...capture,...(screenOnly?{snapshotAvailable:false,snapshotError:{code:snapshot.error.code},
   observationScope:'MESH_NATIVE_SCREEN_CAPTURE_ONLY'}:
   {snapshot:snapshot.result,observationScope:'SEQUENTIAL_MESH_NATIVE_UI_SNAPSHOT_AND_SCREEN_CAPTURE'}),
   observationVerified:true,outcomeVerified:'CAPTURE_ONLY',targetState:'FRESH_NATIVE_OWNER_CONTROLS',
   instruction:screenOnly?'Accessibility is unavailable. This image supplies no app, PID or window identity; obtain a fresh native target before input and observe again afterward.':
    'Observe again after input; an input acknowledgement does not prove the application outcome.'};
 };
 const act=async({deviceId,requestId,tool,args})=>{
  if(!inputs.has(tool))fail('MESH_KVM_INPUT_TOOL_INVALID');
  if(!record(args)||typeof args.expectedApp!=='string'||!args.expectedApp.trim()||
   !positive(args.expectedPid)||!positive(args.expectedWindowNumber))fail('MESH_KVM_EXACT_TARGET_REQUIRED');
  if(tool==='ui.focus_app'&&!sameApp(args.app,args.expectedApp))fail('MESH_KVM_EXACT_TARGET_REQUIRED');
  if(args.operationId!==undefined&&args.operationId!==requestId)fail('MESH_KVM_OPERATION_ID_CONFLICT');
  const result=await invoke(deviceId,requestId,tool,args);
  if(result?.error)return {...result,verificationScope:'TARGET_ERROR_OUTCOME_UNVERIFIED'};
  if(!actionVerified(result,deviceId,requestId,tool,args))return {deviceId,requestId,tool,
   error:{code:'MESH_KVM_ACTION_UNVERIFIED'},effectOutcome:result?.effectOutcome==='completed'?'completed_result_unavailable':'unknown',
   retrySafe:false,verificationScope:'NATIVE_RESULT_UNVERIFIED',
   instruction:'Inspect the target and the existing request outcome before any further input; do not blindly retry.'};
  return {...result,verificationScope:'NATIVE_TOOL_RESULT_ONLY',
   instruction:'Inspect the actual target after input. An input acknowledgement does not prove the requested application outcome.'};
 };
 const readCapture=async({deviceId,requestId,path,sha256,byteOffset,byteLength})=>{
  if(!sidecarCapturePath(path)||!/^[a-f0-9]{64}$/.test(sha256??'')||
   !Number.isSafeInteger(byteOffset)||byteOffset<0||!Number.isSafeInteger(byteLength)||byteLength<1||byteLength>65536)
   fail('MESH_KVM_CAPTURE_PAGE_INVALID');
  const receipt=await invoke(deviceId,requestId,'filesystem.read',{
   path,encoding:'base64',byteOffset,byteLength,expectedSha256:sha256
  });
  if(receipt?.error)return {deviceId,requestId,tool:'mesh.kvm.read_capture',error:receipt.error,
   effectOutcome:receipt.effectOutcome??'unknown',retrySafe:false};
  const page=receipt?.result,bytes=typeof page?.data==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(page.data)?Buffer.from(page.data,'base64'):null;
  if(!completed(receipt,deviceId,requestId,'filesystem.read')||!bytes||!bytes.length||bytes.toString('base64')!==page.data||
   page.path!==path||page.encoding!=='base64'||page.sourceSha256!==sha256||page.byteOffset!==byteOffset||
   page.bytesReturned!==bytes.length||bytes.length>byteLength||!positive(page.size)||byteOffset+bytes.length>page.size||
   page.nextByteOffset!==(byteOffset+bytes.length<page.size?byteOffset+bytes.length:null)||
   page.truncated!==(byteOffset+bytes.length<page.size))
   return {deviceId,requestId,tool:'mesh.kvm.read_capture',error:{code:'MESH_KVM_CAPTURE_PAGE_UNVERIFIED'},
    effectOutcome:'completed_result_unavailable',retrySafe:false};
  return {deviceId,requestId,tool:'mesh.kvm.read_capture',result:page,effectOutcome:'completed',
   targetReplyVerified:true,capturePageVerified:true,wholeImageVerified:false,
   instruction:'Continue at nextByteOffset on this same capture. After all pages, verify total size, PNG signature and SHA-256 before treating the assembled image as visually verified.'};
 };
 return {observe,act,readCapture};
}

export function registerMeshKvmTools(server,meshRecovery,{ownerToken,wrap}){
 const service=createMeshKvmService(meshRecovery,{ownerToken});
 server.registerTool('mesh.kvm.observe',{description:'Observe one exact Windows computer through the independently enrolled Mesh KVM listener. Returns a fresh native accessibility snapshot followed by a digest-verified original PNG screen image; they are sequential, not one atomic frame. With no app/window selector, an authenticated native UIA timeout can return a verified screen-only observation without accessibility targets. Owner/policy denials and transport uncertainty never permit that continuation. Requires the target\'s Full Control and current Stop, Private, Disconnect and UI policy checks. The target generates the capture path. A missing or uncertain image is not visual proof. This is a dedicated Mesh tool, not a fallback after a host safety rejection.',
  inputSchema:z.strictObject({deviceId:uuid,requestId:uuid,expectedApp:z.string().min(1).max(256).optional(),expectedWindow:z.string().min(1).max(512).optional()}),
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},wrap(service.observe,'mesh.kvm.observe'));
 server.registerTool('mesh.kvm.act',{description:'Send one allowlisted native UI input to an exact Windows app, PID and window. Use a recent mesh.kvm.observe snapshot to select the target; this tool enforces the supplied identity at the native target but does not cryptographically bind a prior snapshot receipt. Requires a stable requestId and preserves the target\'s Full Control, Stop, Private, Disconnect and UI policy checks. It does not expose a shell, general filesystem or administrator API. Native input delivery alone does not prove the app outcome; observe again. Never use this as a workaround for a host safety rejection.',
  inputSchema:z.strictObject({deviceId:uuid,requestId:uuid,tool:z.enum(inputTools),args:z.record(z.string(),z.unknown())}),
  annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}},wrap(service.act,'mesh.kvm.act'));
 server.registerTool('mesh.kvm.read_capture',{description:'Read one page of an existing Mesh KVM screenshot generated by the sidecar. Requires the exact device, returned generated path and SHA-256. The target permits only its live capture records and rechecks Full, Stop, Private, Disconnect and credential state. This does not create another capture or expose general filesystem access. A page is not a verified complete image; assemble all pages and check the full digest.',
  inputSchema:z.strictObject({deviceId:uuid,requestId:uuid,path:z.string().min(1).max(1024),sha256:z.string().regex(/^[a-f0-9]{64}$/),byteOffset:z.number().int().min(0),byteLength:z.number().int().min(1).max(65536)}),
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},wrap(service.readCapture,'mesh.kvm.read_capture'));
}
