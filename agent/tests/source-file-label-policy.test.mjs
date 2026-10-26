import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {authorize} from '../src/policy.mjs';import {AgentRuntime} from '../src/runtime.mjs';import {tempConfig} from './helpers.mjs';
const meta={toolName:'ui.click_element',capability:'ui',sideEffect:true,roleBoundSemanticTarget:true};
const file='playwright-captcha.test.mjs';
async function fixture(t,overrides={}){const c=await tempConfig({mode:'full',enableUiAutomation:true,...overrides});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));return c;}
const cases=[['win32','Code.exe','TabItem'],['win32','notepad++.exe','TabItem'],['darwin','Visual Studio Code','AXRadioButton'],['darwin','TextEdit','AXRadioButton']];

test('known role-bound source file data items are not live human-verification buttons',async t=>{
 for(const [platform,expectedApp,role]of cases){const c=await fixture(t,{platform});await assert.doesNotReject(authorize(c,meta,{expectedApp,role,name:file}));}
});

test('file label exception is unavailable to buttons, unknown targets, code or mixed labels and unused role paths',async t=>{
 const c=await fixture(t,{platform:'win32'}),good={expectedApp:'Code.exe',role:'TabItem',name:file};
 for(const args of [{...good,role:'Button'},{...good,role:'ListItem'},{...good,expectedApp:'chrome.exe'},{...good,expectedApp:'Unknown Editor.exe'},{...good,role:undefined},{...good,name:'Solve captcha now.md'},{...good,name:'playwright(captcha).js'},{...good,name:'../playwright-captcha.js'},{...good,name:'playwright-captcha.exe'},{...good,name:'playwright-captcha'},{...good,item:'Solve captcha'}])await assert.rejects(authorize(c,meta,args),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await assert.rejects(authorize(c,{...meta,roleBoundSemanticTarget:false},good),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await assert.rejects(authorize(c,meta,{...good,expectedApp:'explorer.exe',role:'ListItem'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 const mac=await fixture(t,{platform:'darwin'});for(const [expectedApp,role]of [['Finder','AXRow'],['Visual Studio Code','AXTabGroup'],['Visual Studio Code','AXGroup'],['Safari','AXRadioButton']])await assert.rejects(authorize(mac,meta,{expectedApp,role,name:file}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 for(const toolName of ['ui.key','ui.type','ui.set_text','ui.focus_element','ui.menu_click','ui.click_coordinates'])await assert.rejects(authorize(c,{...meta,toolName},good),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
});

test('file labels do not weaken ordinary mode, capability, Stop, privacy or live browser challenge rules',async t=>{
 const c=await fixture(t,{platform:'win32',enableBrowserControl:true}),args={expectedApp:'Code.exe',role:'TabItem',name:file};
 await assert.rejects(authorize({...c,mode:'observe'},meta,args),{code:'MODE_READ_ONLY'});await assert.rejects(authorize({...c,enableUiAutomation:false},meta,args),{code:'CAPABILITY_DISABLED'});
 await fs.writeFile(c.killSwitchFile,'owned stop');await assert.rejects(authorize(c,meta,args),{code:'KILL_SWITCH_ACTIVE'});await fs.rm(c.killSwitchFile);
 await fs.writeFile(c.stateDir+'/PRIVATE_HUMAN','owned privacy');await assert.rejects(authorize(c,meta,args),{code:'PRIVATE_HUMAN_ACTIVE'});await fs.rm(c.stateDir+'/PRIVATE_HUMAN');
 await fs.writeFile(c.humanVerificationGuardFile,JSON.stringify({reason:'Owned live challenge'}));await assert.rejects(authorize(c,{toolName:'browser.navigate',capability:'browser',sideEffect:true},{url:'https://example.invalid'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await assert.rejects(authorize(c,meta,{...args,expectedApp:'Google Chrome'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
});

test('runtime only exposes role-bound data selection on its semantic click schema',async t=>{
 const c=await fixture(t,{platform:'win32'});let calls=0,role;
 const runtime=await new AgentRuntime(c,{capabilityProviders:[{tool:'ui.click_element',platform:'win32',execute:async args=>{calls++;role=args.role;return {selected:true};}}]}).init();t.after(()=>runtime.close());
 const args={expectedApp:'Code.exe',role:'TabItem',name:file,operationId:'owned-file-label-click-001'};
 const result=await runtime.call('ui.click_element',args);assert.equal(result.selected,true);assert.equal(role,'TabItem');assert.equal(calls,1);
 for(const [tool,base]of [['ui.key',{key:'Return'}],['ui.type',{text:'x'}],['ui.menu_click',{menu:'File',item:'Open'}]])await assert.rejects(runtime.call(tool,{expectedApp:'Code.exe',role:'TabItem',...base}),{code:'INVALID_ARGUMENT'});
 await assert.rejects(runtime.call('ui.click_element',{...args,role:'Button',operationId:'owned-file-label-button-002'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});assert.equal(calls,1);
});

test('shipped Mac and Windows semantic providers bind the actual role before acting',async()=>{
 const mac=await fs.readFile(new URL('../native/Accessibility.swift',import.meta.url),'utf8'),windows=await fs.readFile(new URL('../native/windows/DesktopAgent.cs',import.meta.url),'utf8');
 assert.match(mac,/elems\.filter\s*\{\s*text\(\$0,kAXRoleAttribute\)\s*==\s*role/);
 assert.match(windows,/\(role==""\|\|Role\(e\)==role\)/);
 assert.match(windows,/elementId==""\|\|string\.Join\("\.",e\.GetRuntimeId\(\)\)==elementId/);
});
