import {execFile} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertNativeBuild} from './native-build-state.mjs';
import {AgentError} from './errors.mjs';
const helper=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../bin/komlan-ax');

export function assertNativeSnapshotSafe(request,result) {
 const action=String(request?.action??'');
 if(!['snapshot','inspect'].includes(action))return result;
 const windowTitle=String(result?.window??'');
 const elements=Array.isArray(result?.elements)?result.elements:[];
 const hasPasswordControls=elements.some(e=>/^(show password|copy password|manage password)$/i.test(String(e?.name||e?.description||'')));
 const sensitiveWindow=/^(saved passwords for this site|passwords)$/i.test(windowTitle.trim());
 if(sensitiveWindow||hasPasswordControls&&/password/i.test(windowTitle)) {
  throw new AgentError('Accessibility snapshots are blocked for password-manager UI. Use human interaction or the local credential broker instead.','SENSITIVE_UI_BLOCKED');
 }
 return result;
}

export async function nativeUI(request) {
 await assertNativeBuild(path.resolve(path.dirname(helper),'..'));
 return await new Promise((resolve,reject)=>{
  const child=execFile(helper,[],{timeout:30000,detached:true,maxBuffer:4*1024*1024},(error,stdout)=>{
   if(error?.killed){try{process.kill(-child.pid,'SIGKILL');}catch{}reject(new AgentError('Native operation timed out; inspect macOS prompts and retry after resolving them.','NATIVE_HELPER_TIMEOUT'));return;}
   let result;try{result=JSON.parse(stdout);}catch{reject(new AgentError('Native helper unavailable; run npm run build:native and grant Accessibility.','NATIVE_HELPER_UNAVAILABLE'));return;}
   if(result.error){reject(new AgentError(result.error.message,result.error.code));return;}
   if(error){reject(new AgentError('Native helper failed.','NATIVE_HELPER_FAILED'));return;}
   try{resolve(assertNativeSnapshotSafe(request,result));}catch(e){reject(e);}
  });child.stdin.end(JSON.stringify(request));
 });
}
