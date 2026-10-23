import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {browserNativeTarget,createBrowserTools} from '../src/tools/browser.mjs';
function fixture(){let current=1,mutations=0;const tabs=[{id:()=>101,url:()=> 'https://example.invalid/one'},{id:()=>202,url:()=> 'https://example.invalid/two'}];let urls=['https://example.invalid/one','https://example.invalid/two'];for(let n=0;n<tabs.length;n++)Object.defineProperty(tabs[n],'url',{get:()=>()=>urls[n],set:v=>{mutations++;urls[n]=v;}});const win={id:()=>77,tabs:()=>tabs};Object.defineProperty(win,'activeTabIndex',{get:()=>()=>current,set:v=>{current=v;mutations++;}});const app={windows:()=>[win]};return {app,tabs,get mutations(){return mutations;},query:q=>JSON.parse(vm.runInNewContext('('+browserNativeTarget.toString()+')('+JSON.stringify(q)+')',{Application:()=>app}))};}
test('CAP-08 stable Chrome tab identity survives unrelated index reorder',()=>{
 const f=fixture();f.tabs.reverse();const r=f.query({browser:'Google Chrome',windowId:'77',tabId:'202',expectedUrl:'https://example.invalid/two',action:'navigate',url:'https://example.invalid/updated'});assert.equal(r.tabId,'202');assert.equal(r.url,'https://example.invalid/updated');assert.equal(f.mutations,1);
});
test('CAP-08 changed URL or wrong native ID is refused before any mutation',()=>{
 for(const extra of [{expectedUrl:'https://example.invalid/stale'},{tabId:'999'},{windowId:'88'}]){const f=fixture(),r=f.query({browser:'Google Chrome',windowId:'77',tabId:'202',action:'navigate',url:'https://example.invalid/updated',...extra});assert.equal(r.error,'BROWSER_TAB_STALE');assert.equal(f.mutations,0);}
});
test('CAP-07 browser list pages expose total, continuation and stable snapshot',{skip:process.platform!=='darwin'},async()=>{
 const rows=Array.from({length:9},(_,i)=>({windowIndex:1,tabIndex:i+1,title:'Owned '+i,url:'https://example.invalid/'+i}));
 const tools=createBrowserTools({}, {commandRunner:async()=>({stdout:JSON.stringify(rows)})});
 const first=await tools.listTabs({browser:'Google Chrome',limit:3}),second=await tools.listTabs({browser:'Google Chrome',limit:3,offset:first.nextOffset,expectedSnapshot:first.snapshotSha256});assert.equal(first.totalTabs,9);assert.equal(first.truncated,true);assert.equal(second.tabs[0].tabIndex,4);
 rows.push({windowIndex:1,tabIndex:10,title:'changed',url:'https://example.invalid/new'});await assert.rejects(tools.listTabs({browser:'Google Chrome',expectedSnapshot:first.snapshotSha256}),{code:'BROWSER_TAB_STALE'});
});
