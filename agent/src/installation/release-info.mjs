import fs from 'node:fs/promises';
import path from 'node:path';
import {fail} from './release-kit.mjs';
export async function readReleaseInfo(root) {
  try {
    const p=path.join(root,'RELEASE.json');const st=await fs.lstat(p);
    if(!st.isFile()||st.isSymbolicLink()||st.size>5*1024*1024)fail('RELEASE_METADATA_INVALID');
    const m=JSON.parse(await fs.readFile(p,'utf8'));
    if(m.schemaVersion!==1||!/^[a-f0-9]{40}$/.test(m.sourceCommit)||!/^[a-f0-9]{64}$/.test(m.treeDigest))fail('RELEASE_METADATA_INVALID');
    return {sourceCommit:m.sourceCommit,treeDigest:m.treeDigest,createdAt:m.createdAt};
  }catch(e){if(e.code==='ENOENT')return null;fail('RELEASE_METADATA_INVALID');}
}
