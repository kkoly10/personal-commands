import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';

export function controlBundle(root) {
  return path.join(root,'bin/Personal Commands Control.app');
}

export async function replaceOwnedDesktopShortcut({
  previousRoot,releaseRoot,
  desktop=path.join(os.homedir(),'Desktop')
}) {
  const name=path.join(desktop,'Personal Commands.app');
  const next=controlBundle(releaseRoot);
  const previous=controlBundle(previousRoot);
  const rootInfo=await fs.lstat(next);
  if(!rootInfo.isDirectory()||rootInfo.isSymbolicLink())
    throw Object.assign(new Error('Expected a real installed control application.'),{code:'CONTROL_APP_MISSING'});
  let original=null;
  try {
    const s=await fs.lstat(name);
    if(!s.isSymbolicLink())return {status:'preserved_unmanaged',path:name};
    original=await fs.readlink(name);
    if(original!==previous && original!==next)
      return {status:'preserved_unmanaged',path:name};
  }catch(e){if(e.code!=='ENOENT')throw e;}
  if(original===next)return {status:'already_current',path:name};
  const tmp=path.join(desktop,'.personal-commands-shortcut-'+randomUUID());
  try {
    await fs.symlink(next,tmp,'dir');
    // POSIX rename replaces only the managed symlink, never its target.
    await fs.rename(tmp,name);
  } finally {await fs.rm(tmp,{force:true}).catch(()=>{});}
  if(await fs.readlink(name)!==next)
    throw Object.assign(new Error('Shortcut verification failed.'),{code:'CONTROL_SHORTCUT_UNVERIFIED'});
  return {status:original?'updated':'created',path:name,previousTarget:original??null};
}

export async function restoreOwnedDesktopShortcut({releaseRoot,previousRoot,desktop=path.join(os.homedir(),'Desktop')}) {
  const oldControl=controlBundle(previousRoot);
  try {await fs.access(oldControl);}
  catch {
    const link=path.join(desktop,'Personal Commands.app');
    try {
      const st=await fs.lstat(link);
      if(st.isSymbolicLink()&&await fs.readlink(link)===controlBundle(releaseRoot)){
        await fs.unlink(link);
        return {status:'removed_new_only'};
      }
    } catch(error){if(error?.code!=='ENOENT')throw error;}
    return {status:'no_previous_shortcut'};
  }
  return replaceOwnedDesktopShortcut({previousRoot:releaseRoot,releaseRoot:previousRoot,desktop});
}

export async function retireObsoleteOwnerShortcut({
  desktop=path.join(os.homedir(),'Desktop'),
  releaseParent=path.join(os.homedir(),'Library/Application Support/PersonalCommandsReleases/releases')
}={}) {
  const file=path.join(desktop,'Personal Commands Owner.app');
  let st;
  try {st=await fs.lstat(file);}catch(e){if(e.code==='ENOENT')return {status:'already_absent'};throw e;}
  if(!st.isSymbolicLink())return {status:'preserved_unmanaged'};
  const target=await fs.readlink(file);
  const relative=path.relative(releaseParent,target).split(path.sep).join('/');
  if(!/^[a-f0-9]{40}\/bin\/Personal Commands Owner\.app$/.test(relative))
    return {status:'preserved_unmanaged'};
  await fs.unlink(file); // Only the exact obsolete symlink, never the old release.
  return {status:'retired_legacy_shortcut'};
}
