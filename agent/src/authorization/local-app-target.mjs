import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {AgentError} from '../errors.mjs';
import {diagnoseApplication,assertRecoverableApplication} from '../app-process-diagnostics.mjs';
import {windowsPowerShellChildEnv} from '../platform/windows-powershell-environment.mjs';
const runFile=promisify(execFile);

// Locality is attested by the selected endpoint, never by an MCP argument.
export async function verifyLocalAppTarget(args,{platform=process.platform,run=runFile}={}) {
  if(!['win32','darwin'].includes(platform))return {};
  if(!Number.isSafeInteger(args.expectedPid)||args.expectedPid<2)
    throw new AgentError('A verified exact process ID is required.','APP_PID_REQUIRED');
  if(typeof args.app!=='string'||!args.app.trim()||args.app.length>128||/[\x00\r\n]/.test(args.app))
    throw new AgentError('Exact application name is required.','APP_NAME_INVALID');
  const pid=args.expectedPid;
  try {
    if(platform==='win32') {
      const executable=path.win32.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
      // Only a validated integer enters this fixed read-only process query.
      const script=`$ErrorActionPreference='Stop';$p=Get-Process -Id ${pid} -ErrorAction Stop;[ordered]@{pid=[int]$p.Id;name=$p.ProcessName;startTicks=$p.StartTime.ToUniversalTime().Ticks.ToString()}|ConvertTo-Json -Compress`;
      const result=await run(executable,['-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',script],{
        timeout:5000,maxBuffer:16384,windowsHide:true,encoding:'utf8',env:windowsPowerShellChildEnv(executable)
      });
      const actual=JSON.parse(String(result.stdout).trim().replace(/^\uFEFF/,''));
      const expected=path.win32.basename(args.app).replace(/\.exe$/i,'').toLowerCase();
      if(actual.pid!==pid||typeof actual.name!=='string'||actual.name.toLowerCase()!==expected||!/^\d+$/.test(String(actual.startTicks)))
        throw new AgentError('Application PID or executable changed.','TARGET_REPLACED');
    } else {
      const result=await run('/bin/ps',['-p',String(pid),'-o','pid=,ppid=,stat=,comm='],{timeout:5000,maxBuffer:16384,encoding:'utf8'});
      assertRecoverableApplication(diagnoseApplication(result.stdout,args.app),pid);
    }
  } catch(error) {
    if(error instanceof AgentError)throw error;
    throw new AgentError('Local application identity could not be verified.','APP_TARGET_UNVERIFIED');
  }
  // Native recovery rechecks the exact app/PID immediately before its effect.
  return {verifiedEnvironment:'local',targetVerified:true,verifiedExternalTarget:true,provider:'local_application'};
}
