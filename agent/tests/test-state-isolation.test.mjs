import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));

test('entire consent suite survives installed-style inherited owner paths without touching them',async t=>{
  const owner=await fs.mkdtemp(path.join(os.tmpdir(),'pc-fake-owner-'));
  t.after(()=>fs.rm(owner,{recursive:true,force:true}));
  const names={KILL_SWITCH_FILE:'KILL_SWITCH',AUDIT_LOG_FILE:'audit.jsonl',IDEMPOTENCY_FILE:'idempotency.jsonl',HUMAN_VERIFICATION_GUARD_FILE:'HUMAN_VERIFICATION_REQUIRED.json'};
  const env={...process.env,AGENT_STATE_DIR:owner,LOCAL_MCP_TOKEN:'dummy-not-a-real-token',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'must-not-be-read'};
  delete env.NODE_TEST_CONTEXT;
  for(const [key,name] of Object.entries(names)) {
    env[key]=path.join(owner,name);await fs.writeFile(env[key],'owner-sentinel-'+name,{mode:0o600});
  }
  const before=await Promise.all(Object.values(names).map(async n=>({n,bytes:await fs.readFile(path.join(owner,n)),stat:await fs.stat(path.join(owner,n))})));
  const {stdout}=await run(process.execPath,['--import','./tests/isolate-state-env.mjs','--test','tests/simple-full-control.test.mjs'],{cwd:root,env,timeout:30000,maxBuffer:1024*1024});
  assert.match(stdout,/(?:#|ℹ) fail 0/);
  for(const b of before) {
    assert.deepEqual(await fs.readFile(path.join(owner,b.n)),b.bytes,b.n);
    const after=await fs.stat(path.join(owner,b.n));
    assert.equal(after.ino,b.stat.ino,b.n);assert.equal(after.mtimeMs,b.stat.mtimeMs,b.n);
  }
});
