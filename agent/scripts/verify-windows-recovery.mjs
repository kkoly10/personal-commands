import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const recoveryRelease=Object.freeze({sourceCommit:'0622e00860d56743f3f0671e741483cec9a8a855',treeDigest:'e83abab6ebafd19ea251243680724330e73d59f83e3b420e5b1addea37c7aa07',fileCount:1589});
export async function verifyRecoveryRelease(root,expected=recoveryRelease){
 const absolute=path.resolve(root),real=await fs.realpath(absolute);
 if(real.toLowerCase()!==absolute.toLowerCase())throw Error('RECOVERY_ROOT_ALIAS');
 const manifest=JSON.parse(await fs.readFile(path.join(root,'RELEASE.json'),'utf8'));
 if(manifest.schemaVersion!==1||manifest.sourceCommit!==expected.sourceCommit||manifest.treeDigest!==expected.treeDigest||!Array.isArray(manifest.files)||manifest.files.length!==expected.fileCount||createHash('sha256').update(JSON.stringify(manifest.files)).digest('hex')!==expected.treeDigest)throw Error('RECOVERY_RELEASE_MISMATCH');
 const seen=new Set();
 for(const row of manifest.files){
  if(row.kind!=='file'||typeof row.path!=='string'||!row.path||row.path.includes('\\')||row.path.split('/').some(p=>!p||p==='.'||p==='..'||p.includes(':'))||seen.has(row.path.toLowerCase())||!/^[a-f0-9]{64}$/.test(row.sha256)||!Number.isSafeInteger(row.size)||row.size<0)throw Error('RECOVERY_MANIFEST_INVALID');
  seen.add(row.path.toLowerCase());const target=path.resolve(root,row.path);
  if(!(await fs.realpath(target)).toLowerCase().startsWith(real.toLowerCase()+path.sep))throw Error('RECOVERY_FILE_ALIAS');
  const st=await fs.lstat(target);if(!st.isFile()||st.isSymbolicLink()||st.size!==row.size||createHash('sha256').update(await fs.readFile(target)).digest('hex')!==row.sha256)throw Error('RECOVERY_BYTES_CHANGED');
 }
 return {verified:true,...expected};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await verifyRecoveryRelease(process.argv[2])));}catch(e){console.error(JSON.stringify({verified:false,code:e.message}));process.exitCode=1;}
}
