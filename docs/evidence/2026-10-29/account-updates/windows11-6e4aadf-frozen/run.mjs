import fs from 'node:fs/promises';
import {openSync,closeSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root='C:/Users/Komlan/Documents/New project/personal-commands-pr49-review',agent=path.join(root,'agent'),evidence=fileURLToPath(new URL('.',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function source(){const files=execFileSync('git',['ls-files','-z','agent'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean),rows=[];for(const file of files)rows.push({file,sha256:hash(await fs.readFile(path.join(root,file)))});return rows;}
if(git('rev-parse','HEAD')!=='6e4aadf3849dcb20495dadc630480aa627b898fe')throw Error('CHECKPOINT_MISMATCH');
const before=await source(),start=new Date().toISOString();
await fs.writeFile(path.join(evidence,'source-before.json'),JSON.stringify({commit:git('rev-parse','HEAD'),tree:git('rev-parse','HEAD^{tree}'),start,node:process.version,nodeSha256:hash(await fs.readFile(process.execPath)),platform:process.platform,arch:process.arch,lockSha256:hash(await fs.readFile(path.join(agent,'package-lock.json'))),processHostSha256:hash(await fs.readFile(path.join(agent,'bin/windows/ProcessHost.exe'))),cloudLockSha256:hash(await fs.readFile(path.join(root,'cloud/connection/package-lock.json'))),nativeHelpers:Object.fromEntries(await Promise.all(['DesktopAgent','ProcessHost','MeshKvmHost','UtilityAgent'].map(async name=>[name,hash(await fs.readFile(path.join(agent,'bin/windows',name+'.exe')))]))),files:before},null,2),{flag:'wx'});
const out=openSync(path.join(evidence,'full.stdout.tap'),'wx'),err=openSync(path.join(evidence,'full.stderr.log'),'wx');
const child=spawn(process.execPath,['scripts/run-tests.mjs'],{cwd:agent,stdio:['ignore',out,err],windowsHide:true});
closeSync(out);closeSync(err);console.log(JSON.stringify({started:true,pid:child.pid,evidence,start}));
const exit=await new Promise(resolve=>{child.once('error',error=>resolve({code:null,errorCode:error.code}));child.once('close',(code,signal)=>resolve({code,signal}));});
const after=await source(),changed=after.filter((row,i)=>row.sha256!==before[i]?.sha256||row.file!==before[i]?.file);
await fs.writeFile(path.join(evidence,'source-after.json'),JSON.stringify(after,null,2),{flag:'wx'});
const stdout=await fs.readFile(path.join(evidence,'full.stdout.tap')),stderr=await fs.readFile(path.join(evidence,'full.stderr.log'));
const result={...exit,commit:git('rev-parse','HEAD'),start,end:new Date().toISOString(),trackedAgentSourceUnchanged:changed.length===0&&before.length===after.length,changed,stdoutSha256:hash(stdout),stderrSha256:hash(stderr)};
await fs.writeFile(path.join(evidence,'result.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));console.log(stdout.toString().split('\n').slice(-18).join('\n'));process.exitCode=exit.code===0&&result.trackedAgentSourceUnchanged?0:1;
