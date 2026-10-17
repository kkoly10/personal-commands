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

test('bounded helper can report expected nonzero exits without treating them as successful commands', async()=>{
  const output=await macExecFile(process.execPath,['-e',"console.error('missing fixture');process.exit(7)"],{
    allowFailure:true,timeoutMs:2000
  });
  assert.equal(output.code,7);
  assert.match(output.stderr,/missing fixture/);
});

test('bounded helper passes only explicit environment variables to its child', async()=>{
  const output=await macExecFile(process.execPath,['-e',"console.log(process.env.PC_QA_RUNNER_FLAG??'missing')"],{
    timeoutMs:2000,
    env:{...process.env,PC_QA_RUNNER_FLAG:'owner-test-only'}
  });
  assert.equal(output.stdout.trim(),'owner-test-only');
});

test('system and app-management readers still operate using bounded process runner', async()=>{
  if(process.platform!=='darwin')return;
  const {createExtendedSystemTools}=await import('../src/tools/system-extended.mjs');
  const {createAppManagementTools}=await import('../src/tools/app-management.mjs');
  const sys=createExtendedSystemTools({});
  const b=await sys.battery();
  assert.equal(typeof b.raw,'string');
  const v=await sys.volume();
  assert.match(v.raw,/output volume:/);
  const apps=await createAppManagementTools({}).inventory({limit:6});
  assert.ok(apps.count>0);
  assert.ok(apps.apps.length<=6);
});
