import test from 'node:test';
import assert from 'node:assert/strict';
import {authorize} from '../src/policy.mjs';
import {buildRegistry} from '../src/registry.mjs';
import {ProcessManager} from '../src/process-manager.mjs';
import {tempConfig} from './helpers.mjs';

test('preparing an unsent FaceTime recipient is allowed under Full even when calls are disabled',async()=>{
 const c=await tempConfig({mode:'full',enableFaceTime:true,allowFaceTimeCalls:false});
 await authorize(c,{sideEffect:true,capability:'facetime',facetimeAction:'prepare'}, {target:'qa-fixture@example.invalid'});
 assert.equal(c.allowFaceTimeCalls,false);
});
test('preparation still respects FaceTime disabled and no-Full settings',async()=>{
 const restricted=await tempConfig({mode:'developer',enableFaceTime:true,allowFaceTimeCalls:false});
 await assert.rejects(authorize(restricted,{sideEffect:true,capability:'facetime',facetimeAction:'prepare'},{target:'a@example.invalid'}),
  e=>e.code==='FULL_MODE_REQUIRED');
 const disabled=await tempConfig({mode:'full',enableFaceTime:false,allowFaceTimeCalls:false});
 await assert.rejects(authorize(disabled,{sideEffect:true,capability:'facetime',facetimeAction:'prepare'},{target:'a@example.invalid'}),
  e=>e.code==='CAPABILITY_DISABLED');
});
test('placing or answering a FaceTime call still requires separate call authorization',async()=>{
 const c=await tempConfig({mode:'full',enableFaceTime:true,allowFaceTimeCalls:false});
 for(const action of ['confirm','answer','decline','end']){
   await assert.rejects(authorize(c,{sideEffect:true,capability:'facetime',facetimeAction:action},{target:'qa-fixture@example.invalid'}),
    e=>e.code==='EXTERNAL_COMMUNICATION_DISABLED');
 }
});
test('only fixed registry preparation metadata can identify the non-calling action',async()=>{
 const c=await tempConfig({mode:'full',enableFaceTime:true,allowFaceTimeCalls:false});
 const registry=buildRegistry(c,new ProcessManager(c));
 const prepare=registry.get('facetime.prepare_call');
 const confirm=registry.get('facetime.confirm_call');
 assert.equal(prepare.meta.facetimeAction,'prepare');
 assert.notEqual(confirm.meta.facetimeAction,'prepare');
});
