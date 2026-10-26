import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {authorize} from '../src/policy.mjs';import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';import {tempConfig} from './helpers.mjs';
import {CONTROL_NOTICE_VERSION,controlFile} from '../src/authorization/local-consent.mjs';
async function fixture(t,overrides={}){const c=await tempConfig({mode:'full',enableUiAutomation:true,enableCredentialBroker:true,allowCoordinateClicks:true,...overrides});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));return c;}
const target={expectedApp:'powershell.exe',expectedWindow:'Personal Commands - Control - This Windows PC'};
test('authorized Reconnect and ordinary input use the same UI policy as every other application',async t=>{
 const c=await fixture(t);
 for(const expectedApp of ['powershell.exe','Personal Commands Control','Personal Commands','Personal Commands Owner'])for(const [toolName,args]of [
  ['ui.click_element',{name:'Reconnect'}],['ui.click_element',{name:'Enable Full Control'}],['ui.key',{key:'Return'}],['ui.type',{text:'owned fixture'}],['ui.set_text',{name:'Field',text:'owned fixture'}],['ui.scroll',{direction:'down'}],['ui.menu_click',{menu:'Connection',item:'Reconnect'}],['app.quit',{}]
 ])await assert.doesNotReject(authorize(c,{toolName,capability:'ui',sideEffect:true},{...target,expectedApp,...args},{actorKind:'ai'}),toolName+' '+expectedApp);
 await assert.doesNotReject(authorize(c,{toolName:'ui.click_coordinates',capability:'ui',sideEffect:true,coordinate:true},{...target,x:10,y:10},{actorKind:'ai'}));
 await assert.doesNotReject(authorize(c,{toolName:'credential.fill_keychain',capability:'credential',sideEffect:true},{...target,service:'synthetic-fixture',kind:'generic'},{actorKind:'ai'}));
});
test('authenticated runtime dispatch reaches the existing UI provider without a second owner-consent barrier',async t=>{
 let calls=0,actor,providerMode;const c=await tempConfig({mode:'full',enableUiAutomation:true,platform:'win32',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true,controlBasis:'local_user_consent'});
 await fs.writeFile(controlFile(c.stateDir),JSON.stringify({version:1,mode:'full',noticeVersion:CONTROL_NOTICE_VERSION,confirmedOnDevice:true,updatedAt:new Date().toISOString()}),{mode:0o600});
 const cloud=windowsCloudRuntime(c,{deviceToken:'synthetic-control-device-token',capabilityProviders:[{tool:'ui.click_element',platform:'win32',inputProperties:{expectedWindow:{type:'string'}},execute:async(args,context)=>{actor=context.actorKind;providerMode=context.effectiveConfig.mode;return {invoked:true,fixture:true,calls:++calls};}}]});await cloud.agent.init();t.after(async()=>{await cloud.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const result=await cloud.call('ui.click_element',{...target,name:'Reconnect',operationId:'authorized-reconnect-fixture-001'},{clientId:'hub-'+'a'.repeat(64)});
 assert.equal(result.invoked,true);assert.equal(calls,1);assert.equal(actor,'ai');assert.equal(providerMode,'full');
 cloud.registry.revoke('hub-'+'a'.repeat(64));await assert.rejects(cloud.call('ui.click_element',{...target,name:'Reconnect',operationId:'revoked-reconnect-fixture-002'},{clientId:'hub-'+'a'.repeat(64)}),{code:'CLIENT_REVOKED'});assert.equal(calls,1);
});
test('control app input does not bypass the existing Restricted mode, disabled capability, Stop or privacy state',async t=>{
 const c=await fixture(t),meta={toolName:'ui.click_element',capability:'ui',sideEffect:true},args={...target,name:'Reconnect'};
 await assert.rejects(authorize({...c,mode:'observe'},meta,args),{code:'MODE_READ_ONLY'});
 await assert.doesNotReject(authorize({...c,mode:'developer'},meta,args));
 await assert.rejects(authorize({...c,mode:'developer'},meta,{...args,name:'Approve external change'}),{code:'FULL_MODE_REQUIRED'});
 await assert.rejects(authorize({...c,enableUiAutomation:false},meta,args),{code:'CAPABILITY_DISABLED'});
 await fs.writeFile(c.killSwitchFile,'owned explicit Stop');await assert.rejects(authorize(c,meta,args),{code:'KILL_SWITCH_ACTIVE'});await fs.rm(c.killSwitchFile);
 await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'owned private state');await assert.rejects(authorize(c,meta,args),{code:'PRIVATE_HUMAN_ACTIVE'});
});
