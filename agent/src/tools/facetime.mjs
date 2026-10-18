import {createMacTools} from './mac.mjs';
import {nativeUI} from '../native-ui.mjs';
import {AgentError,PolicyError} from '../errors.mjs';
export function normalizeTarget(raw) {
 const target=String(raw??'').trim();
 if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target))return target.toLowerCase();
 if(/^[+\d ()-]+$/.test(target)) { const digits=target.replace(/\D/g,'');if(digits.length>=7&&digits.length<=15)return digits; }
 throw new AgentError('Target must be a complete phone number or email address.','FACETIME_TARGET_INVALID');
}
export function recipientMatches(snapshot,target) {
 const recipients=snapshot.elements.filter(e=>e.role==='AXPopUpButton'&&(e.description||e.name)!=='call-options-dropdown').map(e=>e.description||e.name).filter(Boolean);
 if(recipients.length!==1)return false;
 try{const parts=recipients[0].replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/, Not registered$/,'').split(',').map(s=>s.trim());return parts.length>0&&parts.every(part=>normalizeTarget(part)===normalizeTarget(target));}catch{return false;}
}
export function createFaceTimeTools(config, injected={}) {
 const mac=createMacTools(config);
 const adapter=injected.adapter??{
  inspect:()=>nativeUI({action:'inspect',app:'FaceTime',includeValues:true,maxElements:500}),
  focus:()=>mac.focusApp({app:'FaceTime'}),
  press:(name,visibleTarget)=>nativeUI({action:'press',app:'FaceTime',name,role:'AXButton',visibleTarget,killSwitchFile:config.killSwitchFile}),
  set:(text)=>nativeUI({action:'set_text',app:'FaceTime',name:'',role:'AXTextField',text,killSwitchFile:config.killSwitchFile}),
  commit:()=>mac.key({expectedApp:'FaceTime',key:'return'})
 };
 let pending=null;
 async function inspect(){return adapter.inspect();}
 async function settle(check){
  for(let i=0;i<30;i++){
   try{
    const state=await inspect();
    if(check(state))return state;
   }catch(error){
    // Missing AX window immediately after launch is a transient readiness
    // state, not a reason to abort a prepared (not yet placed) call.
    if(!['WINDOW_MISSING','APP_NOT_RUNNING'].includes(error?.code))throw error;
   }
   await new Promise(r=>setTimeout(r,100));
  }
  throw new AgentError('FaceTime did not expose the expected compose state.','CONTROL_MISSING');
 }
 async function status(){
  try{
   const state=await inspect();
   const verifiedPrepared=Boolean(pending&&Date.now()-pending.at<120000&&recipientMatches(state,pending.target));
   // A person can press Cancel in the native UI outside this tool. That
   // invalidates the pending call; do not claim it is still prepared.
   if(!verifiedPrepared)pending=null;
   return {available:true,window:state.window,
    controls:state.elements.filter(e=>e.role==='AXButton'&&['New','FaceTime','Accept','Answer','Decline','End','End Call','Leave','Cancel'].includes(e.name||e.description)).map(e=>({name:e.name||e.description,enabled:e.enabled})),
    prepared:verifiedPrepared};
  }catch(error){
   if(['APP_NOT_RUNNING','WINDOW_MISSING'].includes(error?.code)){
    pending=null;
    return {available:false,reason:error.code,prepared:false};
   }
   throw error;
  }
 }
 async function prepareCall({target}) {
  const normalized=normalizeTarget(target);pending=null;
  await adapter.focus();let s=await settle(s=>s.elements.some(e=>e.role==='AXTextField'||e.role==='AXPopUpButton'||(e.role==='AXButton'&&(e.name||e.description)==='New')));
  if(s.elements.some(e=>e.role==='AXPopUpButton'&&(e.description||e.name)!=='call-options-dropdown'))throw new PolicyError('Existing recipient must be cleared manually before preparing another call.','FACETIME_STALE_UI');
  if(!s.elements.some(e=>e.role==='AXTextField')) {await adapter.press('New');s=await settle(s=>s.elements.filter(e=>e.role==='AXTextField').length===1);}
  if(s.elements.filter(e=>e.role==='AXTextField').length!==1)throw new AgentError('A unique FaceTime recipient field was not found.','CONTROL_AMBIGUOUS');
  await adapter.set(String(target).trim());await adapter.commit();s=await settle(s=>recipientMatches(s,normalized));
  if(!recipientMatches(s,normalized))throw new PolicyError('FaceTime did not expose exactly the requested recipient.','FACETIME_TARGET_MISMATCH');
  pending={target:normalized,at:Date.now()};return{prepared:true,targetVerified:true,requiresConfirmation:true};
 }
 async function confirmCall({target}) {
  const normalized=normalizeTarget(target);
  if(!pending||pending.target!==normalized||Date.now()-pending.at>120000)throw new PolicyError('No current preparation for this exact target.','FACETIME_NOT_PREPARED');
  pending=null; // Consume before asynchronous inspection; concurrent confirm must not dial twice.
  const s=await inspect();
  if(!recipientMatches(s,normalized))throw new PolicyError('FaceTime recipient changed.','FACETIME_TARGET_MISMATCH');
  const call=s.elements.filter(e=>e.role==='AXButton'&&(e.name==='FaceTime'||e.description==='FaceTime')&&e.enabled!==false);
  if(call.length!==1)throw new AgentError('Unique enabled FaceTime call control is missing.','CONTROL_MISSING');
  pending=null;await adapter.press('FaceTime',String(target).trim());return{callRequested:true,targetVerified:true};
 }
 async function control(labels){pending=null;const s=await inspect();const matches=s.elements.filter(e=>e.role==='AXButton'&&labels.includes(e.name||e.description)&&e.enabled!==false);if(matches.length!==1)throw new AgentError('Unique live call control is missing; no action taken.','CONTROL_MISSING');await adapter.press(matches[0].name||matches[0].description);return{requested:true};}
 return {status,prepareCall,confirmCall,answer:()=>control(['Accept','Answer']),decline:()=>control(['Decline']),end:()=>control(['End','End Call','Leave'])};
}
