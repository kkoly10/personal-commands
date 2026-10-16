import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { AgentError } from './errors.mjs';
import { truncateUtf8 } from './utils.mjs';

function splitLines(buffer) {
  return buffer.split(/\r?\n/);
}

export class ProcessManager {
  constructor(config) {
    this.config = config;
    this.sessions = new Map();
  }

  _trim(session) {
    const max = this.config.processSessionMaxLines;
    let bytes=session.lines.reduce((n,l)=>n+Buffer.byteLength(l.text),0);
    while(bytes>this.config.maxToolOutputBytes && session.lines.length){const removed=session.lines.shift();bytes-=Buffer.byteLength(removed.text);session.baseLine++;}
    if (session.lines.length > max) {
      const removed = session.lines.length - max;
      session.lines.splice(0, removed);
      session.baseLine += removed;
    }
  }

  _wire(child, session) {
    const consume = (stream, kind) => {
      let remainder = '';
      stream?.on('data', (chunk) => {
        const text = remainder + chunk.toString('utf8');
        const parts = splitLines(text);
        remainder = parts.pop() ?? '';
        if(Buffer.byteLength(remainder)>16384){session.lines.push({n:session.nextLine++,kind,text:truncateUtf8(remainder,16384).text,lineTruncated:true});remainder='';}
        for (const line of parts) session.lines.push({ n: session.nextLine++, kind, text: truncateUtf8(line,16384).text });
        this._trim(session);
      });
      stream?.on('end', () => {
        if (remainder) {
          session.lines.push({ n: session.nextLine++, kind, text: remainder });
          this._trim(session);
        }
      });
    };
    consume(child.stdout, 'stdout');
    consume(child.stderr, 'stderr');
    child.on('error', (error) => {
      session.error = { name: error.name, message: error.message, code: error.code };
      session.status = 'error';
      session.endedAt = new Date().toISOString();
    });
    child.on('close', (code, signal) => {
      session.exitCode = code;
      session.signal = signal;
      session.status = 'exited';
      session.endedAt = new Date().toISOString();
    });
  }

  _pruneSessions() {
    const now = Date.now();
    for (const [id, s] of this.sessions) {
      if (s.status !== 'running' && s.endedAt && now - new Date(s.endedAt).getTime() > 60 * 60 * 1000) this.sessions.delete(id);
    }
    if (this.sessions.size > 250) {
      const removable = [...this.sessions.values()].filter((s) => s.status !== 'running').sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
      for (const s of removable) { if (this.sessions.size <= 200) break; this.sessions.delete(s.sessionId); }
    }
  }

  start({ executable, args = [], cwd, env = {}, interactive = false }) {
    this._pruneSessions();
    const sessionId = crypto.randomUUID();
    const child = spawn(executable, args, {
      cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: { ...process.env, ...env },
      stdio: [interactive ? 'pipe' : 'ignore', 'pipe', 'pipe']
    });
    const session = {
      sessionId,
      pid: child.pid,
      executable,
      args,
      cwd,
      child,
      status: 'running',
      startedAt: new Date().toISOString(),
      endedAt: null,
      exitCode: null,
      signal: null,
      lines: [],
      baseLine: 0,
      nextLine: 0,
      interactive
    };
    this.sessions.set(sessionId, session);
    this._wire(child, session);
    return this.describe(session);
  }

  describe(session) {
    return {
      sessionId: session.sessionId,
      pid: session.pid,
      executable: session.executable,
      args: session.args,
      cwd: session.cwd,
      status: session.status,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      exitCode: session.exitCode,
      signal: session.signal,
      interactive: session.interactive,
      availableFromLine: session.baseLine,
      nextLine: session.nextLine
    };
  }

  get(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new AgentError(`Unknown process session: ${sessionId}`, 'SESSION_NOT_FOUND');
    return session;
  }

  read(sessionId, { offset = -100, limit = 200 } = {}) {
    const session = this.get(sessionId);
    const safeLimit = Math.max(1, Math.min(Number(limit) || 200, 1000));
    let start;
    if (offset < 0) start = Math.max(session.baseLine, session.nextLine + Number(offset));
    else start = Math.max(session.baseLine, Number(offset) || 0);
    const candidates = session.lines.filter((l) => l.n >= start).slice(0, safeLimit);
    const selected = [];
    let used = 0;
    let outputTruncated = false;
    for (const line of candidates) {
      const clipped = truncateUtf8(line.text, 16_384);
      const item = { ...line, text: clipped.text, lineTruncated: clipped.truncated };
      const cost = Buffer.byteLength(JSON.stringify(item), 'utf8');
      if (used + cost > this.config.maxToolOutputBytes) { outputTruncated = true; break; }
      selected.push(item);
      used += cost;
    }
    const combined = selected.map((l) => `[${l.kind}] ${l.text}`).join('\n');
    const bounded = truncateUtf8(combined, Math.max(1024, Math.floor(this.config.maxToolOutputBytes / 2)));
    return {
      ...this.describe(session),
      offset: start,
      lines: selected,
      rendered: bounded.text,
      truncated: outputTruncated || bounded.truncated || selected.length < candidates.length
    };
  }

  input(sessionId, text, { appendNewline = true } = {}) {
    const session = this.get(sessionId);
    if (!session.interactive || !session.child.stdin) throw new AgentError('Session was not started as interactive.', 'SESSION_NOT_INTERACTIVE');
    if (session.status !== 'running') throw new AgentError(`Session is not running: ${session.status}`, 'SESSION_NOT_RUNNING');
    session.child.stdin.write(String(text) + (appendNewline ? '\n' : ''));
    return { sessionId, accepted: true, chars: String(text).length, appendNewline };
  }

  terminate(sessionId, signal = 'SIGTERM') {
    const session = this.get(sessionId);
    if (session.status !== 'running') return { ...this.describe(session), alreadyStopped: true };
    let accepted;
    try { if(process.platform!=='win32'&&session.pid) {process.kill(-session.pid,signal);accepted=true;} else accepted=session.child.kill(signal); } catch { accepted=false; }
    return { ...this.describe(session), signalRequested: signal, accepted };
  }

  stopAll(signal='SIGTERM') {
    for(const s of this.sessions.values()) if(s.status==='running') this.terminate(s.sessionId,signal);
  }

  waitForExit(sessionId){const s=this.get(sessionId);if(s.status!=='running')return Promise.resolve();return new Promise(resolve=>{s.child.once('close',resolve);s.child.once('error',resolve);});}

  list() {
    return [...this.sessions.values()].map((s) => this.describe(s));
  }

  async exec({ executable, args = [], cwd, env = {}, timeoutMs }) {
    const session = this.start({ executable, args, cwd, env, interactive: false });
    const live = this.get(session.sessionId);
    const timeout = Math.max(100, Math.min(Number(timeoutMs) || this.config.processTimeoutMs, 30 * 60_000));
    const started = Date.now();
    while (live.status === 'running' && Date.now() - started < timeout) {
      await new Promise((r) => setTimeout(r, 25));
    }
    let timedOut = false;
    if (live.status === 'running') {
      timedOut = true;
      this.terminate(session.sessionId,'SIGTERM');
      await new Promise((r) => setTimeout(r, 50));
      if (live.status === 'running') this.terminate(session.sessionId,'SIGKILL');
    }
    const output = this.read(session.sessionId, { offset: live.baseLine, limit: this.config.processSessionMaxLines });
    return { ...output, timedOut, durationMs: Date.now() - started };
  }
}
