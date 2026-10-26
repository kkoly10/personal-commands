import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {AgentRuntime} from '../src/runtime.mjs';
import {WindowsBrowser,windowsBrowserProviders} from '../src/platform/windows-browser.mjs';
import {tempConfig} from './helpers.mjs';

test('Windows runtime preserves actionable ambiguity details and accepts its advertised explicit-read schema',async t=>{
 const c=await tempConfig({platform:'win32',mode:'full',enableBrowserControl:true}),browser=new WindowsBrowser(c),commands=[];
 const tabs=[{tabId:'fixture-one',windowIndex:1,tabIndex:1,url:'https://fixture.invalid/one',title:'One'},{tabId:'fixture-two',windowIndex:1,tabIndex:2,url:'https://fixture.invalid/two',title:'Two'}];
 browser.connect=async()=>({connection:{close(){},async send(method){commands.push(method);return {};}},state:{pid:123}});
 browser.tabs=async()=>tabs;browser.attached=async(_c,target,fn)=>fn(target.tabId);
 browser.observe=async()=>({result:{value:{visible:true,focused:false}}});
 const mapping={'browser.front_url':'frontUrl','browser.front_title':'frontTitle','browser.list_tabs':'listTabs','browser.switch_tab':'switchTab'};
 const capabilityProviders=windowsBrowserProviders(c,{}).filter(p=>mapping[p.tool]).map(p=>({...p,execute:args=>browser.call(mapping[p.tool],args)}));
 const runtime=await new AgentRuntime(c,{capabilityProviders}).init();
 t.after(async()=>{await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const schema=runtime.listTools().find(t=>t.name==='browser.front_url').inputSchema;
 assert(schema.properties.tabId);assert(schema.properties.windowIndex);assert.equal(schema.additionalProperties,false);
 await assert.rejects(runtime.call('browser.front_url',{browser:'Microsoft Edge'}),error=>{
  assert.equal(error.code,'BROWSER_WINDOW_AMBIGUOUS');assert.equal(error.details.stage,'frontUrl');
  assert.equal(error.details.recoveryTool,'browser.list_tabs');assert.equal(error.details.observedTargets[1].tabId,'fixture-two');
  assert.equal(error.details.foregroundVerified,false);assert.equal(error.details.repeatMutation,false);return true;
 });
 const fresh=await runtime.call('browser.list_tabs',{browser:'Microsoft Edge'});
 const read=await runtime.call('browser.front_url',{browser:'Microsoft Edge',tabId:fresh.tabs[1].tabId,windowIndex:fresh.tabs[1].windowIndex});
 assert.equal(read.url,'https://fixture.invalid/two');assert.equal(read.foregroundVerified,undefined);assert.deepEqual(commands,[]);
 await assert.rejects(runtime.call('browser.front_url',{browser:'Microsoft Edge',tabId:'closed-fixture',windowIndex:1}),{code:'BROWSER_TAB_STALE'});
 await assert.rejects(runtime.call('browser.front_url',{browser:'Microsoft Edge',tabId:'fixture-two',windowIndex:2}),{code:'BROWSER_TAB_STALE'});
 await fs.writeFile(c.killSwitchFile,'fixture explicit Stop');
 await assert.rejects(runtime.call('browser.front_url',{browser:'Microsoft Edge',tabId:'fixture-two'}),error=>{
  assert.equal(error.code,'KILL_SWITCH_ACTIVE');assert.equal(error.details,undefined);return true;
 });
 assert.deepEqual(commands,[]);
});
