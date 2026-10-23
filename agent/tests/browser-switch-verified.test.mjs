import test from 'node:test';
import assert from 'node:assert/strict';
import {createBrowserTools} from '../src/tools/browser.mjs';

function browserHarness(tabs,{wrongUrl=false,ignoreSwitch=false,extraTabs=[]}={}){
  const active=new Map([[1,1],[2,1]]),commands=[];
  const commandRunner=async(_program,args)=>{
    if(args[0]==='-l')return {stdout:JSON.stringify(tabs)};
    const script=String(args.at(-1));commands.push(script);
    const set=script.match(/set active tab index of window (\d+) to (\d+)$/);
    if(set){if(!ignoreSwitch)active.set(Number(set[1]),Number(set[2]));return {stdout:''};}
    const getIndex=script.match(/get active tab index of window (\d+)$/);
    if(getIndex)return {stdout:String(active.get(Number(getIndex[1])))};
    const specific=script.match(/get URL of tab (\d+) of window (\d+)$/);
    if(specific){
      const t=[...tabs,...extraTabs].find(x=>x.windowIndex===Number(specific[2])&&x.tabIndex===Number(specific[1]));
      if(!t)throw Error('missing tab');
      return {stdout:t.url};
    }
    const getUrl=script.match(/get URL of active tab of window (\d+)$/);
    if(getUrl){
      if(wrongUrl)return {stdout:'https://example.invalid/sudden-navigation'};
      const win=Number(getUrl[1]),idx=active.get(win);
      return {stdout:[...tabs,...extraTabs].find(t=>t.windowIndex===win&&t.tabIndex===idx)?.url??''};
    }
    throw Error('Unexpected AppleScript: '+script);
  };
  return {tools:createBrowserTools({}, {commandRunner}),commands,active};
}
const tabs=[
 {windowIndex:1,tabIndex:1,title:'Owner pricing',url:'https://example.com/owner'},
 {windowIndex:1,tabIndex:2,title:'Fixture',url:'https://example.com/fixture'},
 {windowIndex:2,tabIndex:1,title:'Other window',url:'https://example.com/other'},
 {windowIndex:2,tabIndex:2,title:'Target in second window',url:'https://example.com/second'}
];

test('switching an existing Chrome tab verifies window, index, and exact destination URL',{skip:process.platform!=='darwin'},async()=>{
  const h=browserHarness(tabs);
  const r=await h.tools.switchTab({browser:'Google Chrome',windowIndex:2,tabIndex:2});
  assert.equal(r.switched,true);
  assert.equal(r.verified,true);
  assert.equal(r.activeUrl,'https://example.com/second');
  assert.equal(h.active.get(2),2);
  assert.equal(h.active.get(1),1);
  assert.ok(h.commands.some(x=>x.includes('get URL of active tab of window 2')));
});

test('stale indices fail before activation instead of switching to another tab',{skip:process.platform!=='darwin'},async()=>{
  const h=browserHarness(tabs.filter(x=>x.tabIndex!==2));
  await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:2}),
    e=>e.code==='BROWSER_TAB_STALE');
  assert.equal(h.active.get(1),1);
  assert.equal(h.commands.some(x=>x.includes('set active tab index')),false);
});

test('browser changing or redirecting selected tab must not yield verified success',{skip:process.platform!=='darwin'},async()=>{
  const h=browserHarness(tabs,{wrongUrl:true});
  await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:2}),
    e=>e.code==='BROWSER_TAB_STALE'&&e.details?.observedUrl==='https://example.invalid/sudden-navigation');
});

test('a successful Apple Events set command without a changed active index fails verification',{skip:process.platform!=='darwin'},async()=>{
  const h=browserHarness(tabs,{ignoreSwitch:true});
  await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:2}),
    e=>e.code==='BROWSER_SWITCH_UNVERIFIED');
});

test('invalid browser tab indices are rejected before running OS events',{skip:process.platform!=='darwin'},async()=>{
  const h=browserHarness(tabs);
  await assert.rejects(h.tools.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:0}),
    e=>e.code==='INVALID_ARGUMENT');
  assert.equal(h.commands.length,0);
});

test('targeted lookup supports a valid tab outside the 200-row enumeration limit',{skip:process.platform!=='darwin'},async()=>{
  const extraTabs=[{windowIndex:2,tabIndex:250,title:'Late-session tab',url:'https://example.com/late-250'}];
  const h=browserHarness(tabs,{extraTabs});
  const result=await h.tools.switchTab({browser:'Google Chrome',windowIndex:2,tabIndex:250});
  assert.equal(result.verified,true);
  assert.equal(result.activeUrl,'https://example.com/late-250');
  assert.equal(h.active.get(2),250);
  assert.ok(h.commands.some(x=>x.includes('get URL of tab 250 of window 2')));
});

import {AgentError} from '../src/errors.mjs';

test('browser tab lookup preserves timeout and permission errors instead of misreporting stale indices',{skip:process.platform!=='darwin'},async()=>{
 for(const code of ['BROWSER_COMMAND_TIMEOUT','BROWSER_COMMAND_FAILED']){
  const tool=createBrowserTools({}, {commandRunner:async(_executable,args)=>{
    if(args[0]==='-l')return {stdout:'[]'};
    throw new AgentError('Apple Events is unavailable',code);
  }});
  await assert.rejects(tool.switchTab({browser:'Google Chrome',windowIndex:1,tabIndex:250}),e=>e.code===code);
 }
});
