import {AsyncLocalStorage} from 'node:async_hooks';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import {promisify} from 'node:util';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';import path from 'node:path';
import { AgentError } from './errors.mjs';
import {prepareManagedProcessEnvironment,recommendedNodeHeapLimitMb,managedProcessTreeUsage} from './process-resource-policy.mjs';
const runPs=promisify(execFile);
import { truncateUtf8 } from './utils.mjs';

function splitLines(buffer) {
  return buffer.split(/\r?\n/);
}

export class ProcessManager {
  constructor(config) {
    this.config = config;this.ownerContext=new AsyncLocalStorage();
    this.sessions = new Map();
    this.resourceTimer=null;
    this.resourceCheckBusy=false;
  }

  runWithOwner(context,fn){return this.ownerContext.run(context,fn);}

  _enforceMemorySnapshot(snapshot) {
    const limit=this.config.processMemoryLimitMb??Math.min(4096,Math.max(1536,Math.floor(os.totalmem()/1024**2*0.3)));
    for(const session of this.sessions.values()) {
      if(session.status!=='running'||!session.pid||session.resourceLimitExceeded)continue;
      const usage=managedProcessTreeUsage(snapshot,session.pid);
      if(!usage.rootPresent||usage.rssMiB<=limit)continue;
      session.resourceLimitExceeded={type:'MANAGED_PROCESS_RSS',limitMiB:limit,observedMiB:usage.rssMiB,processes:usage.processCount};
      // Signal only the process group that *this* manager launched.
      this.terminate(session.sessionId,'SIGTERM');
      const delayed=setTimeout(()=>{
        if(session.status==='running'&&session.resourceLimitExceeded)
          this.terminate(session.sessionId,'SIGKILL');
      },1500);
      delayed.unref();
    }
  }

  _startResourceWatch() {
    if(this.resourceTimer||process.platform==='win32')return;
    this.resourceTimer=setInterval(async()=>{
      if(this.resourceCheckBusy)return;
      if(![...this.sessions.values()].some(s=>s.status==='running')) {
        this._stopResourceWatch();return;
      }
      this.resourceCheckBusy=true;
      try {
        const {stdout}=await runPs('/bin/ps',['-axo','pid=,ppid=,rss=,pgid='],{timeout:2500,maxBuffer:512*1024});
        this._enforceMemorySnapshot(stdout);
      }catch {
        // A failed sampling command never authorizes killing an unknown PID.
      }finally{this.resourceCheckBusy=false;}
    },this.config.processResourcePollMs??5000);
    this.resourceTimer.unref();
  }

  _stopResourceWatch(){if(this.resourceTimer)clearInterval(this.resourceTimer);this.resourceTimer=null;}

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
      session.errorStatus = true;
      this._rootClosed(session);
    });
    child.on('close', (code, signal) => {
      session.exitCode = code;
      session.signal = signal;
      this._rootClosed(session);
    });
  }

  _rootClosed(session) {
    if(session.rootExited)return;session.rootExited=true;
    if(session.launchRequestFile){try{fs.unlinkSync(session.launchRequestFile);}catch{}}
    const finish=()=>{if(session.groupTimer)clearTimeout(session.groupTimer);session.status=session.errorStatus?'error':'exited';session.endedAt=new Date().toISOString();session.abortCleanup?.();session.resolveDone();};
    const check=async()=>{
      if(process.platform==='win32'||!session.pid){finish();return;}
      try{process.kill(-session.pid,0);}catch(error){if(error.code==='ESRCH'){finish();return;}}
      // The root can close its pipes and exit while an unref'ed grandchild
      // still owns this group. Zombies cannot execute effects or hold a lease.
      try{const {stdout}=await runPs('/bin/ps',['-axo','pgid=,stat='],{timeout:2500,maxBuffer:512*1024});
        const active=stdout.split('\n').some(line=>{const [pgid,state]=line.trim().split(/\s+/);return Number(pgid)===session.pid&&!state?.startsWith('Z');});
        if(!active){finish();return;}
      }catch{/* Unknown sampling outcome retains ownership; never release early. */}
      session.groupTimer=setTimeout(check,100);session.groupTimer.unref();
    };
    void check();
  }

  stopOwner(clientId,signal='SIGKILL'){for(const s of this.sessions.values())if(s.ownerClientId===clientId&&s.status==='running')this.terminate(s.sessionId,signal);}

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

  start({ executable, args = [], cwd, env = {}, interactive = false, initialInput, visible=false, ownerClientId, actorKind, taskId, signal }) {
    const inherited=this.ownerContext.getStore()??{};ownerClientId??=inherited.ownerClientId;actorKind??=inherited.actorKind;taskId??=inherited.taskId;signal??=inherited.signal;
    if(signal?.aborted)throw new AgentError('Task was cancelled.','TASK_CANCELLED');
    this._pruneSessions();
    const maxConcurrent=this.config.processMaxConcurrent??6;
    const active=[...this.sessions.values()].filter(s=>s.status==='running').length;
    if (active>=maxConcurrent)
      throw new AgentError('Too many active agent-managed process sessions. Stop old work before starting more.','PROCESS_CONCURRENCY_LIMIT');
    const launch=prepareManagedProcessEnvironment(executable,args,env,process.env,
      this.config.processNodeHeapLimitMb??recommendedNodeHeapLimitMb());
    const sessionId = crypto.randomUUID();
    const windows=process.platform==='win32';
    const launchExecutable=windows?fileURLToPath(new URL('../bin/windows/ProcessHost.exe',import.meta.url)):executable;
    let launchRequestFile;
    if(windows){const dir=path.join(this.config.stateDir,'process-launch');fs.mkdirSync(dir,{recursive:true,mode:0o700});launchRequestFile=path.join(dir,sessionId+'.json');fs.writeFileSync(launchRequestFile,JSON.stringify({executable,args,visible,memoryLimitMb:this.config.processMemoryLimitMb??2457}),{mode:0o600,flag:'wx'});}
    const launchArgs=windows?['--request-file',launchRequestFile]:args;
    const child = spawn(launchExecutable, launchArgs, {
      cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: launch.env,
      stdio: [interactive||initialInput!==undefined ? 'pipe' : 'ignore', 'pipe', 'pipe']
    });
    const session = {
      sessionId, ownerClientId, actorKind, taskId,launchRequestFile,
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
      interactive,
      resourcePolicy:launch.heapLimited?{nodeHeapLimitMb:launch.heapLimitMb}:null
    };
    session.done=new Promise(resolve=>{session.resolveDone=resolve;});
    this.sessions.set(sessionId, session);
    if(signal){const abort=()=>this.terminate(sessionId,'SIGKILL');signal.addEventListener('abort',abort,{once:true});session.abortCleanup=()=>signal.removeEventListener('abort',abort);if(signal.aborted)abort();}
    this._wire(child, session);
    if(initialInput!==undefined){child.stdin.on('error',()=>{});child.stdin.end(String(initialInput));}
    this._startResourceWatch();
    return this.describe(session);
  }

  describe(session) {
    return {
      sessionId: session.sessionId,
      pid: session.pid,
      ownerClientId:session.ownerClientId??null, taskId:session.taskId??null, rootExited:session.rootExited??false,
      executable: session.executable,
      args: session.args,
      cwd: session.cwd,
      status: session.status,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      exitCode: session.exitCode,
      signal: session.signal,
      interactive: session.interactive,
      resourcePolicy: session.resourcePolicy,
      resourceLimitExceeded: session.resourceLimitExceeded??null,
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
    this._stopResourceWatch();
    for(const s of this.sessions.values()) if(s.status==='running') this.terminate(s.sessionId,signal);
  }

  waitForExit(sessionId){return this.get(sessionId).done;}

  list() {
    return [...this.sessions.values()].map((s) => this.describe(s));
  }

  async exec({ executable, args = [], cwd, env = {}, timeoutMs, ...context }) {
    const session = this.start({ executable, args, cwd, env, interactive: false, ...context });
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
