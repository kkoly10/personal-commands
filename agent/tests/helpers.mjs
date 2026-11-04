import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function tempConfig(overrides = {}) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'komlan-agent-test-')));
  const stateDir = path.join(root, '.state');
  await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
  return {
    name: 'test-agent', version: '0.4.0', hostname: 'test', platform: process.platform, arch: process.arch,
    accessScope: 'custom', mode: 'developer', allowedRoots: [await fs.realpath(root)], protectedRoots: [stateDir],
    enableProcessExecution: true, enableHostShell: false, enableTerminalApp: false, enableScreenCapture: false, enableUiAutomation: false, enableClipboard: false, enableBrowserControl: false, enableFaceTime: false, enableDownloads: true, enableAppManagement: true, enableCredentialBroker: false, enableMailAutomation: true, enableAppleScript: false,
    allowGitPush: false, allowNetworkCommands: false, allowCoordinateClicks: false, allowFaceTimeCalls: false, allowAppUpdates: true, allowAppInstalls: true, allowUnsignedApps: false, allowMailSend: false, allowInsecureHttpDownloads: false, quarantineDownloads: true, allowCatastrophic: false,
    allowedExecutables: new Set(['git', 'node', 'npm', 'npx', 'rg']),
    maxReadBytes: 2 * 1024 * 1024, maxWriteBytes: 4 * 1024 * 1024, maxDownloadBytes: 8 * 1024 * 1024, maxToolOutputBytes: 2 * 1024 * 1024,
    processTimeoutMs: 10000, processSessionMaxLines: 5000, searchMaxFiles: 5000, searchMaxFileBytes: 1024 * 1024,
    stateDir, killSwitchFile: path.join(stateDir, 'KILL_SWITCH'), auditLogFile: path.join(stateDir, 'audit.jsonl'), idempotencyFile: path.join(stateDir, 'idempotency.jsonl'), humanVerificationGuardFile: path.join(stateDir, 'HUMAN_VERIFICATION_REQUIRED.json'), idempotencyTtlHours: 24,
    mcpHost: '127.0.0.1', mcpPort: 8790, localMcpToken: '',
    ...overrides,
    __root: root
  };
}

// Windows directory junctions exercise real reparse-point aliases without
// requiring Developer Mode or an elevated symlink privilege.
export async function directoryAlias(target, link) {
  return fs.symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}
