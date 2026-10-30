import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentError} from '../src/errors.mjs';
import {browserHarness} from './fixtures/mac-browser-routing.mjs';
const tabs=[
 {windowIndex:1,tabIndex:1,title:'Owner pricing',url:'https://example.com/owner'},
 {windowIndex:1,tabIndex:2,title:'Fixture',url:'https://example.com/fixture'},
 {windowIndex:2,tabIndex:1,title:'Other window',url:'https://example.com/other'},
 {windowIndex:2,tabIndex:2,title:'Target in second window',url:'https://example.com/second'}
];
test('switching an existing Chrome tab verifies selected process, window, native ID and URL',async()=>{
 const h=browserHarness(tabs),r=await h.tools.switchTab({browser:'Google Chrome',windowIndex:2,tabIndex:2,expectedUrl:'https://example.com/second'});
 assert.equal(r.switched,true);assert.equal(r.verified,true);assert.equal(r.activeUrl,'https://example.com/second');assert.equal(r.processId,10);assert.equal(h.active.get(2),2);assert.equal(h.active.get(1),1);
});
test('stale indices fail before activation instead of switching to another tab',async()=>{
 const h=browserHarness(tabs.filter(row=>row.tabIndex!==2));await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:2}),{code:'BROWSER_TAB_STALE'});assert.equal(h.active.get(1),1);assert.equal(h.state.mutations,0);
});
test('browser changing selected document URL must not yield verified destination success',async()=>{
 const h=browserHarness(tabs,{wrongUrl:true});await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:2,expectedUrl:'https://example.com/fixture'}),error=>error.code==='BROWSER_TAB_STALE'&&error.details.effectOutcome==='unknown');assert.equal(h.state.mutations,1);
});
test('an acknowledged switch without the actual active native ID fails verification',async()=>{
 const h=browserHarness(tabs,{ignoreSwitch:true});await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:2}),{code:'BROWSER_SWITCH_UNVERIFIED'});assert.equal(h.state.mutations,1);
});
test('invalid browser tab indices are rejected before running OS events',async()=>{
 const h=browserHarness(tabs);await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:0}),{code:'INVALID_ARGUMENT'});assert.equal(h.commands.length,0);
});
test('targeted lookup supports a valid tab outside the 200-row public page',async()=>{
 const h=browserHarness(tabs,{extraTabs:[{windowIndex:2,tabIndex:250,title:'Late-session tab',url:'https://example.com/late-250'}]});const result=await h.tools.switchTab({browser:'Google Chrome',windowIndex:2,tabIndex:250});assert.equal(result.verified,true);assert.equal(result.activeUrl,'https://example.com/late-250');assert.equal(h.active.get(2),250);assert.equal(h.state.mutations,1);
});
test('target lookup preserves timeout and permission errors instead of misreporting stale indices',async()=>{
 for(const code of ['BROWSER_COMMAND_TIMEOUT','BROWSER_COMMAND_FAILED']){const h=browserHarness(tabs,{queryFailure:new AgentError('Apple Events unavailable',code)});await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:250}),error=>error.code===code);assert.equal(h.state.mutations,0);}
});
