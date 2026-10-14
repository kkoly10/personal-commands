import { spawn } from 'node:child_process';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';

function appleQuote(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function shellQuote(value) {
  const s = String(value ?? '');
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

async function execFile(executable, args, { timeoutMs = 15000 } = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr, code, signal });
      else reject(new AgentError(stderr.trim() || `${executable} exited with ${code}`, 'TERMINAL_COMMAND_FAILED', { executable, code, signal }));
    });
  });
}

export function createTerminalTools(config, processManager) {
  function requireMac() {
    if (process.platform !== 'darwin') throw new AgentError('Visible Terminal.app control currently requires macOS.', 'MACOS_REQUIRED');
  }

  async function normalizeCwd(cwd) {
    return cwd ? await assertAllowedPath(cwd, config, { mustExist: true }) : config.allowedRoots[0];
  }

  return {
    async exec(args) {
      const cwd = await normalizeCwd(args.cwd);
      const command = String(args.command ?? '').trim();
      if (!command) throw new AgentError('command is required.', 'INVALID_ARGUMENT');
      return await processManager.exec({ executable: '/bin/zsh', args: ['-lc', command], cwd, timeoutMs: args.timeoutMs ?? config.processTimeoutMs });
    },

    async start(args) {
      const cwd = await normalizeCwd(args.cwd);
      return processManager.start({ executable: '/bin/zsh', args: ['-l'], cwd, interactive: true });
    },

    async read(args) {
      return processManager.read(String(args.sessionId), { offset: Number(args.offset ?? -100), limit: Number(args.limit ?? 200) });
    },

    async input(args) {
      return processManager.input(String(args.sessionId), String(args.text ?? ''), { appendNewline: args.appendNewline !== false });
    },

    async terminate(args) {
      return processManager.terminate(String(args.sessionId), String(args.signal ?? 'SIGTERM'));
    },

    async list() {
      return { sessions: processManager.list() };
    },

    async appRun(args) {
      requireMac();
      const cwd = await normalizeCwd(args.cwd);
      const command = String(args.command ?? '').trim();
      if (!command) throw new AgentError('command is required.', 'INVALID_ARGUMENT');
      const visibleCommand = `cd ${shellQuote(cwd)} && ${command}`;
      const script = `tell application "Terminal"\nactivate\ndo script "${appleQuote(visibleCommand)}"\nend tell`;
      await execFile('/usr/bin/open',['-a','Terminal']);
      await execFile('/usr/bin/osascript', ['-e', script], {timeoutMs:45000});
      return { opened: true, app: 'Terminal', cwd, commandChars: command.length };
    }
  };
}
