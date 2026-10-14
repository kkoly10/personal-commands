import { spawn } from 'node:child_process';
import { AgentError } from '../errors.mjs';

async function runOsascript(script, timeoutMs = 30000) {
  return await new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/osascript', ['-e', String(script)], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout: stdout.trim(), stderr: stderr.trim(), code, signal });
      else reject(new AgentError(stderr.trim() || `osascript exited with ${code}`, 'APPLESCRIPT_FAILED', { code, signal }));
    });
  });
}

export function createAutomationTools() {
  return {
    async appleScript(args) {
      if (process.platform !== 'darwin') throw new AgentError('AppleScript requires macOS.', 'MACOS_REQUIRED');
      const script = String(args.script ?? '');
      if (!script.trim()) throw new AgentError('script is required.', 'INVALID_ARGUMENT');
      const result = await runOsascript(script, Number(args.timeoutMs) || 30000);
      return { ...result, scriptChars: script.length };
    }
  };
}
