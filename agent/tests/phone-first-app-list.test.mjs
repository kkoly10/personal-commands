import test from 'node:test';
import assert from 'node:assert/strict';
import {createMacTools} from '../src/tools/mac.mjs';

test('phone app inventory uses native NSWorkspace without Apple Events',async()=>{
  if(process.platform!=='darwin')return;
  const mac=createMacTools({});
  const result=await mac.appList();
  assert.equal(result.provider,'NSWorkspace');
  assert.ok(Array.isArray(result.apps));
  // Headless macOS CI may have no foreground-capable applications.
  assert.ok(result.apps.every(x=>typeof x==='string'&&x.trim().length>0));
  assert.deepEqual([...result.apps].sort(),result.apps);
});

test('Control GUI is not required for native phone app inventory',async()=>{
  if(process.platform!=='darwin')return;
  const mac=createMacTools({});
  // No activation of the local Control panel or permission-selection UI.
  const result=await mac.appList();
  assert.equal(result.provider,'NSWorkspace');
  assert.ok(Array.isArray(result.apps));
});
