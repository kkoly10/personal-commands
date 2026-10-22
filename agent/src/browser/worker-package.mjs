import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const required=['agent/package.json','agent/package-lock.json','agent/scripts/browser-worker.mjs','agent/src/browser/cloud-worker.mjs','agent/src/browser/viewer.html','agent/protocol/browser-input.v2.schema.json'];

export async function buildBrowserWorkerPackage({repo,output}){
  const git=args=>execFileSync('git',args,{cwd:repo,encoding:'utf8',timeout:15000});
  const sourceCommit=git(['rev-parse','HEAD']).trim();
  if(git(['status','--porcelain']).trim())throw Object.assign(Error(),{code:'BROWSER_PACKAGE_SOURCE_DIRTY'});
  const files=git(['ls-files','-z','--','agent/src','agent/protocol','agent/package.json','agent/package-lock.json','agent/scripts/browser-worker.mjs']).split('\0').filter(Boolean);
  if(required.some(file=>!files.includes(file)))throw Object.assign(Error(),{code:'BROWSER_PACKAGE_SOURCE_MISSING'});
  const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-package-'));
  let destination;
  try{
    const root=path.join(temporary,'payload');await fs.mkdir(root);
    const manifest={schemaVersion:1,role:'browser-only-worker',sourceCommit,createdAt:new Date().toISOString(),linuxQualified:false,digitalOceanQualified:false,mediaQualified:false,files:[]};
    for(const file of files){
      if(!/^agent\/(?:src\/|protocol\/|package(?:-lock)?\.json$|scripts\/browser-worker\.mjs$)/.test(file)||file.split('/').some(p=>p==='..'||p.startsWith('.env')||p==='node_modules'||p==='bin'))throw Object.assign(Error(),{code:'BROWSER_PACKAGE_PATH_INVALID'});
      const source=path.join(repo,file),stat=await fs.lstat(source);if(!stat.isFile())throw Object.assign(Error(),{code:'BROWSER_PACKAGE_FILE_INVALID'});
      const bytes=await fs.readFile(source),target=path.join(root,file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);manifest.files.push({path:file,bytes:bytes.length,sha256:sha(bytes)});
    }
    if(git(['rev-parse','HEAD']).trim()!==sourceCommit||git(['status','--porcelain']).trim())throw Object.assign(Error(),{code:'BROWSER_PACKAGE_SOURCE_CHANGED'});
    for(const row of manifest.files)if(sha(await fs.readFile(path.join(repo,row.path)))!==row.sha256)throw Object.assign(Error(),{code:'BROWSER_PACKAGE_SOURCE_CHANGED'});
    await fs.writeFile(path.join(root,'BROWSER-WORKER.json'),JSON.stringify(manifest,null,2)+'\n');
    const archive=path.join(temporary,'worker.tar.gz');execFileSync('tar',['-czf',archive,'-C',root,'.'],{timeout:30000,stdio:'pipe'});
    const bytes=await fs.readFile(archive);await fs.mkdir(path.dirname(output),{recursive:true});
    destination=await fs.open(output,'wx');await destination.writeFile(bytes);await destination.sync();
    return {sourceCommit,output,bytes:bytes.length,sha256:sha(bytes),files:manifest.files.length,manifestSha256:sha(await fs.readFile(path.join(root,'BROWSER-WORKER.json'))),linuxQualified:false,digitalOceanQualified:false,mediaQualified:false};
  }finally{
    await destination?.close();
    const resolved=path.resolve(temporary),parent=path.resolve(os.tmpdir());
    if(path.dirname(resolved)!==parent||!path.basename(resolved).startsWith('pc-browser-package-'))throw Error('Owned package cleanup path changed');
    await fs.rm(resolved,{recursive:true,force:true});
  }
}
