import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Reproduce each source baseline independently. This script never installs the
// service, enables Full, calls a cloud API, or performs a real email send.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const evidence = path.join(root, 'docs/evidence/2026-10-15');
await fs.mkdir(evidence, { recursive: true });
const runs = [];
for (const [name, cwd] of [
  ['multiclient-bfc1284', path.join(root, 'agent')],
  ['owner-wip-snapshot', path.join(root, '.audit-snapshots/owner/agent')]
]) {
  const files = (await fs.readdir(path.join(cwd, 'tests')))
    .filter(x => x.endsWith('.test.mjs')).sort().map(x => 'tests/' + x);
  const state = await fs.mkdtemp(path.join(os.tmpdir(), 'pc-baseline-audit-'));
  const env = {};
  for (const key of ['PATH','HOME','TMPDIR','USER','LOGNAME','LANG','LC_ALL','SHELL']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  Object.assign(env, { AGENT_MODE:'developer', AGENT_STATE_DIR:state,
    ACCESS_SCOPE:'home', LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'', LOCAL_MCP_TOKEN:'' });
  const startedAt = new Date().toISOString();
  const outcome = await new Promise(resolve => {
    const child = spawn(process.execPath, ['--test', ...files], {
      cwd, env, detached:true, stdio:['ignore','pipe','pipe']
    });
    let stdout='', stderr='', timedOut=false;
    const limit = 2 * 1024 * 1024;
    child.stdout.on('data', x => { stdout = (stdout + x).slice(-limit); });
    child.stderr.on('data', x => { stderr = (stderr + x).slice(-limit); });
    const timer = setTimeout(() => {
      timedOut=true;
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
      setTimeout(() => {try {process.kill(-child.pid,'SIGKILL');} catch {}},1000).unref();
    }, 45000);
    child.on('error', error => {clearTimeout(timer);resolve({stdout,stderr,error:error.code??'SPAWN_FAILED',exitCode:null,timedOut});});
    child.on('close', (exitCode,signal) => {clearTimeout(timer);resolve({stdout,stderr,exitCode,signal,timedOut});});
  });
  const counters={};
  for (const key of ['tests','pass','fail','cancelled','skipped','todo']) {
    const m = outcome.stdout.match(new RegExp('(?:^|\\n)[^\\n]*?\\b'+key+' (\\d+)(?:\\r?\\n|$)'));
    counters[key]=m?Number(m[1]):null;
  }
  const report={name,startedAt,finishedAt:new Date().toISOString(),nodeVersion:process.version,
    sourceHead:name==='multiclient-bfc1284'?'bfc12845bcb153559d453494b73cce5b22548e18':'a84f0ad9e70873919e21c5408e9422739127bb08 + recorded WIP hashes',
    cwd,command:['node','--test',...files],excludedTestFiles:[],
    nativeHelper:name==='owner-wip-snapshot'?'copied hash-matched build; no enrollment':'not built in isolated worktree',
    ...outcome,counters};
  await fs.writeFile(path.join(evidence,name+'-baseline.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({name,exitCode:outcome.exitCode,timedOut:outcome.timedOut,counters,excludedTestFiles:[]}));
  runs.push({name,exitCode:outcome.exitCode,timedOut:outcome.timedOut,counters});
  await fs.rm(state,{recursive:true,force:true});
}
await fs.writeFile(path.join(evidence,'baseline-summary.json'),JSON.stringify({capturedAt:new Date().toISOString(),runs},null,2)+'\n');
process.exitCode=runs.some(x=>x.exitCode!==0||x.timedOut)?1:0;
