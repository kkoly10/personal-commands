import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {AgentError} from './errors.mjs';

const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function digests(root){
 const source=path.join(root,'native/macos/PtyRelay.c');
 const binary=path.join(root,'bin/pc-pty-relay');
 const stat=await fs.lstat(binary);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o111)===0)throw Error('PTY binary invalid');
 return {sourceSha256:sha256(await fs.readFile(source)),binarySha256:sha256(await fs.readFile(binary))};
}
export async function recordPtyBuild(root){
 const value=await digests(root);
 await fs.writeFile(path.join(root,'bin/pty-build.json'),JSON.stringify(value),{mode:0o600});
}
export async function assertPtyBuild(root){
 try{
  const expected=JSON.parse(await fs.readFile(path.join(root,'bin/pty-build.json'),'utf8'));
  const actual=await digests(root);
  if(expected.sourceSha256!==actual.sourceSha256||expected.binarySha256!==actual.binarySha256)throw Error();
 }catch{
  throw new AgentError('PTY helper is missing or stale. Run npm run build:native before installation or PTY terminal use.','PTY_BUILD_STALE');
 }
}
