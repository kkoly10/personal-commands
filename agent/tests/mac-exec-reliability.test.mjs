import test from 'node:test';
import assert from 'node:assert/strict';
import {macExecFile} from '../src/tools/mac-exec.mjs';

test('native command returns bounded normal output and preserves the caller status',async()=>{
  const result=await macExecFile(process.execPath,['-e',"process.stdout.write('native-ok')"],{timeoutMs:2500});
  assert.equal(result.stdout,'native-ok');
  assert.equal(result.code,0);
  assert.equal(result.stderr,'');
});

test('native command timeout terminates an unresponsive helper and returns a specific reason',async()=>{
  const start=Date.now();
  await assert.rejects(macExecFile(process.execPath,
    ['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],
    {timeoutMs:400,graceMs:175}),
  e=>e.code==='MAC_COMMAND_TIMEOUT');
  assert.ok(Date.now()-start<3000,'must settle rather than hanging indefinitely');
});

test('huge subprocess output is bounded instead of accumulating in agent memory',async()=>{
  await assert.rejects(macExecFile(process.execPath,['-e',"process.stdout.write('x'.repeat(100000))"],
    {timeoutMs:2200,maxOutputBytes:2048,graceMs:150}),
    e=>e.code==='MAC_COMMAND_OUTPUT_LIMIT');
});

test('nonzero app helper exit returns MAC_COMMAND_FAILED, not a false success',async()=>{
  await assert.rejects(macExecFile(process.execPath,['-e',"console.error('bad-tool');process.exit(7)"],
    {timeoutMs:2000}),e=>e.code==='MAC_COMMAND_FAILED'&&e.details.code===7);
});

test('stdin rejection from a process that exits early never crashes the agent',async()=>{
  const result=await macExecFile(process.execPath,['-e',"process.exit(0)"],{
    input:'a'.repeat(10000),timeoutMs:2000});
  assert.equal(result.code,0);
});
