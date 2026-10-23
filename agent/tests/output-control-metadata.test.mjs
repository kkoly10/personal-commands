import test from 'node:test';import assert from 'node:assert/strict';import {publicOutput,publicToolOutput} from '../src/output-boundary.mjs';
import fs from 'node:fs/promises';import {AgentRuntime} from '../src/runtime.mjs';import {tempConfig} from './helpers.mjs';
test('snapshot exposes only typed secure-input metadata without changing its native input',()=>{
 const input={elements:[{name:'plain',password:false},{name:'[password control]',password:true}]};
 const r=publicToolOutput('ui.snapshot',input);assert.deepEqual(r,{elements:[{name:'plain',secureInput:false},{name:'[password control]',secureInput:true}]});
 assert.equal(input.elements[0].password,false);assert.equal(input.elements[1].password,true);
});
test('generic secret fields remain masked for every type, including boolean flags',()=>{
 for(const password of ['owned-secret-password',123456789,['owned-secret-password'],{value:'owned-secret-password'},null,true,false])assert.equal(publicOutput({password}).password,'[REDACTED]');
 const r=publicOutput({token:123456789,secret:true,authorization:false,PASSWORD:true});assert.deepEqual(r,{token:'[REDACTED]',secret:'[REDACTED]',authorization:'[REDACTED]',PASSWORD:'[REDACTED]'});
});
test('snapshot projection is tool-specific and never turns malformed or forged metadata into a safe flag',()=>{
 assert.equal(publicToolOutput('process.read',{elements:[{password:false}]}).elements[0].password,'[REDACTED]');
 const r=publicToolOutput('ui.snapshot',{elements:[{password:'owned-secret-password',secureInput:false},{password:false,secureInput:true},{password:true,secureInput:false},{secureInput:false},null,[]]});
 assert.deepEqual(r.elements,[{}, {secureInput:false},{secureInput:true},{},null,[]]);assert.equal(JSON.stringify(r).includes('owned-secret-password'),false);
});
test('runtime projects native control metadata after the provider and keeps secret values masked',async t=>{
 const c=await tempConfig({platform:'win32',enableUiAutomation:true});const runtime=await new AgentRuntime(c,{capabilityProviders:[{tool:'ui.snapshot',platform:'win32',execute:async()=>({elements:[{name:'plain',password:false},{name:'[password control]',password:true}],token:'owned-hidden-token'})}]}).init();
 t.after(async()=>{await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const r=await runtime.call('ui.snapshot',{});assert.deepEqual(r.elements,[{name:'plain',secureInput:false},{name:'[password control]',secureInput:true}]);assert.equal(r.token,'[REDACTED]');
});
