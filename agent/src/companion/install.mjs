import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../device-authority.mjs';
import {atomicPrivateWrite,fail} from '../installation/release-kit.mjs';
import {verifyCompanion} from './package.mjs';

const run=promisify(execFile);
const version=/^[a-f0-9]{40}-[a-f0-9]{64}$/;
const contains=(parent,child)=>{const r=path.relative(parent,child);return r===''||!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep);};
const exists=async file=>fs.lstat(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
const idOf=v=>v.sourceCommit+'-'+v.treeDigest;
const releasePath=(root,id)=>path.join(root,'releases',id);
const launcher=`#!/bin/sh
set -eu
pc_install_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
pc_selected_root=$(CDPATH= cd -- "$pc_install_root/current" && pwd -P)
if [ "$#" -eq 1 ] && { [ "$1" = client-config ] || [ "$1" = attach-config ]; }; then
  pc_client_mode=local
  if [ "$1" = attach-config ]; then pc_client_mode=attach; fi
  exec "$pc_selected_root/runtime/node" -e 'console.log(JSON.stringify({mcpServers:{"personal-commands":{command:process.argv[1],args:[process.argv[2]]}}},null,2))' "$pc_install_root/personal-commands" "$pc_client_mode"
fi
exec "$pc_selected_root/personal-commands" "$@"
`;

// Explicit owned directory, never an implicit production installation. This
// layer selects development packages on NEXT launch; it does not replace a
// running executor, install a service, migrate state or grant permissions.
async function destinationRoot(destination){
 if(process.platform!=='darwin')fail('COMPANION_INSTALL_MAC_REQUIRED');
 if(typeof destination!=='string'||!path.isAbsolute(destination)||/[\x00-\x1f]/.test(destination))fail('COMPANION_INSTALL_ROOT_INVALID');
 const direct=await exists(destination);
 if(direct&&(!direct.isDirectory()||direct.isSymbolicLink()))fail('COMPANION_INSTALL_ROOT_INVALID');
 let ancestor=path.resolve(destination),suffix=[];
 while(!await exists(ancestor)){suffix.unshift(path.basename(ancestor));ancestor=path.dirname(ancestor);}
 return path.join(await fs.realpath(ancestor),...suffix);
}
async function syncDirectory(root){const h=await fs.open(root,'r');try{await h.sync();}finally{await h.close();}}
async function writeRecord(root,record){await atomicPrivateWrite(path.join(root,'INSTALLATION.json'),JSON.stringify(record,null,2)+'\n');await syncDirectory(root);}
function withEvent(record,phase){return {...record,events:[...(record.events??[]).slice(-19),{phase,at:new Date().toISOString()}]};}
async function selector(root){
 const file=path.join(root,'current'),st=await exists(file);if(!st)return null;
 if(!st.isSymbolicLink())fail('COMPANION_INSTALL_SELECTOR_INVALID');
 const value=await fs.readlink(file);
 if(!/^releases\/[a-f0-9]{40}-[a-f0-9]{64}$/.test(value))fail('COMPANION_INSTALL_SELECTOR_INVALID');
 return value.slice('releases/'.length);
}
async function openStore(root,{create=false}={}){
 const file=path.join(root,'INSTALLATION.json'),st=await exists(file);
 if(!st){
  const rootExists=await exists(root);
  if(!create||rootExists&&(await fs.readdir(root)).length)fail('COMPANION_INSTALL_UNMANAGED_DIRECTORY');
  // Initialize privately, then publish the WHOLE layout. Even a crash during
  // the first record write must not strand a partial, unmanaged destination.
  const initial=root+'.initializing-'+randomUUID();await fs.mkdir(initial,{mode:0o700});
  try{
   await fs.mkdir(path.join(initial,'releases'),{mode:0o700});
   await fs.writeFile(path.join(initial,'personal-commands'),launcher,{flag:'wx',mode:0o755});
   await writeRecord(initial,withEvent({schemaVersion:1,kind:'development-companion',current:null,previous:null,pending:null,events:[]},'initialized'));
   await fs.rename(initial,root);await syncDirectory(path.dirname(root));
  }finally{await fs.rm(initial,{recursive:true,force:true});}
 }else if(!st.isFile()||st.isSymbolicLink()||st.size>65536)fail('COMPANION_INSTALL_RECORD_INVALID');
 let record;try{record=JSON.parse(await fs.readFile(file,'utf8'));}catch{fail('COMPANION_INSTALL_RECORD_INVALID');}
 const validId=x=>x===null||typeof x==='string'&&version.test(x);
 if(record?.schemaVersion!==1||record.kind!=='development-companion'||!validId(record.current)||!validId(record.previous)||!Array.isArray(record.events)||record.events.length>20||
  record.pending!==null&&(!record.pending||!validId(record.pending.from)||!version.test(record.pending.to)||record.pending.from!==record.current))fail('COMPANION_INSTALL_RECORD_INVALID');
 if(create&&record.current===null&&record.previous===null&&record.pending===null&&record.events.length===0){
  const names=await fs.readdir(root);
  if(names.some(name=>!['INSTALLATION.json','releases','personal-commands'].includes(name)))fail('COMPANION_INSTALL_LAYOUT_CHANGED');
  if(!await exists(path.join(root,'releases')))await fs.mkdir(path.join(root,'releases'),{mode:0o700});
  if(!await exists(path.join(root,'personal-commands')))await fs.writeFile(path.join(root,'personal-commands'),launcher,{flag:'wx',mode:0o755});
  await syncDirectory(root);
 }
 const releases=await exists(path.join(root,'releases')),launch=await exists(path.join(root,'personal-commands'));
 if(!releases?.isDirectory()||releases.isSymbolicLink()||!launch?.isFile()||launch.isSymbolicLink()||!(launch.mode&0o111)||await fs.readFile(path.join(root,'personal-commands'),'utf8')!==launcher)fail('COMPANION_INSTALL_LAYOUT_CHANGED');
 const actual=await selector(root),allowed=record.pending?[record.pending.from,record.pending.to]:[record.current];
 if(!allowed.includes(actual))fail('COMPANION_INSTALL_CONCURRENT_CHANGE');
 return {record,actual};
}
async function verifiedVersion(root,id,verify){
 if(id===null)return null;
 const v=await verify(releasePath(root,id));
 if(v.distribution!=='development'||v.publisherAuthenticated!==false||idOf(v)!==id)fail('COMPANION_INSTALL_VERSION_MISMATCH');
 return {id,...v};
}
async function status(root,verify){
 const {record,actual}=await openStore(root);
 return {destination:root,stableCommand:path.join(root,'personal-commands'),current:await verifiedVersion(root,actual,verify),previous:record.previous,pending:record.pending,needsReconciliation:record.pending!==null,
  distribution:'development',publisherAuthenticated:false,takesEffect:'next_start',runningProcesses:'unchanged',backgroundServiceInstalled:false,automaticDelivery:false,stateMigration:'not_performed'};
}
export async function developmentInstallationStatus({destination,verify=verifyCompanion}){return status(await destinationRoot(destination),verify);}
async function startupProbe(root){
 const r=await run(path.join(root,'personal-commands'),['--help'],{cwd:root,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},encoding:'utf8',timeout:20000,maxBuffer:65536});
 if(!r.stdout.startsWith('Personal Commands companion (development distribution)'))fail('COMPANION_INSTALL_STARTUP_FAILED');
 return {startup:'imports_and_help',runtimeHealth:'not_probed'};
}
async function publishSelector(root,from,to){
 if(await selector(root)!==from)fail('COMPANION_INSTALL_CONCURRENT_CHANGE');
 if(to===null){await fs.unlink(path.join(root,'current'));await syncDirectory(root);return;}
 const temporary=path.join(root,'.current-'+randomUUID());
 try{await fs.symlink('releases/'+to,temporary);await fs.rename(temporary,path.join(root,'current'));await syncDirectory(root);}
 finally{await fs.rm(temporary,{force:true});}
}
async function selectVersion({root,record,to,verify,probe,afterPrepared=async()=>{},afterSwitch=async()=>{}}){
 if(record.pending)fail('COMPANION_INSTALL_RECOVERY_REQUIRED');
 const from=record.current;
 const verified=await verifiedVersion(root,to,verify),startup=await probe(releasePath(root,to));
 // Probe before the durable intent: a crash with a pending record can only
 // refer to a fully copied, integrity-checked, startup-probed package.
 const prepared=withEvent({...record,pending:{from,to}},'prepared');await writeRecord(root,prepared);
 try{
  await afterPrepared();
  await publishSelector(root,from,to);await afterSwitch();
  await verifiedVersion(root,to,verify);
  if(await selector(root)!==to)fail('COMPANION_INSTALL_CONCURRENT_CHANGE');
  await writeRecord(root,withEvent({...prepared,current:to,previous:from,pending:null},'selected'));
  return {...await status(root,verify),changed:from!==to,startupProbe:startup,current:{id:to,...verified}};
 }catch(error){
  try{
   const actual=await selector(root);
   if(actual===to)await publishSelector(root,to,from);else if(actual!==from)fail('COMPANION_INSTALL_CONCURRENT_CHANGE');
   await verifiedVersion(root,from,verify);
   await writeRecord(root,withEvent({...prepared,pending:null},'rolled_back'));
  }catch{fail('COMPANION_INSTALL_RECOVERY_REQUIRED');}
  throw Object.assign(Error('Executable selection was restored; runtime state was not restored.'),{code:'COMPANION_INSTALL_ROLLED_BACK',cause:error});
 }
}
async function locked(root,fn){
 const lock=await new DeviceAuthority({stateDir:path.dirname(root),deviceAuthorityKey:'companion-install:'+root}).acquire();
 try{return await fn();}finally{await lock.release();}
}
export async function installDevelopmentCompanion({source,destination,verify=verifyCompanion,probe=startupProbe,afterPrepared,afterSwitch}){
 const input=await fs.realpath(source),root=await destinationRoot(destination);
 if(contains(input,root)||contains(root,input))fail('COMPANION_INSTALL_NESTED_PATH');
 const candidate=await verify(input);
 if(candidate.distribution!=='development'||candidate.publisherAuthenticated!==false||!version.test(idOf(candidate)))fail('COMPANION_INSTALL_VERSION_MISMATCH');
 await fs.mkdir(path.dirname(root),{recursive:true,mode:0o700});
 return locked(root,async()=>{
  const {record}=await openStore(root,{create:true});
  if(record.pending)fail('COMPANION_INSTALL_RECOVERY_REQUIRED');
  const id=idOf(candidate);
  if(record.current===id)return {...await status(root,verify),changed:false};
  const target=releasePath(root,id),stage=path.join(root,'.staging-'+randomUUID());
  try{
   if(!await exists(target)){
    await fs.cp(input,stage,{recursive:true,verbatimSymlinks:true,errorOnExist:true,force:false});
    const copied=await verify(stage);if(idOf(copied)!==id)fail('COMPANION_INSTALL_COPY_CHANGED');
    await fs.rename(stage,target);await syncDirectory(path.join(root,'releases'));
   }
   return await selectVersion({root,record,to:id,verify,probe,afterPrepared,afterSwitch});
  }finally{await fs.rm(stage,{recursive:true,force:true});}
 });
}
export async function rollbackDevelopmentCompanion({destination,verify=verifyCompanion,probe=startupProbe,afterSwitch}){
 const root=await destinationRoot(destination);
 return locked(root,async()=>{
  const {record}=await openStore(root);
  if(record.pending)fail('COMPANION_INSTALL_RECOVERY_REQUIRED');
  if(!record.previous)fail('COMPANION_INSTALL_NO_PREVIOUS');
  return selectVersion({root,record,to:record.previous,verify,probe,afterSwitch});
 });
}
export async function recoverDevelopmentInstallation({destination,verify=verifyCompanion,probe=startupProbe}){
 const root=await destinationRoot(destination);
 return locked(root,async()=>{
  const {record,actual}=await openStore(root);
  if(!record.pending)return {...await status(root,verify),reconciled:false};
  await verifiedVersion(root,actual,verify);if(actual!==null)await probe(releasePath(root,actual));
  const committed=actual===record.pending.to;
  const next=withEvent({...record,current:actual,previous:committed?record.pending.from:record.previous,pending:null},committed?'reconciled_selected':'reconciled_previous');
  await writeRecord(root,next);return {...await status(root,verify),reconciled:true};
 });
}
