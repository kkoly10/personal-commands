import test from 'node:test';
import assert from 'node:assert/strict';
import {testArguments} from '../scripts/run-tests.mjs';
test('Windows complete suite preserves isolation and serializes the physical foreground desktop',()=>{
 const files=['tests/a.test.mjs','tests/b.test.mjs'],v=testArguments('win32',files);
 assert.deepEqual(v,['--import','./tests/isolate-state-env.mjs','--test','--test-concurrency=1',...files]);
});
test('Mac and Linux complete suites retain every file within the managed process-tree budget',()=>{
 for(const platform of ['darwin','linux']){
  const files=['tests/a.test.mjs','tests/b.test.mjs'];
  assert.deepEqual(testArguments(platform,files),['--import','./tests/isolate-state-env.mjs','--test','--test-concurrency=1',...files]);
 }
});
