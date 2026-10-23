import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createSystemDialogTools,verifyDialogBuild} from '../src/tools/system-dialogs.mjs';
import {tempConfig} from './helpers.mjs';
import {AgentRuntime} from '../src/runtime.mjs';

test('dialog cancellation passes only the exact inspected identity and existing stop/privacy markers',async()=>{
 const c=await tempConfig();try{
  const calls=[],tools=createSystemDialogTools(c,{platform:'darwin',invoke:async a=>{calls.push(a);return {status:'dismissed',dismissalVerified:true,authenticationGranted:false};}});
  const args={expectedPid:53790,expectedWindowNumber:19150,dialogId:'a'.repeat(64),action:'approve',password:'synthetic-not-forwarded',operationId:'fixture-cancel'};
  const r=await tools.cancel(args);assert.equal(r.dismissalVerified,true);
  assert.deepEqual(calls,[{action:'cancel',expectedPid:53790,expectedWindowNumber:19150,dialogId:'a'.repeat(64),killSwitchFile:c.killSwitchFile,privateHumanFile:path.join(c.stateDir,'PRIVATE_HUMAN')}]);
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('invalid targets and unsupported platforms never invoke native input',async()=>{
 const c=await tempConfig();try{
  let calls=0;const options={platform:'darwin',invoke:async()=>{calls++;}},tools=createSystemDialogTools(c,options);
  for(const args of [{},{expectedPid:1,expectedWindowNumber:2,dialogId:'a'.repeat(64)},{expectedPid:44,expectedWindowNumber:-1,dialogId:'a'.repeat(64)},{expectedPid:44,expectedWindowNumber:2,dialogId:'not-a-receipt'}])await assert.rejects(tools.cancel(args),{code:'INVALID_ARGUMENT'});
  await assert.rejects(createSystemDialogTools(c,{...options,platform:'win32'}).status(),{code:'PLATFORM_PROVIDER_NOT_IMPLEMENTED'});assert.equal(calls,0);
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('accepted events without disappearance remain unverified and native refusal stays explicit',async()=>{
 const c=await tempConfig();try{
  const args={expectedPid:44,expectedWindowNumber:2,dialogId:'a'.repeat(64)};
  const invoke=async()=>({status:'unverified',dismissalVerified:false,authenticationGranted:false,retryAutomatically:false});
  assert.equal((await createSystemDialogTools(c,{platform:'darwin',invoke}).cancel(args)).dismissalVerified,false);
  await assert.rejects(createSystemDialogTools(c,{platform:'darwin',invoke:async()=>({status:'dismissed',dismissalVerified:false,authenticationGranted:false})}).cancel(args),{code:'SYSTEM_DIALOG_RESULT_INVALID'});
  await assert.rejects(createSystemDialogTools(c,{platform:'darwin',invoke:async()=>{throw Object.assign(Error('not exposed'),{code:'SYSTEM_DIALOG_CANCEL_UNAVAILABLE'});}}).cancel(args),{code:'SYSTEM_DIALOG_CANCEL_UNAVAILABLE'});
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('separate helper consistency refuses missing, changed source and changed binary',async()=>{
 const c=await tempConfig();try{
  await assert.rejects(verifyDialogBuild(c.__root),{code:'SYSTEM_DIALOG_BUILD_REQUIRED'});
  await fs.mkdir(path.join(c.__root,'native'));await fs.mkdir(path.join(c.__root,'bin'));
  await fs.writeFile(path.join(c.__root,'native/SystemDialogs.swift'),'fixture source');await fs.writeFile(path.join(c.__root,'bin/komlan-dialogs'),'fixture binary');
  const sha=x=>createHash('sha256').update(x).digest('hex');
  await fs.writeFile(path.join(c.__root,'bin/system-dialog-build.json'),JSON.stringify({sourceSha256:sha('fixture source'),binarySha256:sha('fixture binary')}));await verifyDialogBuild(c.__root);
  await fs.writeFile(path.join(c.__root,'native/SystemDialogs.swift'),'changed source');await assert.rejects(verifyDialogBuild(c.__root),{code:'SYSTEM_DIALOG_BUILD_REQUIRED'});
  await fs.writeFile(path.join(c.__root,'native/SystemDialogs.swift'),'fixture source');await fs.writeFile(path.join(c.__root,'bin/komlan-dialogs'),'changed binary');await assert.rejects(verifyDialogBuild(c.__root),{code:'SYSTEM_DIALOG_BUILD_REQUIRED'});
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});
test('new dialog actions use the normal runtime full-mode, privacy and stop checks',async()=>{
 const c=await tempConfig({mode:'full',platform:'darwin',enableUiAutomation:true});let effects=0;
 const r=new AgentRuntime(c,{capabilityProviders:[{tool:'ui.cancel_system_dialog',platform:'darwin',execute:async()=>{effects++;return {status:'dismissed'};}}]});
 try{await r.init();const args={expectedPid:44,expectedWindowNumber:2,dialogId:'a'.repeat(64),operationId:'fixture-dialog-one'};await r.call('ui.cancel_system_dialog',args);assert.equal(effects,1);
  await fs.writeFile(c.killSwitchFile,'stop');await assert.rejects(r.call('ui.cancel_system_dialog',{...args,operationId:'fixture-dialog-two'}),{code:'KILL_SWITCH_ACTIVE'});assert.equal(effects,1);
  await fs.rm(c.killSwitchFile);await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'private');await assert.rejects(r.call('ui.cancel_system_dialog',{...args,operationId:'fixture-dialog-three'}),e=>/^PRIVATE_HUMAN/.test(e.code));assert.equal(effects,1);
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
test('Restricted mode rejects cancellation and unsupported Windows dialog tools are not advertised as native',async()=>{
 const c=await tempConfig({mode:'developer',platform:'darwin',enableUiAutomation:true});let effects=0;
 const r=new AgentRuntime(c,{capabilityProviders:[{tool:'ui.cancel_system_dialog',platform:'darwin',execute:async()=>{effects++;return {};}}]});
 try{await r.init();await assert.rejects(r.call('ui.cancel_system_dialog',{expectedPid:44,expectedWindowNumber:2,dialogId:'a'.repeat(64),operationId:'fixture-restricted-dialog'}),{code:'FULL_MODE_REQUIRED'});assert.equal(effects,0);
  const win=new AgentRuntime({...c,platform:'win32'});assert.equal(win.listTools().find(t=>t.name==='ui.system_dialogs').availability.supported,false);await win.close();
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
