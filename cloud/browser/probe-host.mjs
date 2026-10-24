import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const root=process.argv[2]??'/opt/personal-commands-browser';
if(!/^\/opt\/personal-commands-browser(?:-[a-f0-9]{7,40})?$/.test(root))throw Error('Worker release path changed');
const workingDirectory=execFileSync('systemctl',['show','pc-browser-worker.service','--property=WorkingDirectory','--value'],{encoding:'utf8'}).trim(),workerPid=Number(execFileSync('systemctl',['show','pc-browser-worker.service','--property=MainPID','--value'],{encoding:'utf8'}).trim());
if(workingDirectory!==root+'/agent'||!Number.isSafeInteger(workerPid)||workerPid<1||await fs.realpath('/proc/'+workerPid+'/cwd')!==workingDirectory)throw Error('Running service source does not match the manifest root');
const manifest=JSON.parse(await fs.readFile(root+'/BROWSER-WORKER.json','utf8'));
for(const row of manifest.files){const target=path.resolve(root,row.path);if(!target.startsWith(root+'/agent/'))throw Error('Manifest path changed');if(createHash('sha256').update(await fs.readFile(target)).digest('hex')!==row.sha256)throw Error('Worker source changed');}
const processes=[];
for(const pid of await fs.readdir('/proc')){if(!/^\d+$/.test(pid))continue;try{const args=(await fs.readFile('/proc/'+pid+'/cmdline','utf8')).split('\0'),status=await fs.readFile('/proc/'+pid+'/status','utf8');processes.push({pid:Number(pid),parent:Number(status.match(/^PPid:\s+(\d+)/m)?.[1]),args,status});}catch{}}
// Renderer/zygote command lines need not repeat the browser's profile flag.
// Anchor in that exact owned profile and follow the observed process tree.
const owned=new Set(processes.filter(p=>p.args.some(a=>a.startsWith('--user-data-dir=/var/lib/personal-commands-browser/runtime/managed-browser/'))).map(p=>p.pid));let grew=true;
while(grew){grew=false;for(const p of processes)if(owned.has(p.parent)&&!owned.has(p.pid)){owned.add(p.pid);grew=true;}}
const roles=new Map();let sandboxDisabled=false,identityVerified=false;
const {BrowserConnection}=await import(pathToFileURL(root+'/agent/src/platform/windows-browser.mjs'));
const profiles='/var/lib/personal-commands-browser/runtime/managed-browser';
for(const name of await fs.readdir(profiles)){if(!/^[a-f0-9]{64}$/.test(name))continue;let record;try{record=JSON.parse(await fs.readFile(profiles+'/'+name+'/process.json','utf8'));}catch{continue;}
 if(!owned.has(record.pid))continue;const endpoint=new URL(record.endpoint);if(endpoint.protocol!=='ws:'||endpoint.hostname!=='127.0.0.1'||!/^\/devtools\/browser\/[\w-]+$/.test(endpoint.pathname))throw Error('Browser endpoint identity changed');
 const connection=await BrowserConnection.open(endpoint.href);try{const line=await connection.send('Browser.getBrowserCommandLine'),info=await connection.send('SystemInfo.getProcessInfo');if(!line.arguments.includes('--user-data-dir='+profiles+'/'+name+'/profile')||!info.processInfo.some(p=>p.type==='browser'&&p.id===record.pid))throw Error('Browser identity changed');identityVerified=true;sandboxDisabled||=line.arguments.includes('--no-sandbox');for(const p of info.processInfo)roles.set(p.id,p.type);}finally{connection.close();}
}
const chrome=processes.filter(p=>owned.has(p.pid)).map(({pid,status})=>({pid,role:roles.get(pid)??'helper',uid:Number(status.match(/^Uid:\s+(\d+)/m)?.[1]),seccomp:Number(status.match(/^Seccomp:\s+(\d+)/m)?.[1]),noNewPrivileges:Number(status.match(/^NoNewPrivs:\s+(\d+)/m)?.[1])}));
const testAs=(user,args)=>{try{execFileSync('runuser',['-u',user,'--','test',...args],{stdio:'pipe'});return true;}catch{return false;}};
const isolation={browserCannotReadRelaySecret:testAs('pc-browser',['!','-r','/var/lib/personal-commands-relay/config.json']),relayCannotReadDeviceCredential:testAs('pc-relay',['!','-r','/var/lib/personal-commands-browser/device/connection.json']),browserCannotWriteServiceCode:testAs('pc-browser',['!','-w',root+'/agent/src'])};
const qualified=identityVerified&&!sandboxDisabled&&chrome.some(p=>p.role==='renderer')&&!chrome.some(p=>p.uid===0)&&!chrome.some(p=>p.role==='renderer'&&(p.seccomp!==2||p.noNewPrivileges!==1))&&Object.values(isolation).every(Boolean);
console.log(JSON.stringify({at:new Date().toISOString(),qualified,workerPid,workerSourceCommit:manifest.sourceCommit,manifestFilesVerified:manifest.files.length,runningSourceVerified:true,identityVerified,sandboxDisabled,roleSource:'OWNED_CDP_PROCESS_INFO_WITH_PROFILE_AND_PID_CHECK',chrome,isolation,commercialTenantIsolationQualified:false}));
if(!qualified)process.exitCode=1;
