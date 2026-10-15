import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AgentRuntime } from '../src/runtime.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'komlan-agent-self-test-')));
const stateDir = path.join(root, '.state');
await fs.mkdir(stateDir, { recursive: true });
const config = {
  name: 'self-test', version: '0.4.0', accessScope: 'custom', mode: 'developer', allowedRoots: [root], protectedRoots: [stateDir],
  enableProcessExecution: true, enableHostShell: false, enableTerminalApp: false, enableScreenCapture: false, enableUiAutomation: false, enableClipboard: false, enableBrowserControl: false, enableFaceTime: false, enableDownloads: true, enableAppManagement: true, enableCredentialBroker: false, enableMailAutomation: true, enableAppleScript: false,
  allowGitPush: false, allowNetworkCommands: false, allowCoordinateClicks: false, allowFaceTimeCalls: false, allowAppUpdates: true, allowAppInstalls: true, allowUnsignedApps: false, allowMailSend: false, allowInsecureHttpDownloads: false, quarantineDownloads: true, allowCatastrophic: false,
  allowedExecutables: new Set(['node', 'git', 'npm', 'npx', 'rg']),
  maxReadBytes: 2*1024*1024, maxWriteBytes: 4*1024*1024, maxDownloadBytes: 8*1024*1024, maxToolOutputBytes: 2*1024*1024,
  processTimeoutMs: 10000, processSessionMaxLines: 5000, searchMaxFiles: 5000, searchMaxFileBytes: 1024*1024,
  stateDir, killSwitchFile: path.join(stateDir,'KILL_SWITCH'), auditLogFile: path.join(stateDir,'audit.jsonl'), idempotencyFile: path.join(stateDir,'idempotency.jsonl'), humanVerificationGuardFile: path.join(stateDir,'HUMAN_VERIFICATION_REQUIRED.json'), idempotencyTtlHours: 24
};
const runtime = await new AgentRuntime(config).init();
const target = path.join(root, 'self-test.txt');
await runtime.call('filesystem.write', { path: target, content: 'komlan-agent-ok', operationId: 'selftest-write-001' });
const read = await runtime.call('filesystem.read', { path: target });
if (!read.content.includes('komlan-agent-ok')) throw new Error('filesystem self-test failed');
const proc = await runtime.call('process.exec', { executable: 'node', args: ['-e', 'console.log("process-ok")'], cwd: root, operationId: 'selftest-proc-001' });
if (!proc.rendered.includes('process-ok')) throw new Error('process self-test failed');
console.log(JSON.stringify({ ok: true, root, tools: runtime.listTools().length, filesystem: true, process: true }, null, 2));
