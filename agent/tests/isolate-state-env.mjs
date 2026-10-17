// Always preload this before the test runner, including child test workers.
// Managed terminal sessions inherit installed .env paths. AGENT_STATE_DIR alone
// does not override explicit KILL_SWITCH_FILE / AUDIT_LOG_FILE / IDEMPOTENCY_FILE.
// A test must never use those inherited owner paths as disposable fixtures.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
