import {assertWindowsProcessHost} from './platform/windows-process-preflight.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
import {StringDecoder} from 'node:string_decoder';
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
import {terminalActivity} from './terminal-activity.mjs';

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
    while(bytes>this.config.maxToolOutputBytes && session.lines.length){const removed=session.lines.shift();bytes-=Buffer.byteLength(removed.text);session.baseLine++;session.sourceTruncated=true;}
    if (session.lines.length > max) {
      const removed = session.lines.length - max;
      session.lines.splice(0, removed);
      session.baseLine += removed;
      session.sourceTruncated=true;
    }
  }

  _wire(child, session) {
    const consume = (stream, kind) => {
      const decoder=new StringDecoder('utf8');
      let remainder = '', omitted=0;
      const append=line=>{
        const clipped=truncateUtf8(line,16384);
        const bytesOmitted=omitted+Buffer.byteLength(line)-Buffer.byteLength(clipped.text);
        session.lines.push({n:session.nextLine++,kind,text:clipped.text,lineTruncated:bytesOmitted>0,bytesOmitted});
        if(bytesOmitted)session.sourceTruncated=true;
        omitted=0;
      };
      stream?.on('data', (chunk) => {
        session.lastOutputAt=Date.now();
        session.outputSequence=session.eventSequence=(session.eventSequence??0)+1;
        this._capture(session,kind,chunk);
        const text = remainder + decoder.write(chunk);
        const parts = splitLines(text);
        remainder = parts.pop() ?? '';
        for (const line of parts)append(line);
        const clipped=truncateUtf8(remainder,16384);
        omitted+=Buffer.byteLength(remainder)-Buffer.byteLength(clipped.text);
        remainder=clipped.text;
        session.partialOutput??={};session.partialOutput[kind]={text:remainder,bytesOmitted:omitted,lineTruncated:omitted>0};
        if(omitted)session.sourceTruncated=true;
        this._trim(session);
      });
      stream?.on('end', () => {
        remainder+=decoder.end();
        if (remainder||omitted) {
          append(remainder);
          this._trim(session);
        }
        if(session.partialOutput)delete session.partialOutput[kind];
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

  _expireCapture(session){const c=session.outputCapture;if(!c||c.expired)return;for(const row of Object.values(c.streams)){try{const s=fs.lstatSync(row.file);if(s.isFile()&&!s.isSymbolicLink()&&s.dev===row.identity.dev&&s.ino===row.identity.ino)fs.unlinkSync(row.file);}catch{}}c.expired=true;}

  _pruneSessions() {
    const now = Date.now();
    const removeCapture=s=>this._expireCapture(s);
    for (const [id, s] of this.sessions) {
      if(now-Date.parse(s.startedAt)>60*60*1000)removeCapture(s);
      if (s.status !== 'running' && s.endedAt && now - new Date(s.endedAt).getTime() > 60 * 60 * 1000){removeCapture(s);this.sessions.delete(id);}
    }
    if (this.sessions.size > 250) {
      const removable = [...this.sessions.values()].filter((s) => s.status !== 'running').sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
      for (const s of removable) { if (this.sessions.size <= 200) break;removeCapture(s);this.sessions.delete(s.sessionId); }
    }
    let bytes=[...this.sessions.values()].reduce((sum,s)=>sum+(!s.outputCapture?.expired?Object.values(s.outputCapture?.streams??{}).reduce((n,r)=>n+r.bytes,0):0),0);
    for(const s of [...this.sessions.values()].filter(s=>s.status!=='running'&&!s.outputCapture?.expired).sort((a,b)=>a.startedAt.localeCompare(b.startedAt))){if(bytes<=128*1024*1024)break;bytes-=Object.values(s.outputCapture?.streams??{}).reduce((n,r)=>n+r.bytes,0);removeCapture(s);}
  }

  _prepareCapture(session){
    try{if(!this.config.stateDir)throw Error();const dir=path.join(this.config.stateDir,'process-output');fs.mkdirSync(dir,{recursive:true,mode:0o700});if(fs.lstatSync(dir).isSymbolicLink())throw Error();
      // Crash leftovers have no recoverable session. Expire only reserved,
      // regular cache filenames; never sweep arbitrary files or follow links.
      const cutoff=Date.now()-60*60*1000;for(const entry of fs.readdirSync(dir,{withFileTypes:true})){if(!entry.isFile()||!(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(stdout|stderr)$/.test(entry.name)))continue;const file=path.join(dir,entry.name),s=fs.lstatSync(file);if(s.isFile()&&!s.isSymbolicLink()&&Math.min(s.mtimeMs,s.birthtimeMs>0?s.birthtimeMs:s.mtimeMs)<cutoff)fs.unlinkSync(file);}
      const streams={};for(const kind of ['stdout','stderr']){const file=path.join(dir,session.sessionId+'.'+kind);fs.writeFileSync(file,'',{mode:0o600,flag:'wx'});const s=fs.statSync(file);streams[kind]={file,identity:{dev:s.dev,ino:s.ino},digest:crypto.createHash('sha256'),bytes:0,observedBytes:0,truncated:false};}session.outputCapture={streams,maxBytes:Math.max(1024,Math.min(this.config.processTranscriptMaxBytes??8*1024*1024,64*1024*1024)),expired:false};}
    catch{session.outputCaptureUnavailable=true;}
  }
  _capture(session,kind,chunk){const capture=session.outputCapture;if(!capture||capture.expired)return;if(Date.now()-Date.parse(session.startedAt)>60*60*1000){this._expireCapture(session);return;}const row=capture.streams[kind];row.observedBytes+=chunk.length;if(row.unavailable)return;const remaining=Math.max(0,capture.maxBytes-row.bytes);let fd;try{if(remaining){fd=fs.openSync(row.file,fs.constants.O_WRONLY|fs.constants.O_APPEND|(fs.constants.O_NOFOLLOW??0));const s=fs.fstatSync(fd);if(!s.isFile()||s.dev!==row.identity.dev||s.ino!==row.identity.ino||s.size!==row.bytes)throw Error('capture changed');const bytes=chunk.subarray(0,remaining);let offset=0;while(offset<bytes.length){const n=fs.writeSync(fd,bytes,offset,bytes.length-offset);if(!n)throw Error('capture write failed');row.digest.update(bytes.subarray(offset,offset+n));row.bytes+=n;offset+=n;}}if(chunk.length>remaining)row.truncated=true;}catch{row.truncated=true;row.unavailable=true;}finally{if(fd!==undefined)fs.closeSync(fd);}}
  readTranscript(session,{stream,byteOffset=0,byteLength=32768,expectedSha256}={}){
    const capture=session.outputCapture,row=capture?.streams[stream];if(!row||capture.expired||row.unavailable)throw new AgentError('Original process output capture is unavailable. Do not rerun a mutating command to retrieve it.','PROCESS_OUTPUT_UNAVAILABLE');
    let bytes,sourceSha256,fd;try{fd=fs.openSync(row.file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));const s=fs.fstatSync(fd);if(!s.isFile()||s.dev!==row.identity.dev||s.ino!==row.identity.ino||s.size!==row.bytes)throw Error('capture changed');bytes=fs.readFileSync(fd);sourceSha256=crypto.createHash('sha256').update(bytes).digest('hex');if(bytes.length!==row.bytes||sourceSha256!==row.digest.copy().digest('hex'))throw Error('capture changed');}catch{row.unavailable=true;row.truncated=true;throw new AgentError('Original output capture changed or expired. Inspect the existing target instead of rerunning its command.','PROCESS_OUTPUT_UNAVAILABLE');}finally{if(fd!==undefined)fs.closeSync(fd);}if(expectedSha256&&expectedSha256!==sourceSha256)throw new AgentError('Process output changed; restart its read-only observation.','PROCESS_OUTPUT_CHANGED');
    const offset=Number(byteOffset),budget=Math.max(16,Math.min(Number(byteLength)||32768,Math.floor((this.config.maxToolOutputBytes-2048)/6)));if(!Number.isSafeInteger(offset)||offset<0||offset>bytes.length||offset<bytes.length&&(bytes[offset]&0xc0)===0x80)throw new AgentError('Process output cursor is invalid.','PROCESS_OUTPUT_CURSOR_INVALID');
    let end=Math.min(bytes.length,offset+budget);while(end>offset&&end<bytes.length&&(bytes[end]&0xc0)===0x80)end--;const raw=bytes.subarray(offset,end),content=raw.toString('utf8');
    return {sessionId:session.sessionId,stream,byteOffset:offset,content,decodingLossy:!Buffer.from(content).equals(raw),nextByteOffset:end<bytes.length?end:null,totalCapturedBytes:bytes.length,totalObservedBytes:row.observedBytes,sourceSha256,captureTruncated:row.truncated,outputComplete:!row.truncated&&offset===0&&end===bytes.length&&session.status!=='running',processStatus:session.status,retention:'ONE_HOUR_SESSION_TTL_CHECKED_ON_ACCESS_OR_NEXT_START_NO_RESTART_RECOVERY',redactionMayApply:true};
  }

  start({ executable, args = [], cwd, env = {}, interactive = false, initialInput, visible=false, inputTransport='pipes', ownerClientId, actorKind, taskId, signal }) {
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
    if(windows)assertWindowsProcessHost();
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
      interactive,inputTransport,
      resourcePolicy:launch.heapLimited?{nodeHeapLimitMb:launch.heapLimitMb}:null
    };
    session.done=new Promise(resolve=>{session.resolveDone=resolve;});
    this._prepareCapture(session);
    this.sessions.set(sessionId, session);
    // A child can close its input between a read and a write. Keep that normal
    // race observable instead of crashing the agent with an unhandled EPIPE.
    child.stdin?.on('error',error=>{session.stdinErrorCode=typeof error.code==='string'?error.code:'STREAM_ERROR';});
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
      inputTransport:session.inputTransport,
      stdin:this.inputState(session),
      resourcePolicy: session.resourcePolicy,
      resourceLimitExceeded: session.resourceLimitExceeded??null,
      availableFromLine: session.baseLine,
      nextLine: session.nextLine
      ,activity:terminalActivity(session,Date.now(),Math.max(128,Math.floor(this.config.maxToolOutputBytes/32)))
      ,outputCapture:session.outputCapture?{available:!session.outputCapture.expired,maximumBytesPerStream:session.outputCapture.maxBytes,streams:Object.fromEntries(Object.entries(session.outputCapture.streams).map(([kind,row])=>[kind,{bytes:row.bytes,observedBytes:row.observedBytes,truncated:row.truncated,unavailable:row.unavailable??false}]))}: {available:false}
    };
  }

  get(sessionId) {
    this._pruneSessions();
    const session = this.sessions.get(sessionId);
    if (!session) throw new AgentError(`Unknown process session: ${sessionId}`, 'SESSION_NOT_FOUND');
    return session;
  }

  read(sessionId, { offset = -100, limit = 200, ...options } = {}) {
    const session = this.get(sessionId);
    if(options.stream){if(!['stdout','stderr'].includes(options.stream))throw new AgentError('Unknown process stream.','INVALID_ARGUMENT');return this.readTranscript(session,options);}
    const safeLimit = Math.max(1, Math.min(Number(limit) || 200, 1000));
    let start;
    if (offset < 0) start = Math.max(session.baseLine, session.nextLine + Number(offset));
    else start = Math.max(session.baseLine, Number(offset) || 0);
    const description=this.describe(session),remaining=Math.max(0,this.config.maxToolOutputBytes-Buffer.byteLength(JSON.stringify(description))-1024);
    const candidates = session.lines.filter((l) => l.n >= start).slice(0, safeLimit);
    const selected = [];
    let used = 0;
    let outputTruncated = false;
    for (const line of candidates) {
      const clipped = truncateUtf8(line.text, 16_384);
      const item = { ...line, text: clipped.text, lineTruncated: Boolean(line.lineTruncated||clipped.truncated) };
      const cost = Buffer.byteLength(JSON.stringify(item), 'utf8');
      if (used + cost > remaining*.65) { outputTruncated = true; break; }
      selected.push(item);
      used += cost;
    }
    const combined = selected.map((l) => `[${l.kind}] ${l.text}`).join('\n');
    const bounded = truncateUtf8(combined, Math.floor(remaining/16));
    const nextOffset=selected.length?selected.at(-1).n+1:start;
    const moreAvailable=nextOffset<session.nextLine;
    const droppedBeforeOffset=offset>=0&&Number(offset)<session.baseLine;
    const sourceTruncated=Boolean(session.sourceTruncated||selected.some(l=>l.lineTruncated));
    const truncated=outputTruncated||bounded.truncated||moreAvailable||droppedBeforeOffset||sourceTruncated||description.activity.partialOutput.some(r=>r.previewTruncated||r.lineTruncated);
    return {
      ...description,
      offset: start,
      lines: selected,
      rendered: bounded.text,
      nextOffset,moreAvailable,droppedBeforeOffset,sourceTruncated,
      outputComplete:!truncated&&session.status!=='running',truncated
    };
  }

  inputState(session){
    const stream=session.child?.stdin;
    return {available:Boolean(session.interactive&&stream),transport:session.inputTransport,eofRequested:Boolean(session.stdinEndRequested||stream?.writableEnded),writableEnded:stream?.writableEnded??false,writableFinished:stream?.writableFinished??false,closed:stream?.closed??false,errorCode:session.stdinErrorCode??null};
  }

  input(sessionId, text, { appendNewline, endInput = false } = {}) {
    const session = this.get(sessionId);
    if (!session.interactive || !session.child?.stdin) throw new AgentError('Session has no live interactive input pipe.', 'SESSION_NOT_INTERACTIVE');
    // EOF alone does not silently submit another blank answer. Ordinary input
    // retains its existing newline default; a final text chunk may opt in.
    appendNewline??=!endInput;
    const payload=String(text)+(appendNewline?'\n':'');
    if(session.child.stdin.writableEnded||session.stdinEndRequested){
      if(endInput&&!payload)return {sessionId,accepted:true,alreadyEnded:true,chars:0,appendNewline,endInput:true,stdin:this.inputState(session)};
      throw new AgentError('Input has already ended for this session.','SESSION_INPUT_CLOSED');
    }
    if (session.status !== 'running') throw new AgentError(`Session is not running: ${session.status}`, 'SESSION_NOT_RUNNING');
    if(session.child.stdin.destroyed||session.stdinErrorCode)throw new AgentError('The owned input pipe is unavailable. Inspect its existing session instead of rerunning the command.','SESSION_INPUT_CLOSED');
    const observed=error=>{if(error)session.stdinErrorCode=typeof error.code==='string'?error.code:'STREAM_ERROR';};
    if(endInput){session.stdinEndRequested=true;session.child.stdin.end(payload,observed);}else session.child.stdin.write(payload,observed);
    session.lastInputAt=Date.now();
    session.inputSequence=session.eventSequence=(session.eventSequence??0)+1;
    return { sessionId, accepted: true, chars: String(text).length, appendNewline,endInput,stdin:this.inputState(session),verification:session.inputTransport==='pty'?'Input submitted to the owned PTY relay; endInput sends terminal VEOF. Read the same session for output and actual exit.':'Input submitted to the owned pipe; read the same session for flushed EOF, actual output and process exit.' };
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
