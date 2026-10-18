import test from 'node:test';
import assert from 'node:assert/strict';
import {createFaceTimeTools} from '../src/tools/facetime.mjs';
import {runOsa} from '../src/tools/mail.mjs';
import {AgentError} from '../src/errors.mjs';

test('FaceTime status distinguishes app not running from an app without a ready window',async()=>{
  for(const code of ['APP_NOT_RUNNING','WINDOW_MISSING']){
    const t=createFaceTimeTools({}, {adapter:{inspect:async()=>{throw new AgentError('no window',code)}}});
    const state=await t.status();
    assert.equal(state.available,false);
    assert.equal(state.reason,code);
    assert.equal(state.prepared,false);
  }
});

test('FaceTime call preparation tolerates transient no-window startup without placing a call',async()=>{
  let inspections=0,preparedRecipient=false;const calls=[];
  const target='qa-test@example.invalid';
  const tool=createFaceTimeTools({}, {adapter:{
    focus:async()=>calls.push('focus'),
    inspect:async()=>{
      inspections++;
      if(inspections<=2)throw new AgentError('not yet ready','WINDOW_MISSING');
      return {elements:preparedRecipient?
        [{role:'AXPopUpButton',description:target},{role:'AXButton',name:'FaceTime',enabled:true}]:
        [{role:'AXTextField',name:'To'}]};
    },
    set:async text=>{assert.equal(text,target);calls.push('set')},
    commit:async()=>{preparedRecipient=true;calls.push('commit')},
    press:async()=>{throw Error('Unexpected FaceTime call action')}
  }});
  const result=await tool.prepareCall({target});
  assert.deepEqual(result,{prepared:true,targetVerified:true,requiresConfirmation:true});
  assert.ok(inspections>=4);
  assert.deepEqual(calls,['focus','set','commit']);
});

test('Mail uses the bounded runner without including message contents in errors',async()=>{
  const output=await runOsa('secret draft to qa-test@example.invalid',1500,{runner:async(exe,args,opts)=>{
    assert.equal(exe,'/usr/bin/osascript');
    assert.deepEqual(args,['-']);
    assert.equal(opts.input,'secret draft to qa-test@example.invalid');
    assert.equal(opts.timeoutMs,1500);
    return {stdout:'OK\n',stderr:'',code:0};
  }});
  assert.equal(output,'OK');
  await assert.rejects(runOsa('private text',1000,{runner:async()=>{throw new AgentError('private text','MAC_COMMAND_TIMEOUT')}}),
    e=>e.code==='MAIL_AUTOMATION_TIMEOUT'&&!e.message.includes('private text'));
  await assert.rejects(runOsa('private text',1000,{runner:async()=>{throw new AgentError('private text','MAC_COMMAND_FAILED')}}),
    e=>e.code==='MAIL_AUTOMATION_FAILED'&&!e.message.includes('private text'));
});

test('Cancel outside the tool immediately invalidates FaceTime preparation and prevents confirmation',async()=>{
 const target='pc-fixture@example.invalid';
 let ui=[{role:'AXTextField',name:'To'}];
 const presses=[];
 const adapter={
  focus:async()=>{},
  inspect:async()=>({window:'FaceTime',elements:ui}),
  set:async input=>assert.equal(input,target),
  commit:async()=>{ui=[{role:'AXPopUpButton',description:target},{role:'AXButton',name:'FaceTime',enabled:true}];},
  press:async name=>presses.push(name)
 };
 const f=createFaceTimeTools({}, {adapter});
 await f.prepareCall({target});
 assert.equal((await f.status()).prepared,true);
 // macOS user clicked Cancel, reverting to its normal New window.
 ui=[{role:'AXButton',name:'New',enabled:true}];
 const after=await f.status();
 assert.equal(after.available,true);
 assert.equal(after.prepared,false);
 assert.ok(after.controls.some(x=>x.name==='New'));
 await assert.rejects(f.confirmCall({target}),e=>e.code==='FACETIME_NOT_PREPARED');
 assert.deepEqual(presses,[]);
});
