import os from 'node:os';
import path from 'node:path';
import {AgentError} from './errors.mjs';
import {windowsPowerShellChildEnv} from './platform/windows-powershell-environment.mjs';

const nodeLaunchers=new Set(['node','npm','npx','pnpm','yarn','next','playwright']);

export function recommendedNodeHeapLimitMb(totalMemoryBytes=os.totalmem()) {
  // A development process must not consume most of an 8 GB personal Mac.
  return totalMemoryBytes<=12*1024**3 ? 1024 : 2048;
}

export function prepareManagedProcessEnvironment(executable,args=[],requested={},inherited=process.env,limitMb=recommendedNodeHeapLimitMb(),platform=process.platform) {
  // Keep a deliberate per-command override; only inherited edition paths are
  // discarded. An explicit incompatible override can still fail autoloading.
  const env={...windowsPowerShellChildEnv(executable,inherited,platform),...requested};
  // A LaunchAgent has no Terminal locale by default. On macOS, libintl may
  // consult CoreFoundation and start threads while a fork-based CLI such as
  // PostgreSQL initializes. Supply a supported UTF-8 fallback for CLI children
  // only; preserve owner/caller LANG, LC_ALL and category-specific preferences.
  if(platform==='darwin'&&!String(env.LANG??'').trim()&&!String(env.LC_ALL??'').trim()&&!Object.hasOwn(requested,'LANG'))env.LANG='en_US.UTF-8';
  const name=path.basename(String(executable)).replace(/\.(cmd|exe)$/i,'').toLowerCase();
  if(!nodeLaunchers.has(name)) return {env,heapLimited:false};
  if(!Number.isInteger(limitMb)||limitMb<256||limitMb>4096)
    throw new AgentError('Managed Node heap limit must be between 256 and 4096 MiB.','PROCESS_RESOURCE_CONFIG_INVALID');

  // Direct flags take precedence over NODE_OPTIONS; reject overrides larger
  // than the owner-configured cap rather than pretending the cap is effective.
  if(name==='node') {
    for(let i=0;i<args.length;i++) {
      const flag=String(args[i]);
      const match=flag.match(/^--max-old-space-size=(\d+)$/);
      const amount=match?Number(match[1]):flag==='--max-old-space-size'?Number(args[i+1]):null;
      if(amount!==null && (!Number.isInteger(amount)||amount>limitMb||amount<1))
        throw new AgentError('A Node heap override exceeds the managed process limit.','PROCESS_RESOURCE_LIMIT');
    }
  }
  const prior=String(env.NODE_OPTIONS??'');
  const stripped=prior.replace(/(?:^|\s)--max-old-space-size(?:=|\s+)\d+(?=\s|$)/g,' ').trim();
  env.NODE_OPTIONS=[stripped,'--max-old-space-size='+limitMb].filter(Boolean).join(' ');
  return {env,heapLimited:true,heapLimitMb:limitMb};
}

export function managedProcessTreeUsage(snapshot, rootPid) {
  const rows=String(snapshot).split(/\r?\n/).flatMap(line=>{
    const m=line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/);
    return m?[{pid:Number(m[1]),ppid:Number(m[2]),rssKiB:Number(m[3]),pgid:m[4]?Number(m[4]):null}]:[];
  });
  const children=new Map();
  const byPid=new Map();
  for(const row of rows) {
    byPid.set(row.pid,row);
    if(!children.has(row.ppid))children.set(row.ppid,[]);
    children.get(row.ppid).push(row.pid);
  }
  const group=rows.filter(x=>x.pgid===rootPid).map(x=>x.pid);
  if(!byPid.has(rootPid)&&!group.length)return {processCount:0,rssMiB:0,rootPresent:false};
  const queue=[...(byPid.has(rootPid)?[rootPid]:[]),...group],seen=new Set();
  let rssKiB=0;
  while(queue.length) {
    const pid=queue.shift();
    if(seen.has(pid))continue;
    seen.add(pid);
    rssKiB+=byPid.get(pid)?.rssKiB??0;
    for(const child of children.get(pid)??[])queue.push(child);
  }
  return {processCount:seen.size,rssMiB:Math.ceil(rssKiB/1024),rootPresent:true};
}
