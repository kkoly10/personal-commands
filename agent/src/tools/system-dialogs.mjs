import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {AgentError} from '../errors.mjs';
import {retainedNativeRoot} from '../updates/native-paths.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function verifyDialogBuild(base=root){
 try{
  const expected=JSON.parse(await fs.readFile(path.join(base,'bin/system-dialog-build.json'),'utf8'));
  if(expected.sourceSha256!==sha(await fs.readFile(path.join(base,'native/SystemDialogs.swift')))||expected.binarySha256!==sha(await fs.readFile(path.join(base,'bin/komlan-dialogs'))))throw Error();
 }catch{throw new AgentError('System-dialog helper is missing or stale; build and qualify it before use.','SYSTEM_DIALOG_BUILD_REQUIRED');}
}
async function nativeDialog(request){
 const activeRoot=await retainedNativeRoot('bin/komlan-dialogs',root);
 await verifyDialogBuild(activeRoot);
 return new Promise((resolve,reject)=>{
  const child=execFile(path.join(activeRoot,'bin/komlan-dialogs'),[],{timeout:20000,maxBuffer:1024*1024},(error,stdout)=>{
   let result;try{result=JSON.parse(stdout);}catch{reject(new AgentError('System-dialog helper did not return a result.','SYSTEM_DIALOG_HELPER_UNAVAILABLE'));return;}
   if(result.error)reject(new AgentError(result.error.message,result.error.code));
   else if(error)reject(new AgentError('System-dialog helper failed.','SYSTEM_DIALOG_HELPER_FAILED'));
   else resolve(result);
  });child.stdin.end(JSON.stringify(request));
 });
}
export function createSystemDialogTools(config,{invoke=nativeDialog,platform=process.platform}={}){
 const call=async(action,args={})=>{
  if(platform!=='darwin')throw new AgentError('System-dialog control needs a qualified native provider on this platform.','PLATFORM_PROVIDER_NOT_IMPLEMENTED');
  return invoke({...args,action,killSwitchFile:config.killSwitchFile,privateHumanFile:path.join(config.stateDir,'PRIVATE_HUMAN')});
 };
 return {
  async status(){return call('status');},
  async cancel(args){
   if(!Number.isSafeInteger(args.expectedPid)||args.expectedPid<=1||!Number.isSafeInteger(args.expectedWindowNumber)||args.expectedWindowNumber<=0||!/^[a-f0-9]{64}$/.test(args.dialogId??''))throw new AgentError('Inspect the exact system dialog before cancelling it.','INVALID_ARGUMENT');
   const result=await call('cancel',{expectedPid:args.expectedPid,expectedWindowNumber:args.expectedWindowNumber,dialogId:args.dialogId});
   if(!['dismissed','unverified'].includes(result.status)||result.authenticationGranted!==false||result.dismissalVerified!==(result.status==='dismissed'))throw new AgentError('The dialog action returned inconsistent verification.','SYSTEM_DIALOG_RESULT_INVALID');
   return result;
  }
 };
}
