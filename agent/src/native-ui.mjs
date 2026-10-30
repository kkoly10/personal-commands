import {execFile} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertNativeBuild} from './native-build-state.mjs';
import {AgentError} from './errors.mjs';
import {retainedNativePath} from './updates/native-paths.mjs';
import { assertNativeSnapshotSafe,normalizeNativeSnapshotRequest } from './sensitive-surface.mjs';
export { assertNativeSnapshotSafe } from './sensitive-surface.mjs';
const defaultRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function nativeUI(request) {
 request=normalizeNativeSnapshotRequest(request);
 assertNativeSnapshotSafe(request,{});
 const helper=await retainedNativePath('bin/komlan-ax',defaultRoot);
 await assertNativeBuild(path.resolve(path.dirname(helper),'..'));
 return await new Promise((resolve,reject)=>{
  const child=execFile(helper,[],{timeout:30000,detached:true,maxBuffer:4*1024*1024},(error,stdout)=>{
   if(error?.killed){try{process.kill(-child.pid,'SIGKILL');}catch{}reject(new AgentError('Native operation timed out; inspect macOS prompts and retry after resolving them.','NATIVE_HELPER_TIMEOUT'));return;}
   let result;try{result=JSON.parse(stdout);}catch{reject(new AgentError('Native helper unavailable; run npm run build:native and grant Accessibility.','NATIVE_HELPER_UNAVAILABLE'));return;}
   if(result.error)reject(new AgentError(result.error.message,result.error.code));else if(error)reject(new AgentError('Native helper failed.','NATIVE_HELPER_FAILED'));else {try{resolve(assertNativeSnapshotSafe(request,result));}catch(safetyError){reject(safetyError);}}
  });child.stdin.end(JSON.stringify(request));
 });
}
