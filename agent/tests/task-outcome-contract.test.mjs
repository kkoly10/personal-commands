import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {AgentRuntime} from '../src/runtime.mjs';import {tempConfig} from './helpers.mjs';
async function fixture(t){const c=await tempConfig({mode:'full'}),r=await new AgentRuntime(c).init();t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});return {c,r};}
test('CAP-09 a completed tool sequence states its actual verification scope',async t=>{const {r}=await fixture(t);const x=await r.runTask({operationId:'ack-only-owned',steps:[{tool:'system.info',args:{}}]});assert.equal(x.completionScope,'TOOL_STEPS');assert.equal(x.declaredOutcomeVerified,false);});
test('CAP-09 complete owned file outcome is verified from a fresh actual read',async t=>{
 const {c,r}=await fixture(t),file=path.join(c.__root,'result'),request={operationId:'owned-final-file',steps:[{tool:'filesystem.write',args:{path:file,content:'Cotonou 🧪'}}],completionChecks:[{tool:'filesystem.read',args:{path:file},expect:[{path:['content'],equals:'Cotonou 🧪'}]}]};
 const x=await r.runTask(request);assert.equal(x.declaredOutcomeVerified,true);assert.equal(x.verification.checks.length,1);const before=await fs.stat(file);await r.runTask(request);assert.equal((await fs.stat(file)).mtimeMs,before.mtimeMs);await fs.unlink(file);await assert.rejects(r.runTask(request),e=>['PATH_NOT_FOUND','ENOENT'].includes(e.code));assert.equal(await fs.stat(file).catch(()=>null),null);
});
test('CAP-09 wrong final data cannot complete and resume does not repeat the committed write',async t=>{
 const {c,r}=await fixture(t),file=path.join(c.__root,'result'),request={operationId:'owned-wrong-final',steps:[{tool:'filesystem.write',args:{path:file,content:'actual'}}],completionChecks:[{tool:'filesystem.read',args:{path:file},expect:[{path:['content'],equals:'wrong'}]}]};
 await assert.rejects(r.runTask(request),{code:'TASK_OUTCOME_UNVERIFIED'});const before=await fs.stat(file);await assert.rejects(r.resumeTask(request),{code:'TASK_OUTCOME_UNVERIFIED'});assert.equal((await fs.stat(file)).mtimeMs,before.mtimeMs);
});
test('CAP-09 a completion observer cannot sneak in a mutating tool',async t=>{
 const {c,r}=await fixture(t),file=path.join(c.__root,'must-not-exist');await assert.rejects(r.runTask({operationId:'owned-wrong-observer',steps:[{tool:'system.info',args:{}}],completionChecks:[{tool:'filesystem.write',args:{path:file,content:'bad'},expect:[{path:['atomic'],equals:true}]}]}),{code:'TASK_OBSERVER_MUST_BE_READ_ONLY'});assert.equal(await fs.stat(file).catch(()=>null),null);
});
