import { spawn } from 'node:child_process';
import { AgentError, PolicyError } from '../errors.mjs';

async function execFile(executable, args, { input = null, timeoutMs = 15000, allowFailure = false } = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, args, { shell: false, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    if (input != null) child.stdin.end(input);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => { clearTimeout(timer); if (code === 0 || allowFailure) resolve({ stdout, stderr, code }); else reject(new AgentError(stderr.trim() || `command exited ${code}`, 'CREDENTIAL_COMMAND_FAILED')); });
  });
}
function q(v) { return String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
async function osa(script) { return (await execFile('/usr/bin/osascript', ['-e', script])).stdout.trim(); }

async function frontmost() {
  const out = await osa('tell application "System Events"\nset p to first application process whose frontmost is true\nset a to name of p\nset w to ""\ntry\nset w to name of front window of p\nend try\nreturn a & "|||" & w\nend tell');
  const [app, window = ''] = out.split('|||'); return { app, window };
}

async function browserOrigin(app) {
  let raw = '';
  if (app === 'Safari') raw = await osa('tell application "Safari" to return URL of front document');
  else if (['Google Chrome','Chromium','Brave Browser','Microsoft Edge'].includes(app)) raw = await osa(`tell application "${q(app)}" to return URL of active tab of front window`);
  else return null;
  try { return new URL(raw).origin; } catch { return null; }
}

export function createCredentialTools(config) {
  function requireMac() { if (process.platform !== 'darwin') throw new AgentError('Credential broker currently requires macOS Keychain.', 'MACOS_REQUIRED'); }

  async function fillKeychain(args) {
    requireMac();
    const current = await frontmost();
    if (current.app !== args.expectedApp) throw new PolicyError(`Frontmost app is ${current.app}; expected ${args.expectedApp}.`, 'TARGET_MISMATCH', current);
    if (args.expectedWindow && !current.window.includes(args.expectedWindow)) throw new PolicyError(`Frontmost window is "${current.window}"; expected it to include "${args.expectedWindow}".`, 'TARGET_MISMATCH', current);
    if (args.expectedOrigin) {
      const actual = await browserOrigin(current.app);
      const expected = new URL(String(args.expectedOrigin)).origin;
      if (actual !== expected) throw new PolicyError(`Browser origin is ${actual}; expected ${expected}. Secret was not retrieved.`, 'ORIGIN_MISMATCH', { actual, expected });
    }

    const account = String(args.account ?? '');
    let cmd;
    if (args.kind === 'internet') {
      if (!args.server) throw new AgentError('server is required for kind=internet.', 'INVALID_ARGUMENT');
      cmd = ['find-internet-password', '-w', '-s', String(args.server), ...(account ? ['-a', account] : [])];
    } else {
      if (!args.service) throw new AgentError('service is required for kind=generic.', 'INVALID_ARGUMENT');
      cmd = ['find-generic-password', '-w', '-s', String(args.service), ...(account ? ['-a', account] : [])];
    }
    const secretResult = await execFile('/usr/bin/security', cmd, { timeoutMs: 10000 });
    const secret = secretResult.stdout.replace(/\r?\n$/, '');
    if (!secret) throw new AgentError('Keychain item exists but returned an empty secret.', 'CREDENTIAL_EMPTY');

    // Re-check the target after retrieving the secret, immediately before paste.
    const recheck = await frontmost();
    if (recheck.app !== args.expectedApp || (args.expectedWindow && !recheck.window.includes(args.expectedWindow))) throw new PolicyError('Target changed while retrieving the secret. Paste cancelled.', 'TARGET_CHANGED', recheck);
    if (args.expectedOrigin) {
      const actual = await browserOrigin(recheck.app); const expected = new URL(String(args.expectedOrigin)).origin;
      if (actual !== expected) throw new PolicyError('Browser origin changed while retrieving the secret. Paste cancelled.', 'ORIGIN_CHANGED');
    }

    const oldClipboard = await execFile('/usr/bin/pbpaste', [], { allowFailure: true });
    try {
      await execFile('/usr/bin/pbcopy', [], { input: secret });
      await osa('tell application "System Events" to keystroke "v" using {command down}');
    } finally {
      await execFile('/usr/bin/pbcopy', [], { input: oldClipboard.stdout ?? '' }).catch(() => {});
    }
    return { filled: true, expectedApp: args.expectedApp, expectedOrigin: args.expectedOrigin ?? null, chars: secret.length, clipboardRestored: true };
  }

  return { fillKeychain };
}
