import path from 'node:path';
import {AgentError} from './errors.mjs';

// A process record is only a candidate: never infer liveness from an app name
// alone. Every recovery action must re-check the exact PID and executable.
export function parseMacProcessTable(output) {
  return String(output).split(/\r?\n/).flatMap(line => {
    const match=line.trim().match(/^(\d+)\s+(\d+)\s+([A-Za-z+<>!?]+)\s+(\/.*)$/);
    if (!match) return [];
    return [{pid:Number(match[1]),ppid:Number(match[2]),state:match[3],executable:match[4]}];
  });
}

export function mainAppProcessName(executable) {
  const match=String(executable).match(/\/([^/]+)\.app\/Contents\/MacOS\/[^/]+$/);
  return match?.[1]??null;
}

export function diagnoseApplication(output, name) {
  const app=String(name??'').trim();
  if (!app || app.length>128 || /[\r\n]/.test(app))
    throw new AgentError('Exact application name is required.','APP_NAME_INVALID');
  const matches=parseMacProcessTable(output).filter(p=>mainAppProcessName(p.executable)===app);
  return {
    app, running:matches.length>0, ambiguous:matches.length>1, count:matches.length,
    processes:matches.map(p=>({...p,suspended:p.state.includes('T')})),
    responsiveness:'NOT_PROBED',
    // macOS App Nap/force-quit "paused" may not appear as SIGSTOP/T in ps.
    note:'Process state is not proof that macOS Apple Events are responsive.'
  };
}

export function assertRecoverableApplication(diagnosis, expectedPid,{allowExactPidAmongMultiple=false}={}) {
  const name=diagnosis?.app??'';
  if (['Finder','loginwindow','WindowServer','Personal Commands Control','Personal Commands','PersonalCommandsControl'].includes(name))
    throw new AgentError('Recovery of protected system/agent controls is not supported.','PROTECTED_APP_TARGET');
  if (!Number.isSafeInteger(expectedPid) || expectedPid<=1)
    throw new AgentError('A verified exact process ID is required.','APP_PID_REQUIRED');
  if (!diagnosis?.running)
    throw new AgentError('Application is not running.','APP_NOT_RUNNING');
  if (diagnosis.ambiguous&&!allowExactPidAmongMultiple)
    throw new AgentError('More than one main application matches; choose a uniquely verified app.','APP_TARGET_AMBIGUOUS');
  const matches=diagnosis.processes.filter(process=>process.pid===expectedPid);
  const process=matches[0];
  if (matches.length!==1 || !process.executable.includes('.app/Contents/MacOS/'))
    throw new AgentError('Application PID or executable changed.','APP_TARGET_MISMATCH');
  return process;
}
