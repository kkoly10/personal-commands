import {macExecFile} from './mac-exec.mjs';
import {randomUUID} from 'node:crypto';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import {shellInvocation} from '../platform/contracts.mjs';
import {executeHostShell} from '../platform/shell-exec.mjs';
import {assertPtyBuild} from '../pty-build-state.mjs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

function appleQuote(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function shellQuote(value) {
  const s = String(value ?? '');
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

// Windows PowerShell suppresses host UI prompt text when stdout is a pipe.
// Mirror Read-Host's prompt to the owned session stream, then delegate input
// and SecureString behavior to the original cmdlet. No automatic answers.
export const powershellReadHostBridge="function global:Read-Host { [CmdletBinding()] param([Parameter(Position=0)][object]$Prompt,[switch]$AsSecureString); if($PSBoundParameters.ContainsKey('Prompt')){[Console]::Out.Write([string]$Prompt+': ')}else{[Console]::Out.Write('Input: ')}; [Console]::Out.Flush(); Microsoft.PowerShell.Utility\\Read-Host @PSBoundParameters }";

export function terminalCommandCompletion(contents,marker) {
  if(!/^PC_TERMINAL_[a-z0-9]+__$/.test(marker))
    throw new AgentError('Invalid terminal completion marker.','TERMINAL_MARKER_INVALID');
  // Terminal echoes the typed printf with %d; only a standalone numeric
  // exit status line proves that the visible shell completed the command.
  const found=String(contents).split(/\r?\n/).map(x=>x.trim())
    .filter(line=>line.startsWith(marker+':') && /^[0-9]{1,3}$/.test(line.slice(marker.length+1)));
  return found.length?Number(found.at(-1).slice(marker.length+1)):null;
}

export function createTerminalTools(config, processManager, {
  appRunner=macExecFile,
  createMarker=()=>('PC_TERMINAL_'+randomUUID().replaceAll('-','')+'__'),
  wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
}={}) {
  function requireMac() {
    if (process.platform !== 'darwin') throw new AgentError('Visible Terminal.app control currently requires macOS.', 'MACOS_REQUIRED');
  }

  async function normalizeCwd(cwd,context={}) {
    const policy=context.effectiveConfig??config;
    return cwd ? await assertAllowedPath(cwd, policy, { mustExist: true }) : policy.allowedRoots[0];
  }

  return {
    async exec(args, context={}) {
      const policy=context.effectiveConfig??config;
      const cwd = await normalizeCwd(args.cwd,context);
      const command = String(args.command ?? '').trim();
      if (!command) throw new AgentError('command is required.', 'INVALID_ARGUMENT');
      return await executeHostShell(policy,processManager,command,{cwd,timeoutMs:args.timeoutMs??policy.processTimeoutMs,...context});
    },

    async start(args, context={}) {
      const cwd = await normalizeCwd(args.cwd,context);
      const windows=(config.platform??process.platform)==='win32';
      const transport=args.inputTransport??'pipes';
      if(!['pipes','pty'].includes(transport))throw new AgentError('Unknown terminal input transport.','INVALID_ARGUMENT');
      if(transport==='pty'&&(windows||process.platform!=='darwin'))throw new AgentError('A qualified PTY relay is not installed on this platform.','TERMINAL_PTY_UNAVAILABLE');
      let invocation=windows?shellInvocation('-', 'win32'):{executable:'/bin/zsh',args:['-l']};
      if(windows)invocation.args=invocation.args.filter(a=>a!=='-NonInteractive');
      if(transport==='pty'){
        const root=fileURLToPath(new URL('../../',import.meta.url));
        await assertPtyBuild(root);
        // Interactive zsh otherwise starts job-control groups that a local
        // Stop would miss. Keep the shell and its foreground commands inside
        // the detached PTY relay's managed process group.
        invocation.args.push('-o','nomonitor');
        invocation={executable:path.join(root,'bin/pc-pty-relay'),args:[invocation.executable,...invocation.args],env:{TERM:'xterm-256color'}};
      }
      const session=processManager.start({ ...invocation, cwd, interactive: true,inputTransport:transport, ...context });
      if(windows)processManager.input(session.sessionId,powershellReadHostBridge);
      return {...session,promptBridge:windows?'READ_HOST_PROMPT_MIRROR_NOT_FULL_CONSOLE':'none'};
    },

    async read(args) {
      return processManager.read(String(args.sessionId), { offset: Number(args.offset ?? -100), limit: Number(args.limit ?? 200),...Object.fromEntries(['stream','byteOffset','byteLength','expectedSha256'].filter(k=>args[k]!==undefined).map(k=>[k,args[k]])) });
    },

    async input(args) {
      return processManager.input(String(args.sessionId), String(args.text ?? ''), { appendNewline: args.appendNewline, endInput: args.endInput === true });
    },

    async terminate(args) {
      return processManager.terminate(String(args.sessionId), String(args.signal ?? 'SIGTERM'));
    },

    async list() {
      return { sessions: processManager.list() };
    },

    async appRun(args,context={}) {
      requireMac();
      const cwd=await normalizeCwd(args.cwd,context);
      const command=String(args.command??'').trim();
      if(!command)throw new AgentError('command is required.','INVALID_ARGUMENT');
      const invoke=async (script,timeoutMs=5000)=>appRunner('/usr/bin/osascript',['-e',script],
        {timeoutMs,maxOutputBytes:512*1024});
      let ready=false;
      try {
        const status=await invoke('tell application "Terminal" to get count of windows',3500);
        ready=Number(status.stdout.trim())>0;
      }catch {
        // Only a read-only GUI check has run. No shell command submitted.
      }
      let launchedFresh=false;
      if(!ready) {
        try {
          // Normal open can target the old hung instance. The -n argument
          // starts a fresh GUI without force-quitting another process.
          await appRunner('/usr/bin/open',['-n','-a','Terminal'],
            {timeoutMs:9000,maxOutputBytes:128*1024});
          launchedFresh=true;
        } catch(error) {
          throw new AgentError('Could not start a usable Terminal window.','TERMINAL_APP_UNRESPONSIVE',
            {cause:error?.code??'UNKNOWN',commandSubmitted:false});
        }
        for(let attempt=0;attempt<12;attempt++){
          await wait(250);
          try {
            const state=await invoke('tell application "Terminal" to get count of windows',3500);
            if(Number(state.stdout.trim())>0){ready=true;break;}
          }catch {}
        }
        if(!ready)throw new AgentError('Terminal launched but never exposed a responsive window.',
          'TERMINAL_APP_UNRESPONSIVE',{commandSubmitted:false,launchedFresh});
      }
      const marker=createMarker();
      if(!/^PC_TERMINAL_[a-z0-9]+__$/.test(marker))
        throw new AgentError('Could not construct a valid unique completion marker.','TERMINAL_MARKER_INVALID');
      const visibleCommand='( cd '+shellQuote(cwd)+' && eval '+shellQuote(command)+
        ' ); _pc_terminal_exit=$?; printf \'\\n'+marker+':%d\\n\' "$_pc_terminal_exit"';
      const script='tell application "Terminal" to do script "'+appleQuote(visibleCommand)+'"';
      let submitted;
      try {
        submitted=await invoke(script,12000);
      }catch(error){
        // Could have executed despite Apple Events timeout; never retry.
        throw new AgentError('Terminal submission outcome is uncertain; inspect the visible tab before retrying.',
          'TERMINAL_APP_EXECUTION_UNCERTAIN',
          {cause:error?.code??'UNKNOWN',commandSubmitted:'uncertain',launchedFresh});
      }
      const ref=String(submitted.stdout??'').trim().match(/^tab\s+(\d+)\s+of\s+window\s+id\s+(\d+)$/);
      if(!ref) {
        return {opened:true,app:'Terminal',commandSubmitted:'uncertain',executionVerified:false,
          reason:'TERMINAL_TAB_REFERENCE_UNAVAILABLE',launchedFresh};
      }
      const tabIndex=Number(ref[1]),windowId=Number(ref[2]);
      const readScript='tell application "Terminal" to get contents of tab '+tabIndex+' of window id '+windowId;
      for(let attempt=0;attempt<16;attempt++){
        try {
          const response=await invoke(readScript,4000);
          const exitCode=terminalCommandCompletion(response.stdout,marker);
          if(exitCode!==null){
            return {opened:true,app:'Terminal',cwd,windowId,tabIndex,
              commandSubmitted:true,executionVerified:true,completed:true,
              success:exitCode===0,exitCode,launchedFresh};
          }
        }catch(error){
          if(attempt===15)return {opened:true,app:'Terminal',cwd,windowId,tabIndex,
            commandSubmitted:true,executionVerified:false,completed:false,
            reason:'TERMINAL_OUTPUT_UNAVAILABLE',launchedFresh};
        }
        if(attempt<15)await wait(300);
      }
      return {opened:true,app:'Terminal',cwd,windowId,tabIndex,
        commandSubmitted:true,executionVerified:false,completed:false,pending:true,
        reason:'COMMAND_STILL_RUNNING_OR_OUTPUT_NOT_VISIBLE',launchedFresh};
    }
  };
}
