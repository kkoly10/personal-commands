import test from 'node:test';
import assert from 'node:assert/strict';
import {createMessagesTools,normalizeMessageRecipient,inspectMessageCompose} from '../src/tools/messages.mjs';
import {AgentError} from '../src/errors.mjs';
import {sanitizeAuditArgs} from '../src/audit.mjs';
import {createActionManifest} from '../src/authorization/action-manifest.mjs';
import {evaluateAction} from '../src/authorization/decision-engine.mjs';
import {tempConfig} from './helpers.mjs';
import {authorize} from '../src/policy.mjs';
import {buildRegistry} from '../src/registry.mjs';
import {ProcessManager} from '../src/process-manager.mjs';

const ownerEmail='owner@example.invalid';
const body='Personal Commands disposable iMessage test marker pc-fixture-verified';
function fixture({placeholder='iMessage',recipientsAfterCommit=[ownerEmail],
   failOnSend=false,createBubble=true,changeRecipient=false,historicBubble=false}={}){
 const state={mode:'existing',to:'',recipients:[],text:'',focus:'To:',submitted:0,composeClicks:0,sendAttempts:0};
 const calls=[];
 function makeSnapshot(){
  const elements=[{role:'AXButton',description:'compose',identifier:'composeButton'}];
  if(state.mode==='draft')elements.push({role:'AXTextField',description:'To:',identifier:'To:',value:state.to});
  for(const recipient of state.recipients)
    elements.push({role:'AXPopUpButton',description:changeRecipient?'other@example.invalid':recipient});
  elements.push({role:'AXTextField',identifier:'messageBodyField',description:'Message',
    placeholder,value:state.text});
  if(historicBubble){
    elements.push({role:'AXStaticText',index:17,description:body});
    elements.push({role:'AXStaticText',index:18,description:'Delivered'});
   }
   if(state.submitted&&createBubble){
    elements.push({role:'AXStaticText',index:30,description:body});
    elements.push({role:'AXStaticText',index:31,description:'Delivered'});
  }
  return {app:'Messages',window:'Messages',focusedDescription:state.focus,
    focusedRole:'AXTextField',elements};
 }
 const mac={
  appOpen:async()=>{calls.push('open');return {opened:true}},
  frontmost:async()=>({app:'Messages',window:'Messages'}),
  clickElement:async()=>{state.mode='draft';state.recipients=[];state.text='';state.focus='To:';state.composeClicks++;calls.push('compose');return {acted:true}},
  setText:async args=>{
    if(args.name==='To:'){state.to=args.text;state.focus='To:';calls.push('type-recipient');}
    else{state.text=args.text;calls.push('type-body');}
    return {acted:true};
  },
  key:async args=>{
    calls.push('key-'+args.key);
    if(args.key==='tab')state.focus='Message';
    if(args.key==='return'){
      if(state.focus==='To:'){state.recipients=[...recipientsAfterCommit];calls.push('commit-recipient');}
      else {
        state.sendAttempts++;
        if(failOnSend)throw new AgentError('macOS send UI failed','NATIVE_HELPER_TIMEOUT');
        state.submitted++;state.text='';calls.push('send');
      }
    }
    return {acted:true};
  }
 };
 const view=async()=>makeSnapshot();
 return {tools:createMessagesTools({}, {mac,snapshotNative:view,wait:async()=>{}}),
  state,calls,snapshot:view};
}

test('Messages tool rejects ambiguous, multi-recipient and malformed identities',()=>{
 assert.equal(normalizeMessageRecipient('  OWNER@EXAMPLE.INVALID '),ownerEmail);
 assert.equal(normalizeMessageRecipient('+1 (540) 111-2222'),'+15401112222');
 for(const input of ['','alice,bob@example.com','hello world','555-1234','foo@example.com\nbob@example.com'])
  assert.throws(()=>normalizeMessageRecipient(input),e=>e.code==='MESSAGE_RECIPIENT_INVALID');
});

test('Messages status does not expose chat body or recipients',async()=>{
 const f=fixture();const s=await f.tools.status();
 assert.equal(s.available,true);
 assert.equal(s.imessageChannelVisible,true);
 assert.equal('text' in s,false);
 assert.equal('recipient' in s,false);
});

test('Messages prepare verifies exact recipient, iMessage channel and text without sending',async()=>{
 const f=fixture();
 const result=await f.tools.prepare({to:ownerEmail,text:body});
 assert.deepEqual(result,{prepared:true,recipientVerified:true,imessageVerified:true,textVerified:true,messageChars:body.length,sent:false});
 assert.equal(f.state.sendAttempts,0);
 assert.equal(f.state.composeClicks,1);
});

test('Messages send actually activates compose, submits once and observes conversation/delivery',async()=>{
 const f=fixture();
 const result=await f.tools.send({to:ownerEmail,text:body});
 assert.equal(result.sendRequested,true);
 assert.equal(result.conversationVerified,true);
 assert.equal(result.imessageVerified,true);
 assert.equal(result.messageObserved,true);
 assert.equal(result.deliveryVerified,true);
 assert.equal(result.retrySafe,false);
 assert.equal(f.state.sendAttempts,1);
 assert.equal(f.state.submitted,1);
 assert.equal(f.state.composeClicks,1);
});

test('Messages refuses SMS or a mismatched sole recipient before sending anything',async()=>{
 for(const options of [{placeholder:'Text Message'},{recipientsAfterCommit:['wrong@example.invalid']},
   {recipientsAfterCommit:[ownerEmail,'other@example.invalid']}]) {
  const f=fixture(options);
  await assert.rejects(f.tools.send({to:ownerEmail,text:body}),
    e=>['IMESSAGE_CHANNEL_UNVERIFIED','MESSAGE_RECIPIENT_MISMATCH'].includes(e.code));
  assert.equal(f.state.sendAttempts,0);
 }
});

test('a send UI error must not automatically send twice',async()=>{
 const f=fixture({failOnSend:true});
 await assert.rejects(f.tools.send({to:ownerEmail,text:body}),e=>e.code==='MESSAGE_SEND_UNCERTAIN');
 assert.equal(f.state.sendAttempts,1);
});

test('a send with no confirmed bubble is accurately unverified, never retried',async()=>{
 const f=fixture({createBubble:false});
 const result=await f.tools.send({to:ownerEmail,text:body});
 assert.equal(result.sendRequested,true);
 assert.equal(result.messageObserved,false);
 assert.equal(result.deliveryVerified,false);
 assert.equal(result.retrySafe,false);
 assert.equal(f.state.sendAttempts,1);
});

test('Messages audit redacts recipient and text and policy classifies send as one external communication',async()=>{
 const cleaned=sanitizeAuditArgs('messages.send',{to:ownerEmail,text:body});
 assert.equal(cleaned.to.redacted,true);
 assert.equal(cleaned.text.redacted,true);
 assert.equal(JSON.stringify(cleaned).includes(ownerEmail),false);
 assert.equal(JSON.stringify(cleaned).includes(body),false);
 const manifest=createActionManifest({tool:'messages.send',meta:{sideEffect:true,capability:'messages',risk:'full'},args:{to:ownerEmail,text:body}});
 assert.equal(manifest.resource.kind,'communication');
 assert.equal(manifest.impact,'external_write');
 const decision=evaluateAction(manifest,{profile:'personal_trusted_owner',ownerAuthenticated:true});
 assert.equal(decision.decision,'ALLOW');
 const c=await tempConfig({mode:'full',enableUiAutomation:true});
 await authorize(c,{capability:'messages',sideEffect:true,risk:'full'},{to:ownerEmail,text:body});
});

test('registry includes dedicated Messages tools with no new local approval enrollment',async()=>{
 const c=await tempConfig({mode:'full'});
 const reg=buildRegistry(c,new ProcessManager(c));
 for(const name of ['messages.open','messages.status','messages.prepare','messages.send'])
  assert.equal(reg.has(name),true);
});

import {messagePostcondition} from '../src/tools/messages.mjs';

test('iMessage Delivered indicator immediately preceding the outgoing bubble is recognized',()=>{
 const s={elements:[
  {role:'AXStaticText',index:37,description:'Delivered'},
  {role:'AXStaticText',index:38,description:body},
  {role:'AXTextField',identifier:'messageBodyField',value:''}
 ]};
 const o=messagePostcondition(s,body);
 assert.equal(o.sentObserved,true);
 assert.equal(o.deliveryIndicator,'Delivered');
});

test('unrelated old Delivered indicator is not attributed to a newly observed message',()=>{
 const s={elements:[
  {role:'AXStaticText',index:2,description:'Delivered'},
  {role:'AXStaticText',index:38,description:body},
  {role:'AXTextField',identifier:'messageBodyField',value:''}
 ]};
 const o=messagePostcondition(s,body);
 assert.equal(o.sentObserved,true);
 assert.equal(o.deliveryIndicator,null);
});

test('unsent text still in message input does not count as delivered',()=>{
 const s={elements:[
  {role:'AXTextField',identifier:'messageBodyField',value:body}
 ]};
 assert.equal(messagePostcondition(s,body).sentObserved,false);
});

test('Messages.open retries transient missing windows then verifies actual GUI readiness',async()=>{
 let inspected=0,opened=0;
 const tools=createMessagesTools({},{
  mac:{appOpen:async()=>{opened++;return {opened:true}},frontmost:async()=>({app:'Messages',window:''})},
  snapshotNative:async()=>{inspected++;if(inspected<3)throw new AgentError('window starting','WINDOW_MISSING');return {window:'Messages',elements:[{role:'AXButton',identifier:'composeButton',enabled:true}]}},
  wait:async()=>{}
 });
 const result=await tools.open();
 assert.equal(result.opened,true);
 assert.equal(result.windowReady,true);
 assert.equal(result.verified,true);
 assert.equal(result.recoveredAfterPoll,true);
 assert.equal(opened,1,'must not create multiple app instances or submit any message');
 assert.equal(inspected,3);
});

test('Messages.open reports a genuine persistent startup failure without falsely claiming success',async()=>{
 let launches=0,checks=0;
 const tools=createMessagesTools({},{
  mac:{appOpen:async()=>{launches++},frontmost:async()=>({app:'Messages'})},
  snapshotNative:async()=>{checks++;throw new AgentError('window missing','WINDOW_MISSING')},
  wait:async()=>{}
 });
 await assert.rejects(tools.open(),e=>e.code==='MESSAGES_WINDOW_UNAVAILABLE'&&e.details.windowVerified===false);
 assert.equal(launches,1);
 assert.equal(checks,16);
});

test('Messages.open does not take action on a different foreground app',async()=>{
 let opened=0,read=0;
 const tools=createMessagesTools({},{
  mac:{appOpen:async()=>{opened++},frontmost:async()=>({app:'Google Chrome'})},
  snapshotNative:async()=>{read++;return {window:'Messages',elements:[]}},
  wait:async()=>{}
 });
 await assert.rejects(tools.open(),e=>e.code==='MESSAGES_WINDOW_UNAVAILABLE');
 assert.equal(opened,1);assert.equal(read,0);
});

test('Messages.open waits until an actual compose control appears in a blank window',async()=>{
  let windows=0,opens=0;
  const tools=createMessagesTools({},{
    mac:{appOpen:async()=>{opens++;return {opened:true}},frontmost:async()=>({app:'Messages'})},
    snapshotNative:async()=>{
      windows++;
      return {window:'Messages',elements:windows<5?[]:[{role:'AXButton',identifier:'composeButton',enabled:true}]};
    },
    wait:async()=>{}
  });
  const result=await tools.open();
  assert.equal(result.verified,true);
  assert.equal(result.recoveredAfterPoll,true);
  assert.equal(windows,5);
  assert.equal(opens,1);
});

test('Messages.open refuses to claim success for a persistently blank AX window',async()=>{
  let attempts=0;
  const tools=createMessagesTools({},{
    mac:{appOpen:async()=>({opened:true}),frontmost:async()=>({app:'Messages'})},
    snapshotNative:async()=>{attempts++;return {window:'Messages',elements:[]}},
    wait:async()=>{}
  });
  await assert.rejects(tools.open(),e=>e.code==='MESSAGES_WINDOW_UNAVAILABLE');
  assert.equal(attempts,16);
});

test('old identical text does not falsely prove that a new send occurred',async()=>{
  const f=fixture({historicBubble:true,createBubble:false});
  const result=await f.tools.send({to:ownerEmail,text:body});
  assert.equal(result.sendRequested,true);
  assert.equal(result.messageObserved,false);
  assert.equal(result.deliveryVerified,false);
  assert.equal(result.retrySafe,false);
  assert.equal(f.state.sendAttempts,1);
});

test('a new identical bubble beyond the old matching message proves a new send',async()=>{
  const f=fixture({historicBubble:true,createBubble:true});
  const result=await f.tools.send({to:ownerEmail,text:body});
  assert.equal(result.messageObserved,true);
  assert.equal(result.deliveryVerified,true);
  assert.equal(f.state.sendAttempts,1);
});
