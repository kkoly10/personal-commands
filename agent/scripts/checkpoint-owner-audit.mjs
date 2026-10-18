import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const manifest=JSON.parse(await fs.readFile(path.join(root,'docs/evidence/2026-10-15/owner-source-snapshot.json'),'utf8'));
const temp=path.join(root,'.audit-snapshots/portable-validation');
await fs.mkdir(temp,{recursive:false});
const before=path.join(temp,'before'),after=path.join(temp,'after');
await fs.mkdir(before);await fs.mkdir(after);
const hash=x=>createHash('sha256').update(x).digest('hex');
const tree=execFileSync('git',['ls-tree','-r','--name-only',manifest.sourceHead],{cwd:root,encoding:'utf8',timeout:10000}).trim().split('\n');
const allowed=p=>/^(agent\/(src|tests|scripts|native|apps)\/.*\.(mjs|swift|py|sh|json)|agent\/package(-lock)?\.json)$/.test(p);
const original=tree.filter(allowed);
for(const p of original){
 const bytes=execFileSync('git',['show',manifest.sourceHead+':'+p],{cwd:root,timeout:10000,maxBuffer:4*1024*1024});
 await fs.mkdir(path.dirname(path.join(before,p)),{recursive:true});await fs.writeFile(path.join(before,p),bytes);
}
for(const file of manifest.files){
 const bytes=await fs.readFile(path.join(root,manifest.snapshotRelativePath,file.path));
 if(hash(bytes)!==file.sha256)throw Error('Snapshot drift: '+file.path);
 await fs.mkdir(path.dirname(path.join(after,file.path)),{recursive:true});await fs.writeFile(path.join(after,file.path),bytes);
}
let patch='';
try{patch=execFileSync('git',['diff','--no-index','--no-renames','--','before','after'],{cwd:temp,encoding:'utf8',timeout:20000,maxBuffer:8*1024*1024});}
catch(error){if(error.status!==1)throw error;patch=String(error.stdout);}
patch=patch.replaceAll('a/before/','a/').replaceAll('b/after/','b/').replaceAll('a/after/','a/').replaceAll('b/before/','b/');
const destination=path.join(root,'docs/evidence/2026-10-15/owner-work-in-progress.patch');
await fs.writeFile(destination,patch,{flag:'wx'});
execFileSync('git',['init','--quiet'],{cwd:before,timeout:10000});
execFileSync('git',['apply','--check',destination],{cwd:before,timeout:10000});
execFileSync('git',['apply',destination],{cwd:before,timeout:10000});
for(const file of manifest.files){if(hash(await fs.readFile(path.join(before,file.path)))!==file.sha256)throw Error('Patch verification mismatch: '+file.path);}
const report={base:manifest.sourceHead,patch:'docs/evidence/2026-10-15/owner-work-in-progress.patch',
 patchSha256:hash(patch),sourceFilesVerified:manifest.files.length,verifiedAt:new Date().toISOString(),
 scope:'Code/text source only; no .env, credentials, generated native binaries or installed settings.',
 note:'Portable preservation of frozen WIP; not a merge or deployment approval.'};
await fs.writeFile(path.join(root,'docs/evidence/2026-10-15/owner-checkpoint-verification.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
