import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureMailWindow} from '../src/tools/mail.mjs';

const usable={window:'Inbox — iCloud',elements:[{role:'AXButton',description:'New Message',enabled:true}]};
const empty={window:'',elements:[]};

function scenario({views=[],frontApp='Mail',viewerSucceeds=true}={}){
  const state={activated:0,snapshots:0,viewerCalls:0,frontChecks:0};
  const calls={
    activate:async()=>{state.activated++;},
    frontmost:async()=>{state.frontChecks++;return {app:frontApp}},
    snapshot:async()=>{const item=views[Math.min(state.snapshots,views.length-1)]??empty;state.snapshots++;return item},
    openViewer:async()=>{state.viewerCalls++;if(!viewerSucceeds)throw Object.assign(new Error('menu not ready'),{code:'MAC_COMMAND_FAILED'});},
    wait:async()=>{}
  };
  return {state,calls};
}

test('Mail open verifies an existing actionable window without creating another',async()=>{
  const f=scenario({views:[usable]});
  const result=await ensureMailWindow(f.calls);
  assert.equal(result.opened,true);
  assert.equal(result.verified,true);
  assert.equal(result.windowReady,true);
  assert.equal(result.viewerCreated,false);
  assert.equal(f.state.viewerCalls,0);
  assert.equal(f.state.activated,1);
});

test('Mail open waits for a late startup window and does not duplicate it',async()=>{
  const f=scenario({views:[empty,empty,empty,usable]});
  const result=await ensureMailWindow(f.calls);
  assert.equal(result.recoveredAfterPoll,true);
  assert.equal(f.state.viewerCalls,0);
  assert.equal(f.state.snapshots,4);
});

test('Mail open invokes New Viewer Window once when activation leaves no window',async()=>{
  let ready=false,requests=0,checks=0;
  const r=await ensureMailWindow({
    activate:async()=>{},
    frontmost:async()=>({app:'Mail'}),
    snapshot:async()=>{checks++;return ready?usable:empty},
    openViewer:async()=>{requests++;ready=true},
    wait:async()=>{}
  });
  assert.equal(r.verified,true);
  assert.equal(r.viewerCreated,true);
  assert.equal(requests,1);
  assert.equal(checks,6);
});

test('Mail open rejects a permanently blank window after one viewer attempt',async()=>{
  const f=scenario({views:[{window:'Mail',elements:[]}]});
  await assert.rejects(ensureMailWindow(f.calls),e=>e.code==='MAIL_WINDOW_UNAVAILABLE');
  assert.equal(f.state.viewerCalls,1);
  assert.equal(f.state.snapshots,18);
});

test('Mail open refuses to interact with the wrong foreground application',async()=>{
  const f=scenario({frontApp:'Google Chrome',views:[usable]});
  await assert.rejects(ensureMailWindow(f.calls),e=>e.code==='MAIL_WINDOW_UNAVAILABLE');
  assert.equal(f.state.viewerCalls,0);
  assert.equal(f.state.snapshots,0);
});

test('Mail open does not retry an uncertain viewer click',async()=>{
  const f=scenario({views:[empty],viewerSucceeds:false});
  await assert.rejects(ensureMailWindow(f.calls),
    e=>e.code==='MAIL_WINDOW_UNAVAILABLE'&&e.details.viewerError==='MAC_COMMAND_FAILED');
  assert.equal(f.state.viewerCalls,1);
});

test('Mail open does not report success when activation throws',async()=>{
  let viewerCalls=0;
  await assert.rejects(ensureMailWindow({
    activate:async()=>{throw new Error('activation failed')},
    frontmost:async()=>({app:'Mail'}),
    snapshot:async()=>usable,
    openViewer:async()=>{viewerCalls++},
    wait:async()=>{}
  }),/activation failed/);
  assert.equal(viewerCalls,0);
});

test('Mail open rejects a generic alert window containing normal buttons',async()=>{
  let viewerCalls=0,checks=0;
  const dialog={window:'Mail Needs Attention',elements:[
    {role:'AXButton',description:'OK',enabled:true},
    {role:'AXButton',description:'Cancel',enabled:true}
  ]};
  await assert.rejects(ensureMailWindow({
    activate:async()=>{},
    frontmost:async()=>({app:'Mail'}),
    snapshot:async()=>{checks++;return dialog},
    openViewer:async()=>{viewerCalls++},
    wait:async()=>{}
  }),e=>e.code==='MAIL_WINDOW_UNAVAILABLE');
  assert.equal(viewerCalls,1);
  assert.equal(checks,18);
});

test('Mail open accepts a real mail message-list control',async()=>{
  const f=scenario({views:[{window:'Inbox',elements:[
    {role:'AXTable',identifier:'Mail.messageList',description:'messages',enabled:true}
  ]}]});
  const result=await ensureMailWindow(f.calls);
  assert.equal(result.verified,true);
  assert.equal(f.state.viewerCalls,0);
});

test('Mail open recognizes a live composer by a Mail-specific subject field',async()=>{
  const f=scenario({views:[{window:'Draft',elements:[
    {role:'AXTextField',identifier:'Mail.subjectField',enabled:true}
  ]}]});
  const result=await ensureMailWindow(f.calls);
  assert.equal(result.windowReady,true);
  assert.equal(f.state.viewerCalls,0);
});
