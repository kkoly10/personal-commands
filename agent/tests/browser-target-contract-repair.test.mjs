import test from 'node:test';
import assert from 'node:assert/strict';
import {browserHarness,processStart} from './fixtures/mac-browser-routing.mjs';
const rows=[{windowIndex:1,tabIndex:1,windowId:'1',tabId:'101',title:'one',url:'https://example.invalid/one'},{windowIndex:1,tabIndex:2,windowId:'1',tabId:'202',title:'two',url:'https://example.invalid/two'}];
test('CAP-08 stable process and Chrome tab identity survives unrelated index reorder',async()=>{
 const f=browserHarness(rows);f.tabs.reverse();const result=await f.tools.navigate({browser:'Google Chrome',expectedPid:10,expectedProcessStart:processStart,windowId:'1',tabId:'202',expectedUrl:'https://example.invalid/two',url:'https://example.invalid/updated'});assert.equal(result.tabId,'202');assert.equal(result.url,'https://example.invalid/updated');assert.equal(f.state.mutations,1);assert.equal(f.tabs.find(tab=>tab.tabId==='101').url,'https://example.invalid/one');
});
test('CAP-08 changed URL or wrong native ID is refused before any mutation',async()=>{
 for(const extra of [{expectedUrl:'https://example.invalid/stale'},{tabId:'999'},{windowId:'88'}]){const f=browserHarness(rows);await assert.rejects(f.tools.navigate({browser:'Google Chrome',expectedPid:10,expectedProcessStart:processStart,windowId:'1',tabId:'202',url:'https://example.invalid/updated',...extra}),{code:'BROWSER_TAB_STALE'});assert.equal(f.state.mutations,0);}
});
test('CAP-07 all-instance browser list pages expose total, continuation and stable lifetime snapshot',async()=>{
 const f=browserHarness(Array.from({length:9},(_,i)=>({windowIndex:1,tabIndex:i+1,title:'Owned '+i,url:'https://example.invalid/'+i})));
 const first=await f.tools.listTabs({browser:'Google Chrome',limit:3}),second=await f.tools.listTabs({browser:'Google Chrome',limit:3,offset:first.nextOffset,expectedSnapshot:first.snapshotSha256});assert.equal(first.totalTabs,9);assert.equal(first.truncated,true);assert.equal(second.tabs[0].tabIndex,4);
 f.tabs.push({windowIndex:1,windowId:'1',tabId:'changed',tabIndex:10,title:'changed',url:'https://example.invalid/new'});await assert.rejects(f.tools.listTabs({browser:'Google Chrome',expectedSnapshot:first.snapshotSha256}),{code:'BROWSER_TAB_STALE'});
});
