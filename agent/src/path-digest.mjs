import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {AgentError} from './errors.mjs';
// Hash actual bytes/names/links without following interior symlinks. The same
// content digest applies to a copied tree despite different inodes/timestamps.
export async function pathManifest(root){
 const entries={};let files=0,bytes=0;
 async function walk(file,relative){const before=await fs.lstat(file);entries[relative]={type:before.isDirectory()?'directory':before.isSymbolicLink()?'link':'file'};
  if(before.isSymbolicLink())entries[relative].link=await fs.readlink(file);
  else if(before.isDirectory()){const names=(await fs.readdir(file)).sort();for(const name of names)await walk(path.join(file,name),path.posix.join(relative,name));}
  else if(before.isFile()){const content=createHash('sha256');for await(const chunk of createReadStream(file))content.update(chunk);entries[relative].sha256=content.digest('hex');files++;bytes+=before.size;}
  else throw new AgentError('Special filesystem entry cannot be verified.','FILESYSTEM_ENTRY_UNSUPPORTED');
  const after=await fs.lstat(file);if(before.ino!==after.ino||before.dev!==after.dev||before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw new AgentError('Source changed during observation.','FILESYSTEM_SOURCE_CHANGED');
 }
 await walk(root,'.');return {entries,sha256:manifestDigest(entries),files,bytes};
}
export function manifestDigest(entries){return createHash('sha256').update(JSON.stringify(Object.keys(entries).sort().map(k=>[k,entries[k]]))).digest('hex');}
export async function pathDigest(root){const {entries,...result}=await pathManifest(root);return {...result,digestKind:'PATH_MANIFEST_SHA256'};}
