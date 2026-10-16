import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import os from 'node:os';

const sha=data=>createHash('sha256').update(data).digest('hex');
const SOURCE_FILES=[
 ['sourceSha256','native/PersonalCommandsLauncher.swift'],
 ['binarySha256','bin/Personal Commands.app/Contents/MacOS/PersonalCommandsLauncher'],
 ['plistSha256','bin/Personal Commands.app/Contents/Info.plist'],
 ['appIconSha256','bin/Personal Commands.app/Contents/Resources/AppIcon.icns']
];

export async function launcherBuildVerified(root) {
  try{
    if(process.platform!=='darwin')return true;
    const m=JSON.parse(await fs.readFile(path.join(root,'bin/launcher-build.json'),'utf8'));
    if(m.version!==1)return false;
    for(const [key,p] of SOURCE_FILES){
      const file=path.join(root,p),stat=await fs.lstat(file);
      if(!stat.isFile()||stat.isSymbolicLink()||sha(await fs.readFile(file))!==m[key])return false;
    }
    return true;
  }catch{return false;}
}

export async function installStableLauncher({
  sourceRoot,applications=path.join(os.homedir(),'Applications'),
  backupRoot=path.join(os.homedir(),'Library/Application Support/PersonalCommandsReleases/launcher-backups'),
  verify=launcherBuildVerified
}) {
  if(!await verify(sourceRoot))throw Object.assign(Error('Launcher build mismatch'),{code:'LAUNCHER_BUILD_UNVERIFIED'});
  const incoming=path.join(sourceRoot,'bin/Personal Commands.app');
  const dest=path.join(applications,'Personal Commands.app');
  await fs.mkdir(applications,{recursive:true});
  const exists=await fs.lstat(dest).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(exists){
    if(!exists.isDirectory()||exists.isSymbolicLink())throw Object.assign(Error('Existing app not managed'),{code:'LAUNCHER_APP_NAME_CONFLICT'});
    const info=await fs.readFile(path.join(dest,'Contents/Info.plist'),'utf8').catch(()=>null);
    if(!info?.includes('<string>com.personalcommands.launcher</string>'))
      throw Object.assign(Error('Existing app not ours'),{code:'LAUNCHER_APP_NAME_CONFLICT'});
  }
  const stage=path.join(applications,'.personal-commands-'+randomUUID()+'.app');
  const backup=path.join(backupRoot,new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID()+'.app');
  await fs.cp(incoming,stage,{recursive:true,force:false,errorOnExist:true});
  let saved=false;
  try{
    if(exists){
      await fs.mkdir(backupRoot,{recursive:true,mode:0o700});
      await fs.rename(dest,backup);saved=true;
    }
    await fs.rename(stage,dest);
    const binary=await fs.lstat(path.join(dest,'Contents/MacOS/PersonalCommandsLauncher'));
    if(!binary.isFile())throw Object.assign(Error('Launch binary missing'),{code:'LAUNCHER_INSTALL_INVALID'});
    return {ok:true,app:dest,existingReplaced:Boolean(exists),previousBackup:saved?backup:null};
  }catch(error){
    await fs.rm(stage,{recursive:true,force:true}).catch(()=>{});
    if(saved){
      await fs.rm(dest,{recursive:true,force:true}).catch(()=>{});
      await fs.rename(backup,dest);
    }else if(!exists){
      await fs.rm(dest,{recursive:true,force:true}).catch(()=>{});
    }
    throw error;
  }
}
