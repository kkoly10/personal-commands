import fs from 'node:fs/promises';
import {watch} from 'node:fs';
import path from 'node:path';
import {updateError} from '../updates/prototype-manifest.mjs';

const held=()=>{throw updateError('RUNTIME_WINDOWS_IDLE_RESTART_HELD');};
const markers=(config,stateDir)=>[...new Set([config.killSwitchFile,...[config.stateDir,stateDir].flatMap(root=>
 ['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED','CONNECTION_DRAIN','PRIVATE_REMOTE.json'].map(name=>path.join(root,name))
)])];

export async function assertWindowsRestartControlsClear(config,stateDir){
 if(config.platform!=='win32'||![stateDir,config.stateDir,config.killSwitchFile].every(file=>typeof file==='string'&&path.isAbsolute(file)))held();
 for(const file of markers(config,stateDir)){
  try{
   const stat=await fs.lstat(file);
   if(path.basename(file)!=='PRIVATE_REMOTE.json'||!stat.isFile()||stat.isSymbolicLink()||stat.size<1||stat.size>8192)held();
   const state=JSON.parse(await fs.readFile(file,'utf8'));
   if(state?.version!==1||state.active!==false||!Number.isSafeInteger(state.epoch)||state.epoch<0)held();
  }catch(error){if(error?.code!=='ENOENT')held();}
 }
}

export function watchWindowsRestartControls(config,stateDir){
 let changed=false;
 const watches=[],directories=new Map();
 try{
  for(const file of markers(config,stateDir)){
   const dir=path.dirname(file),names=directories.get(dir)??new Set();
   names.add(path.basename(file).toLowerCase());directories.set(dir,names);
  }
  for(const [dir,names] of directories){
   const watcher=watch(dir,{persistent:false},(_event,file)=>{if(file==null||names.has(String(file).toLowerCase()))changed=true;});
   watches.push(watcher);watcher.on('error',()=>{changed=true;});
  }
 }catch{changed=true;}
 return {
  async assertClear(){if(changed)held();await assertWindowsRestartControlsClear(config,stateDir);if(changed)held();},
  close(){for(const watcher of watches)watcher.close();},
 };
}
