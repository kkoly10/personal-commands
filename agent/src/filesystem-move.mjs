import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {AgentError} from './errors.mjs';
import {syncDirectory} from './state-file-platform.mjs';
import {pathDigest} from './path-digest.mjs';

const fail=(code,details)=>{throw new AgentError(code.replaceAll('_',' '),code,details);};
const exists=async p=>fs.lstat(p).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
const identity=s=>s?{dev:s.dev,ino:s.ino,size:s.size,modifiedAt:s.mtimeMs,directory:s.isDirectory()}:null;
const matches=(s,expected)=>Boolean(s&&expected&&s.dev===expected.dev&&s.ino===expected.ino&&s.size===expected.size&&s.mtimeMs===expected.modifiedAt&&s.isDirectory()===expected.directory);
const contains=(a,b)=>{const r=path.relative(a,b);return r===''||r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);};
async function save(file,value){const temporary=file+'.tmp-'+randomUUID();let h;try{h=await fs.open(temporary,'wx',0o600);await h.writeFile(JSON.stringify(value));await h.sync();await h.close();h=null;await fs.rename(temporary,file);await syncDirectory(path.dirname(file));}finally{await h?.close();await fs.rm(temporary,{force:true}).catch(()=>{});}}

// Existing destinations are retained by rename until publication/readback is
// confirmed. A durable record makes a crash between the renames recoverable.
// Cross-device rename failures roll back; they never delete either original.
export async function movePath({source,destination,overwrite,stateDir,ownerClientId='legacy-mcp'}, {rename=fs.rename,link=fs.link,fault=async()=>{},assertActive=async()=>{}}={}){
 await assertActive();
 if(source===destination){if(!await exists(source))fail('PATH_NOT_FOUND');return {source,destination,moved:true,verified:true,unchanged:true};}
 if(contains(source,destination)||contains(destination,source))fail('FILESYSTEM_PATH_OVERLAP');
 const key=createHash('sha256').update(ownerClientId+'\0'+source+'\0'+destination).digest('hex');
 const dir=path.join(stateDir,'file-moves');await fs.mkdir(dir,{recursive:true,mode:0o700});
 const journal=path.join(dir,key+'.json');
 let record;
 try{const st=await fs.lstat(journal);if(!st.isFile()||st.isSymbolicLink()||st.size>16384)fail('FILESYSTEM_MOVE_HISTORY_CORRUPT');record=JSON.parse(await fs.readFile(journal,'utf8'));}
 catch(e){if(e.code!=='ENOENT')fail('FILESYSTEM_MOVE_HISTORY_CORRUPT');}
 const cleanup=async()=>{await fs.rm(journal,{force:true});await syncDirectory(dir);};
 if(record){
  if(record.version!==1||record.source!==source||record.destination!==destination||record.backup!==path.join(path.dirname(destination),'.pc-move-'+key))fail('FILESYSTEM_MOVE_HISTORY_CORRUPT');
  const [s,d,b]=await Promise.all([exists(source),exists(destination),exists(record.backup)]);
  if(matches(d,record.sourceIdentity)&&(!s||!record.sourceIdentity.directory&&matches(s,record.sourceIdentity))){
   if(record.sourceTreeDigest&&(await pathDigest(destination)).sha256!==record.sourceTreeDigest)fail('FILESYSTEM_MOVE_TARGET_CHANGED',{journal,backup:record.backup});
   if(b&&!matches(b,record.destinationIdentity))fail('FILESYSTEM_MOVE_TARGET_CHANGED',{journal,backup:record.backup});
   if(b&&record.destinationTreeDigest&&(await pathDigest(record.backup)).sha256!==record.destinationTreeDigest)fail('FILESYSTEM_MOVE_TARGET_CHANGED',{journal,backup:record.backup});
   await assertActive();if(s)await fs.unlink(source);
   if(b)await fs.rm(record.backup,{recursive:true});await cleanup();
   return {source,destination,moved:true,verified:true,reconciled:true};
  }
  if(matches(s,record.sourceIdentity)&&!d&&matches(b,record.destinationIdentity)){
   await rename(record.backup,destination);await cleanup();
   return {source,destination,moved:false,verified:false,status:'rolled_back',retrySafe:true,reconciled:true};
  }
  if(matches(s,record.sourceIdentity)&&matches(d,record.destinationIdentity)&&!b){await cleanup();}
  else fail('FILESYSTEM_MOVE_RECONCILIATION_REQUIRED',{journal,backup:record.backup});
 }
 const sourceStat=await exists(source);if(!sourceStat)fail('PATH_NOT_FOUND');
 await fs.mkdir(path.dirname(destination),{recursive:true});
 const destinationStat=await exists(destination);
 if(destinationStat&&!overwrite)fail('TARGET_EXISTS');
 const backup=path.join(path.dirname(destination),'.pc-move-'+key);
 if(await exists(backup))fail('FILESYSTEM_MOVE_RECONCILIATION_REQUIRED',{backup});
 record={version:1,source,destination,backup,sourceIdentity:identity(sourceStat),sourceTreeDigest:(await pathDigest(source)).sha256,destinationIdentity:identity(destinationStat),destinationTreeDigest:destinationStat?(await pathDigest(destination)).sha256:null};
 await save(journal,record);await fault('prepared');
 let backedUp=false,published=false;
 try{
  await assertActive();if(!matches(await exists(source),record.sourceIdentity)||Boolean(await exists(destination))!==Boolean(destinationStat)||destinationStat&&!matches(await exists(destination),record.destinationIdentity)||(await pathDigest(source)).sha256!==record.sourceTreeDigest||destinationStat&&(await pathDigest(destination)).sha256!==record.destinationTreeDigest)fail('FILESYSTEM_MOVE_TARGET_CHANGED');
  if(destinationStat){await rename(destination,backup);backedUp=true;await syncDirectory(path.dirname(destination));}
  await fault('backed_up');
  await assertActive();
  // Recheck after the backup rename. An unrelated new destination must survive.
  if(await exists(destination))fail('FILESYSTEM_MOVE_TARGET_CHANGED');
  if(sourceStat.isFile()){
   // link is exclusive: a destination created after the last observation is
   // never overwritten. Unlink only the still-identical original pathname.
   await link(source,destination);published=true;await fault('linked');
   await assertActive();if(!matches(await exists(source),record.sourceIdentity)||(await pathDigest(source)).sha256!==record.sourceTreeDigest)fail('FILESYSTEM_MOVE_TARGET_CHANGED');
   await fs.unlink(source);
  }else{
   // A non-empty concurrently created directory cannot be replaced by rename.
   await rename(source,destination);published=true;
  }
  await syncDirectory(path.dirname(destination));await fault('published');
  if(!matches(await exists(destination),record.sourceIdentity)||await exists(source)||(await pathDigest(destination)).sha256!==record.sourceTreeDigest)fail('FILESYSTEM_MOVE_TARGET_CHANGED');
  if(backedUp){if(!matches(await exists(backup),record.destinationIdentity)||record.destinationTreeDigest&&(await pathDigest(backup)).sha256!==record.destinationTreeDigest)fail('FILESYSTEM_MOVE_TARGET_CHANGED');await fs.rm(backup,{recursive:true});}
  await cleanup();return {source,destination,moved:true,verified:true};
 }catch(error){
  if(published)throw new AgentError('Move may have committed; inspect/reconcile the same source and destination before another action.','FILESYSTEM_MOVE_OUTCOME_UNCERTAIN',{journal,backup,cause:error.code??'UNKNOWN'});
  if(backedUp){
   if(await exists(destination)||!matches(await exists(backup),record.destinationIdentity))fail('FILESYSTEM_MOVE_RECONCILIATION_REQUIRED',{journal,backup});
   try{await rename(backup,destination);await syncDirectory(path.dirname(destination));}catch{fail('FILESYSTEM_MOVE_RECONCILIATION_REQUIRED',{journal,backup});}
  }
  await cleanup();throw error;
 }
}
