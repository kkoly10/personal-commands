// CI-only startup probe. It uses a new temporary profile and about:blank,
// never an owner profile or website, to expose a runner launch failure.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {chromiumExecutable} from '../src/browser/chromium.mjs';

const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-ci-'));
const profile=path.join(root,'profile');
const reportPath=path.resolve('output/browser-ci/startup-diagnostic.json');
await fs.mkdir(profile);
const args=[
  '--user-data-dir='+profile,
  '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=0',
  '--enable-automation',
  '--force-renderer-accessibility=complete',
  '--no-first-run',
  '--no-default-browser-check',
  '--window-size=1200,800',
  '--headless=new',
  'about:blank'
];
const executable=await chromiumExecutable();
const child=spawn(executable,args,{detached:true,stdio:['ignore','ignore','pipe']});
let stderr='',spawnError=null,portSeen=false;
child.once('error',error=>{spawnError=error.code??error.message;});
child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-8192);});
try{
  for(let i=0;i<100;i++){
    const port=await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8').catch(()=>null);
    if(port&&/^[1-9]\d*\r?\n\/devtools\/browser\//.test(port)){portSeen=true;break;}
    if(spawnError||child.exitCode!==null||child.signalCode!==null)break;
    await delay(100);
  }
}finally{
  if(child.pid){try{process.kill(-child.pid,'SIGTERM');}catch{}}
  for(let i=0;i<20&&child.exitCode===null&&child.signalCode===null;i++)await delay(100);
  if(child.pid&&child.exitCode===null&&child.signalCode===null){try{process.kill(-child.pid,'SIGKILL');}catch{}}
  const report={executable,portSeen,spawnError,exitCode:child.exitCode,signalCode:child.signalCode,stderr:stderr.replaceAll(root,'<CI_PROFILE>').slice(-4096)};
  await fs.mkdir(path.dirname(reportPath),{recursive:true});
  await fs.writeFile(reportPath,JSON.stringify(report,null,2)+'\n');
  await fs.rm(root,{recursive:true,force:true});
  if(!portSeen){process.stderr.write('CI Chromium did not publish DevToolsActivePort; see startup-diagnostic.json artifact.\n');process.exitCode=1;}
}
