import test from 'node:test';
import assert from 'node:assert/strict';
import {testArguments,orderedTestFiles} from '../scripts/run-tests.mjs';
test('Windows complete suite preserves isolation and serializes the physical foreground desktop',()=>{
 const files=['tests/a.test.mjs','tests/b.test.mjs'],v=testArguments('win32',files);
 assert.deepEqual(v,['--import','./tests/isolate-state-env.mjs','--test','--test-concurrency=1',...files]);
});
test('Windows foreground checks run first without losing, duplicating or changing any selected test',()=>{
 const files=['tests/a.test.mjs','tests/windows-utilities.test.mjs','tests/b.test.mjs','tests/windows-owner-control-native.test.mjs'];
 assert.deepEqual(orderedTestFiles('win32',files),[files[1],files[3],files[0],files[2]]);
 assert.deepEqual([...orderedTestFiles('win32',files)].sort(),[...files].sort());
 for(const platform of ['darwin','linux'])assert.deepEqual(orderedTestFiles(platform,files),files);
 assert.deepEqual(files,['tests/a.test.mjs','tests/windows-utilities.test.mjs','tests/b.test.mjs','tests/windows-owner-control-native.test.mjs']);
});
test('Mac and Linux complete suites retain every file within the managed process-tree budget',()=>{
 for(const platform of ['darwin','linux']){
  const files=['tests/a.test.mjs','tests/b.test.mjs'];
  assert.deepEqual(testArguments(platform,files),['--import','./tests/isolate-state-env.mjs','--test','--test-concurrency=1',...files]);
 }
});
