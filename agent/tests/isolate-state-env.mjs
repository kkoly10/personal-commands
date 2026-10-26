// Always preload this before the test runner, including child test workers.
// Managed terminal sessions inherit installed .env paths. AGENT_STATE_DIR alone
// does not override explicit KILL_SWITCH_FILE / AUDIT_LOG_FILE / IDEMPOTENCY_FILE.
// A test must never use those inherited owner paths as disposable fixtures.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';
// Disposable test workers also launch fixture-owned PowerShell directly. Keep
// this test-only environment compatible with that OS host; production Node
// children retain their inherited environment. Dedicated tests inject a dirty
// child environment explicitly, so this cannot substitute for runtime coverage.
if(process.platform==='win32'){
 const env=windowsPowerShellChildEnv(path.win32.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'));
 for(const key of Object.keys(process.env))if(!Object.hasOwn(env,key))delete process.env[key];
}
const state=fs.mkdtempSync(path.join(os.tmpdir(),'pc-suite-state-'));
fs.chmodSync(state,0o700);
process.env.AGENT_STATE_DIR=state;
for(const [key,name] of Object.entries({KILL_SWITCH_FILE:'KILL_SWITCH',AUDIT_LOG_FILE:'audit.jsonl',
  IDEMPOTENCY_FILE:'idempotency.jsonl',HUMAN_VERIFICATION_GUARD_FILE:'HUMAN_VERIFICATION_REQUIRED.json'})) {
  process.env[key]=path.join(state,name);
}
process.env.LOCAL_MCP_TOKEN='';
process.env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE='';
process.env.LOCAL_MCP_TOKEN_KEYCHAIN_ACCOUNT='';
// SIGKILL can leave this disposable temp directory; it cannot leave an owner stop.
process.once('exit',()=>fs.rmSync(state,{recursive:true,force:true}));
