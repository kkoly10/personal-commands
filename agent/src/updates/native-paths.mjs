import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {updateError} from './prototype-manifest.mjs';

const fail=code=>{throw updateError(code);};
let selected=null;
// Called only during trusted host-child initialization, before providers exist.
// Offered packages never choose a native executable's identity/path.
export function configureRetainedNativePaths(pins){
 if(pins===undefined||pins===null)return;
 if(selected)fail('NATIVE_PATHS_ALREADY_CONFIGURED');
 if(!pins||typeof pins.root!=='string'||!path.isAbsolute(pins.root)||!Array.isArray(pins.files)||!pins.files.length||pins.files.length>32)fail('NATIVE_PATH_PINS_INVALID');
 const rows=new Map();
 for(const row of pins.files){if(typeof row.path!=='string'||!row.path||path.isAbsolute(row.path)||row.path.includes('\\')||row.path.split('/').some(part=>!part||part==='.'||part==='..')||!/^[a-f0-9]{64}$/.test(row.sha256??'')||!Number.isSafeInteger(row.size)||row.size<0||rows.has(row.path))fail('NATIVE_PATH_PINS_INVALID');rows.set(row.path,Object.freeze({...row}));}
 selected={root:path.resolve(pins.root),rows};
}
export async function retainedNativePath(name,defaultRoot){
 if(!selected)return path.join(defaultRoot,name);
 const row=selected.rows.get(name);if(!row)fail('NATIVE_PATH_NOT_PINNED');
 let directory=selected.root;
 for(;;){const st=await fs.lstat(directory);if(!st.isDirectory()||st.isSymbolicLink())fail('NATIVE_PATH_ROOT_CHANGED');const parent=path.dirname(directory);if(parent===directory)break;directory=parent;}
 const file=path.join(selected.root,name),before=await fs.lstat(file);
 if(!before.isFile()||before.isSymbolicLink()||before.size!==row.size)fail('NATIVE_PATH_CONTENT_CHANGED');
 // Check intermediate native/ and bin/ folders as well as the configured root.
 directory=path.dirname(file);while(directory!==selected.root){const stat=await fs.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink())fail('NATIVE_PATH_ROOT_CHANGED');directory=path.dirname(directory);}
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
 try{
  const opened=await handle.stat();if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)fail('NATIVE_PATH_CONTENT_CHANGED');
  const digest=createHash('sha256').update(await handle.readFile()).digest('hex'),after=await handle.stat(),current=await fs.lstat(file);
  if(digest!==row.sha256||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs||current.dev!==before.dev||current.ino!==before.ino||current.isSymbolicLink())fail('NATIVE_PATH_CONTENT_CHANGED');
 }finally{await handle.close();}
 return file;
}
export async function retainedNativeRoot(name,defaultRoot){
 await retainedNativePath(name,defaultRoot);return selected?.root??defaultRoot;
}
export function retainedNativeEnvironment(){
 return {PC_RETAINED_NATIVE_PINS:selected?JSON.stringify({root:selected.root,files:[...selected.rows.values()]}):undefined};
}
