import test from 'node:test';
import assert from 'node:assert/strict';
import {setVerifiedText} from '../src/tools/verified-text.mjs';
const args={expectedApp:'Safari',name:'Recipient',text:'Québec à Cotonou',killSwitchFile:'/owned/KILL_SWITCH'};
function snapshot(value='',extra={}){return {app:'Safari',pid:123,window:'Owned',elements:[{role:'AXWindow',identifier:'owned-window'},{role:'AXTextField',name:'Recipient',value}],...extra};}
test('semantic text focuses once before one write and returns actual field readback',async()=>{
 const actions=[];let focused=false,value='';
 const r=await setVerifiedText(args,async q=>{actions.push(q.action);assert.equal(q.killSwitchFile,args.killSwitchFile);if(q.action==='focus')focused=true;if(q.action==='set_text'){assert(focused);value=q.text;}return q.action==='snapshot'?snapshot(value):{acted:true};});
 assert.equal(r.valueVerified,true);assert.equal(actions.filter(x=>x==='set_text').length,1);assert.equal(actions.filter(x=>x==='focus').length,1);
});
test('an ACK without an actual value is uncertain, never a successful edit or blind retry',async()=>{
 let writes=0;await assert.rejects(setVerifiedText(args,async q=>{if(q.action==='set_text')writes++;return q.action==='snapshot'?snapshot():{acted:true};},async()=>{}),{code:'TEXT_VALUE_NOT_CONFIRMED'});assert.equal(writes,1);
});
test('a changed target before the write emits no write',async()=>{
 let reads=0,writes=0;await assert.rejects(setVerifiedText(args,async q=>{if(q.action==='set_text')writes++;return q.action==='snapshot'?snapshot('',{pid:++reads===1?123:456}):{acted:true};}),{code:'TEXT_TARGET_CHANGED'});assert.equal(writes,0);
});
test('a later wrong window with a matching value is not proof of this edit',async()=>{
 let writes=0;await assert.rejects(setVerifiedText(args,async q=>{if(q.action==='set_text')writes++;return q.action==='snapshot'?snapshot(writes?args.text:'',{elements:[{role:'AXWindow',identifier:writes?'other':'owned-window'},{role:'AXTextField',name:'Recipient',value:writes?args.text:''}]}):{acted:true};}),{code:'TEXT_TARGET_CHANGED'});assert.equal(writes,1);
});
test('ambiguous fields are rejected before focus or mutation',async()=>{
 let effects=0;await assert.rejects(setVerifiedText(args,async q=>{if(q.action!=='snapshot')effects++;const s=snapshot();s.elements.push({...s.elements[1]});return s;}),{code:'CONTROL_AMBIGUOUS'});assert.equal(effects,0);
});
test('readback can settle without repeating the write; harmless title change keeps a stable window identity',async()=>{
 let writes=0,reads=0;const r=await setVerifiedText(args,async q=>{if(q.action==='set_text')writes++;if(q.action==='snapshot'){reads++;return snapshot(writes&&reads>=4?args.text:'',{window:reads>1?'Owned edited':'Owned'});}return {acted:true};},async()=>{});assert.equal(r.valueVerified,true);assert.equal(writes,1);
});
