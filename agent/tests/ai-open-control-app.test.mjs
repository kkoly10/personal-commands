import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
 CONTROL_APP_NAME,isPersonalControlAppName,targetsOwnerPermissionUI,
 isOwnerControlNavigation,installedControlBundle,exactControlLaunchPath
} from '../src/authorization/control-app-launch.mjs';
import {authorize} from '../src/policy.mjs';
import {assertAllowedPath} from '../src/path-policy.mjs';
import {tempConfig,directoryAlias} from './helpers.mjs';

async function fixture(t){
 const c=await tempConfig({mode:'developer',enableUiAutomation:true,enableCredentialBroker:true});
 t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));
 return c;
}
function meta(name,{sideEffect=true,capability='ui',allowWithoutTarget=true}={}){
 return {toolName:name,sideEffect,capability,allowWithoutTarget};
}

test('the requested Personal Commands app is a known target, not an accidental substring match',()=>{
 for(const name of ['Personal Commands','Personal Commands.app',
  'Personal Commands Control','Personal Commands Control.app','com.personalcommands.control']){
  assert.equal(isPersonalControlAppName(name),true,name);
 }
 for(const name of ['Personal Commands Fake','Personal Commands Owner',
  'My Personal Commands Control Helper','Apple Passwords','Control']){
  assert.equal(isPersonalControlAppName(name),false,name);
 }
 assert.equal(CONTROL_APP_NAME,'Personal Commands Control');
 assert.equal(targetsOwnerPermissionUI({expectedWindow:'Personal Commands — Control'}),true);
 assert.equal(targetsOwnerPermissionUI({expectedApp:'Personal Commands Control'}),true);
});

test('an AI can launch, focus, and read-only inspect the settings window',async t=>{
 const c=await fixture(t);
 await assert.doesNotReject(authorize(c,meta('app.open'),{app:'Personal Commands Control'}));
 await assert.doesNotReject(authorize(c,meta('app.open'),{app:'Personal Commands'}));
 await assert.doesNotReject(authorize(c,meta('app.open_path'),{
  path:path.join(os.homedir(),'Desktop/Personal Commands.app')
 }));
 await assert.doesNotReject(authorize(c,meta('ui.focus_app'),{app:'Personal Commands Control'}));
 await assert.doesNotReject(authorize(c,meta('ui.snapshot',{sideEffect:false}),{
  expectedApp:'Personal Commands Control'
 }));
 assert.equal(isOwnerControlNavigation('app.open',meta('app.open')),true);
});

test('an AI cannot select Full Control or manipulate settings even after opening',async t=>{
 const c=await fixture(t);
 const operations=[
  ['ui.click_element',{expectedApp:'Personal Commands Control',name:'Enable Full Control'}],
  ['ui.click_element',{expectedApp:'Personal Commands Control',name:'Restricted'}],
  ['ui.menu_click',{expectedApp:'Personal Commands Control',menu:'Personal Commands',item:'Enable Full Control'}],
  ['ui.key',{expectedApp:'Personal Commands Control',key:'return'}],
  ['ui.type_text',{expectedApp:'Personal Commands Control',text:'approve'}],
  ['ui.set_text',{expectedApp:'Personal Commands Control',name:'Owner',text:'approve'}]
 ];
 for(const [name,args] of operations){
  await assert.rejects(authorize(c,meta(name,{sideEffect:true}),args),
   e=>e.code==='LOCAL_OWNER_CONSENT_REQUIRED',name);
 }
 await assert.rejects(authorize(c,
  meta('credential.fill_keychain',{capability:'credential'}),
  {expectedApp:'Personal Commands Control',expectedOrigin:'https://example.invalid'}),
  e=>e.code==='LOCAL_OWNER_CONSENT_REQUIRED');
});

test('Private Human and emergency stop still prevent app launch when active',async t=>{
 const c=await fixture(t);
 await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'on');
 await assert.rejects(authorize(c,meta('app.open'),{app:'Personal Commands Control'}),
  e=>e.code==='PRIVATE_HUMAN_ACTIVE');
 await fs.rm(path.join(c.stateDir,'PRIVATE_HUMAN'));
 await fs.writeFile(c.killSwitchFile,'on');
 await assert.rejects(authorize(c,meta('app.open'),{app:'Personal Commands Control'}),
  e=>e.code==='KILL_SWITCH_ACTIVE');
});

test('installed control launch uses exact versioned release, not an arbitrary app path',async t=>{
 const sandbox=await fs.mkdtemp(path.join(os.tmpdir(),'pc-control-launch-'));
 t.after(()=>fs.rm(sandbox,{recursive:true,force:true}));
 const commit='b'.repeat(40);
 const root=path.join(sandbox,'PersonalCommandsReleases','releases',commit);
 const bundle=path.join(root,'bin/Personal Commands Control.app');
 await fs.mkdir(path.join(bundle,'Contents/MacOS'),{recursive:true});
 await fs.writeFile(path.join(bundle,'Contents/MacOS/PersonalCommandsControl'),'fixture');
 const c={release:{sourceCommit:commit}};
 let calls=0;
 const check=async r=>{calls++;return r===root;};
 assert.equal(await installedControlBundle(c,{agentRoot:root,buildVerifier:check}),bundle);
 assert.equal(calls,1);
 assert.equal(await installedControlBundle({release:{sourceCommit:'a'.repeat(40)}},{
  agentRoot:root,buildVerifier:check}),null);
 assert.equal(await installedControlBundle({release:{sourceCommit:commit}},{
  agentRoot:path.join(sandbox,'WrongParent',commit),buildVerifier:check}),null);
 const desktop=path.join(sandbox,'Desktop');
 await fs.mkdir(desktop);
 const shortcut=path.join(desktop,'Personal Commands.app');
 await directoryAlias(bundle,shortcut);
 assert.equal(await exactControlLaunchPath(shortcut,bundle,{desktop}),true);
 assert.equal(await exactControlLaunchPath(bundle,bundle,{desktop}),true);
 assert.equal(await exactControlLaunchPath(path.join(root,'.env'),bundle,{desktop}),false);
 const wrong=path.join(desktop,'Other.app');
 await directoryAlias(bundle,wrong);
 assert.equal(await exactControlLaunchPath(wrong,bundle,{desktop}),false);
 await fs.rm(shortcut);
 await directoryAlias(root,shortcut);
 assert.equal(await exactControlLaunchPath(shortcut,bundle,{desktop}),false);
});

test('a safe launch exception never grants general filesystem access to release files',async t=>{
 const c=await fixture(t);
 const protectedRoot=path.join(c.__root,'managed-release');
 await fs.mkdir(protectedRoot);
 await fs.writeFile(path.join(protectedRoot,'.env'),'synthetic fake secret');
 c.protectedRoots=[c.stateDir,protectedRoot];
 await assert.rejects(assertAllowedPath(path.join(protectedRoot,'.env'),c,{mustExist:true}),
  e=>e.code==='PATH_PROTECTED');
});

test('unrelated app launch retains ordinary policy behavior',async t=>{
 const c=await fixture(t);
 await assert.doesNotReject(authorize(c,meta('app.open'),{app:'Google Chrome'}));
 await assert.doesNotReject(authorize(c,meta('app.open'),{app:'Safari'}));
});
