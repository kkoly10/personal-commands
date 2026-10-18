import {AgentError} from '../errors.mjs';
import {createMacTools} from './mac.mjs';
import {nativeUI} from '../native-ui.mjs';

export function normalizeMessageRecipient(input) {
  const s=String(input??'').trim();
  if(s.length>320 || s.includes('\n') || s.includes('\r'))
    throw new AgentError('Specify one valid iMessage email or E.164 phone number.','MESSAGE_RECIPIENT_INVALID');
  if(/^[^\s@,;]+@[^\s@,;]+\.[A-Za-z]{2,}$/.test(s))return s.toLowerCase();
  const digits=s.replace(/[ ()-]/g,'');
  if(/^\+[1-9][0-9]{6,14}$/.test(digits))return digits;
  throw new AgentError('Specify one valid iMessage email or E.164 phone number.','MESSAGE_RECIPIENT_INVALID');
}
function recipientChips(snapshot){
  return (snapshot?.elements??[]).filter(e=>e.role==='AXPopUpButton'&&e.description&&
    (e.description.includes('@') || /^\+?[0-9( ]{7,}/.test(e.description)));
}
export function inspectMessageCompose(snapshot,{to=null,text=null}={}){
  const fields=(snapshot?.elements??[]).filter(e=>e.role==='AXTextField');
  const input=fields.find(e=>e.identifier==='messageBodyField');
  const recipients=recipientChips(snapshot);
  const normalized=to==null?null:normalizeMessageRecipient(to);
  const identities=recipients.map(e=>{
    try{return normalizeMessageRecipient(e.description);}catch{return null;}
  });
  const body=String(input?.value??'');
  const channel=String(input?.placeholder??'').trim();
  return {
    windowReady:Boolean(snapshot?.window),recipientCount:recipients.length,
    exactRecipient:normalized!==null&&identities.length===1&&identities[0]===normalized,
    inputReady:Boolean(input),channel,imessageVerified:channel==='iMessage',
    messageExact:text!==null&&body===text,
    focusedMessage:snapshot?.focusedDescription==='Message'&&snapshot?.focusedRole==='AXTextField',
    // This value is never returned to clients.
    hasUnsentText:body.length>0
  };
}
export function messagePostcondition(snapshot,content,{minMatchingCount=1}={}){
  const rows=snapshot?.elements??[];
  const matches=rows.filter(e=>e.role==='AXStaticText'&&
    [e.description,e.name,e.value].some(s=>typeof s==='string'&&s.includes(content)));
  const messageIndices=matches.map(e=>e.index??0);
  const status=rows.filter(e=>e.role==='AXStaticText'&&
    ['Delivered','Read','Not Delivered','Sending'].includes(String(e.description??e.name??'').trim()));
  const after=messageIndices.length?Math.max(...messageIndices):0;
  // Messages may render the Delivered label immediately BEFORE the outgoing
  // AXStaticText bubble rather than afterward. Require proximity, not order.
  const nearest=status
    .map(e=>({element:e,distance:Math.abs((e.index??0)-after)}))
    .filter(e=>e.distance>0&&e.distance<=3)
    .sort((a,b)=>a.distance-b.distance)[0]?.element;
  const input=rows.find(e=>e.identifier==='messageBodyField');
  return {
    matchingCount:messageIndices.length,
    sentObserved:messageIndices.length>=minMatchingCount&&!(input?.value??'').includes(content),
    deliveryIndicator:nearest?.description??nearest?.name??null,
    messageInputCleared:!(input?.value??'').includes(content)
  };
}

export function createMessagesTools(config,{
  mac=createMacTools(config),snapshotNative=nativeUI,
  wait=ms=>new Promise(r=>setTimeout(r,ms)),clock=()=>Date.now()
}={}){
  let pending=null;
  const snap=async values=>snapshotNative({action:'snapshot',app:'Messages',includeValues:Boolean(values),maxElements:450});
  const pause=async()=>{await wait(180);};
  async function open(){
    await mac.appOpen({app:'Messages'});
    // App activation is asynchronous on macOS. An app can be foreground but
    // still lack a usable AX window for a few hundred milliseconds.
    // Poll readiness without resubmitting or opening duplicate windows.
    for(let attempt=0;attempt<16;attempt++){
      const front=await mac.frontmost().catch(error=>{
        if(['WINDOW_MISSING','APP_NOT_RUNNING'].includes(error?.code))return null;
        throw error;
      });
      if(front?.app==='Messages'){
        try{
          const state=await snap(false);
          // A transient blank AX window is not yet an operational Messages UI.
          const usable=(state.elements??[]).some(e=>e.enabled!==false&&(
            e.identifier==='composeButton'||e.identifier==='messageBodyField'||
            (e.role==='AXTextField'&&e.description==='To:')));
          if(state.window&&usable)return {opened:true,app:'Messages',windowReady:true,
            verified:true,recoveredAfterPoll:attempt>0};
        }catch(error){
          if(!['WINDOW_MISSING','APP_NOT_RUNNING'].includes(error?.code))throw error;
        }
      }
      if(attempt<15)await wait(180);
    }
    throw new AgentError('Messages launched but no accessible window became ready.',
      'MESSAGES_WINDOW_UNAVAILABLE',{appOpened:true,windowVerified:false});
  }
  async function status(){
    try{
      const state=await snapshotNative({action:'inspect',app:'Messages',includeValues:false,maxElements:250});
      const view=inspectMessageCompose(state);
      return {available:true,windowReady:view.windowReady,messageInputReady:view.inputReady,
        imessageChannelVisible:view.imessageVerified,recipientCount:view.recipientCount};
    }catch(error){
      if(['APP_NOT_RUNNING','WINDOW_MISSING'].includes(error?.code))
        return {available:false,reason:error.code};
      throw error;
    }
  }
  async function prepare({to,text}){
    const recipient=normalizeMessageRecipient(to);
    if(typeof text!=='string'||!text.trim()||text.length>4096)
      throw new AgentError('Message must contain 1–4096 characters.','MESSAGE_TEXT_INVALID');
    await open();
    const existing=await snap(false);
    const compose=(existing.elements??[]).filter(e=>e.role==='AXButton'&&
      (e.name==='compose'||e.description==='compose'||e.identifier==='composeButton'));
    if(compose.length===1)await mac.clickElement({expectedApp:'Messages',role:'AXButton',name:'compose'});
    else if(compose.length===0)await mac.key({expectedApp:'Messages',key:'n',modifiers:['command']});
    else throw new AgentError('Messages compose button is ambiguous.','MESSAGE_COMPOSE_AMBIGUOUS');
    await pause();
    let fresh=await snap(true);
    const blank=inspectMessageCompose(fresh);
    if(!fresh.elements?.some(e=>e.role==='AXTextField'&&e.description==='To:')||
      recipientChips(fresh).length||blank.hasUnsentText)
      throw new AgentError('A fresh empty Messages composer was not confirmed.','MESSAGE_COMPOSE_NOT_EMPTY');
    await mac.setText({expectedApp:'Messages',role:'AXTextField',name:'To:',text:recipient});
    const typed=await snap(true);
    const address=typed.elements?.find(e=>e.role==='AXTextField'&&e.description==='To:');
    if(address?.value!==recipient||typed.focusedDescription!=='To:')
      throw new AgentError('Recipient entry was not focused and verified before committing.','MESSAGE_RECIPIENT_INPUT_UNVERIFIED');
    await mac.key({expectedApp:'Messages',key:'return'});
    await pause();
    const selected=await snap(true);
    const selection=inspectMessageCompose(selected,{to:recipient});
    if(!selection.exactRecipient)
      throw new AgentError('The exact sole Messages recipient was not confirmed.','MESSAGE_RECIPIENT_MISMATCH');
    if(!selection.imessageVerified)
      throw new AgentError('The composer is not verified as iMessage. No SMS was sent.','IMESSAGE_CHANNEL_UNVERIFIED');
    await mac.setText({expectedApp:'Messages',role:'AXTextField',name:'Message',text});
    const prepared=inspectMessageCompose(await snap(true),{to:recipient,text});
    if(!prepared.exactRecipient||!prepared.imessageVerified||!prepared.messageExact)
      throw new AgentError('Messages did not preserve the exact recipient, channel and body.','MESSAGE_PREPARATION_UNVERIFIED');
    pending={to:recipient,text,at:clock()};
    return {prepared:true,recipientVerified:true,imessageVerified:true,textVerified:true,
      messageChars:text.length,sent:false};
  }
  async function send({to,text}){
    const recipient=normalizeMessageRecipient(to);
    if(typeof text!=='string'||!text.trim()||text.length>4096)
      throw new AgentError('Message must contain 1–4096 characters.','MESSAGE_TEXT_INVALID');
    if(!pending||pending.to!==recipient||pending.text!==text||clock()-pending.at>120000)
      await prepare({to:recipient,text});
    else await open(); // A user may have switched away since preparation.
    let actual=await snap(true);
    let verified=inspectMessageCompose(actual,{to:recipient,text});
    if(!verified.exactRecipient||!verified.imessageVerified||!verified.messageExact)
      throw new AgentError('Exact prepared iMessage recipient/body no longer matches.','MESSAGE_TARGET_CHANGED');
    for(let i=0;i<4&&!verified.focusedMessage;i++){
      await mac.key({expectedApp:'Messages',key:'tab'});
      actual=await snap(false);verified=inspectMessageCompose(actual,{to:recipient,text});
    }
    if(!verified.focusedMessage)
      throw new AgentError('Could not focus Messages compose field. No send attempted.','MESSAGE_FOCUS_UNVERIFIED');
    // One final exact-recipient/channel/body inspection prevents a Tab-key
    // focus change from silently retargeting the outgoing message.
    const beforeSend=await snap(true);
    const finalState=inspectMessageCompose(beforeSend,{to:recipient,text});
    // Matching old bubbles must never be mistaken for this send's postcondition.
    const priorMatchingCount=messagePostcondition(beforeSend,text).matchingCount;
    if(!finalState.exactRecipient||!finalState.imessageVerified||!finalState.messageExact||!finalState.focusedMessage)
      throw new AgentError('Message changed before send. No send attempted.','MESSAGE_TARGET_CHANGED');
    pending=null; // Before attempting to send: never auto-send twice on an uncertain response.
    try{await mac.key({expectedApp:'Messages',key:'return'});}
    catch(error){throw new AgentError('Sending may have occurred; inspect the Messages conversation before retrying.','MESSAGE_SEND_UNCERTAIN',{cause:error.code??'UNKNOWN'});}
    for(let i=0;i<12;i++){
      await pause();
      const after=await snap(true);
      const proof=messagePostcondition(after,text,{minMatchingCount:priorMatchingCount+1});
      if(proof.sentObserved)
        return {sendRequested:true,conversationVerified:true,imessageVerified:true,
          messageObserved:true,deliveryIndicator:proof.deliveryIndicator,
          deliveryVerified:['Delivered','Read'].includes(proof.deliveryIndicator),retrySafe:false};
    }
    return {sendRequested:true,messageObserved:false,deliveryVerified:false,retrySafe:false,
      reason:'MESSAGE_DELIVERY_UNCONFIRMED'};
  }
  return {open,status,prepare,send};
}
