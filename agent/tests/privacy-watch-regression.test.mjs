import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tempConfig} from './helpers.mjs';
import {PrivacyState} from '../src/privacy-state.mjs';

test('filename-less watcher event without state change does not falsely suppress an AI result',async()=>{
 const c=await tempConfig();const state=new PrivacyState(c).init();
 try {
  const token=state.begin('filesystem.read');
  state.onWatchEvent(null);
  state.onWatchEvent(undefined);
  assert.equal(state.generation,token.generation);
  assert.doesNotThrow(()=>state.assertCurrent(token));
  const unrelated=path.join(c.stateDir,'audit-unrelated.tmp');
  await fs.writeFile(unrelated,'not a privacy event');
  state.onWatchEvent(null);
  assert.doesNotThrow(()=>state.assertCurrent(token));
 }finally{state.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('real privacy activation fences an in-flight result even when filename is missing',async()=>{
 const c=await tempConfig();const state=new PrivacyState(c).init();
 try {
  const token=state.begin('filesystem.read');
  await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'private');
  state.onWatchEvent(null);
  assert.equal(state.snapshot().privateHuman,true);
  assert.throws(()=>state.assertCurrent(token),e=>e.code==='PRIVATE_HUMAN_TRANSITION');
 }finally{state.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('duplicate named marker notifications without a real state change do not block work',async()=>{
 const c=await tempConfig();const state=new PrivacyState(c).init();
 try {
  const token=state.begin('filesystem.read');
  state.onWatchEvent('PRIVATE_HUMAN');
  state.onWatchEvent('KILL_SWITCH');
  assert.equal(state.snapshot().privateHuman,false);
  assert.doesNotThrow(()=>state.assertCurrent(token));
 }finally{state.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('a real named marker change still blocks an in-flight result',async()=>{
 const c=await tempConfig();const state=new PrivacyState(c).init();
 try {
  const token=state.begin('filesystem.read');
  await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'private');
  state.onWatchEvent('PRIVATE_HUMAN');
  assert.equal(state.snapshot().privateHuman,true);
  assert.throws(()=>state.assertCurrent(token),e=>e.code==='PRIVATE_HUMAN_TRANSITION');
 }finally{state.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('known unrelated audit and task filenames do not introduce a privacy transition',async()=>{
 const c=await tempConfig();const state=new PrivacyState(c).init();
 try {
  const token=state.begin('filesystem.read');
  state.onWatchEvent('audit.jsonl');
  state.onWatchEvent('idempotency.jsonl');
  state.onWatchEvent('task-journal.jsonl');
  assert.doesNotThrow(()=>state.assertCurrent(token));
 }finally{state.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
