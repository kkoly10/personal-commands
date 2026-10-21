import test from 'node:test';
import assert from 'node:assert/strict';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';

function harness(frames){
 const browser=new WindowsBrowser({}),tabs=[{tabId:'one',windowIndex:1},{tabId:'two',windowIndex:1}];let frame=-1,reads=0;
 browser.tabs=async()=>{frame++;return tabs;};browser.attached=async(_c,t,fn)=>fn(t.tabId);
 browser.observe=async(_c,id)=>{reads++;const value=(frames[Math.min(frame,frames.length-1)]??{})[id]??{};return {result:{value}};};
 return {browser,reads:()=>reads};
}
test('browser readback waits through transient ambiguity and confirms two matching exact-target observations',async()=>{
 const visible={visible:true,focused:false},active={visible:true,focused:true},h=harness([{one:visible,two:visible},{one:visible,two:active},{two:active}]);
 assert.equal((await h.browser.active({}, {}, {},'two')).tabId,'two');assert.equal(h.reads(),6);
});
test('permanent ambiguity and a stable wrong selection never become verified activation',async()=>{
 const h=harness([{one:{visible:true},two:{visible:true}}]);await assert.rejects(h.browser.active({}, {}, {}),{code:'BROWSER_WINDOW_AMBIGUOUS'});
 const wrong=harness([{one:{visible:true,focused:true}}]);await assert.rejects(wrong.browser.active({}, {}, {},'two'),{code:'BROWSER_SWITCH_UNVERIFIED'});
});
test('a stable explicitly scoped tab does not need a fabricated foreground claim and stale IDs are refused',async()=>{
 const h=harness([{}]);assert.equal((await h.browser.active({}, {}, {tabId:'one'})).tabId,'one');assert.equal(h.reads(),0);
 await assert.rejects(h.browser.active({}, {}, {tabId:'missing'}),{code:'BROWSER_TAB_STALE'});
});
