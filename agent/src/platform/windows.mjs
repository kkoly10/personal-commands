import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {assertAllowedPath} from '../path-policy.mjs';
import {AgentError} from '../errors.mjs';

export async function windowsHelper(name,input,args=[]){
  if(process.platform!=='win32')throw new AgentError('Windows required.','WINDOWS_REQUIRED');
  const script=fileURLToPath(new URL(`../../native/windows/${name}.ps1`,import.meta.url));
  const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,...args],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    let out='',err='';const timer=setTimeout(()=>{child.kill();reject(new AgentError('Windows helper timed out.','WINDOWS_HELPER_TIMEOUT'));},30000);
    child.stdout.on('data',d=>{out+=d;if(out.length>12*1024*1024)child.kill();});child.stderr.on('data',d=>{if(err.length<4096)err+=d;});
    child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('close',code=>{clearTimeout(timer);if(code===0)resolve(out.trim());else reject(new AgentError('Windows helper failed.',err.includes('DESKTOP')?'WINDOWS_DESKTOP_UNAVAILABLE':'WINDOWS_HELPER_FAILED'));});
    child.stdin.on('error',()=>{});child.stdin.end(input);
  });
}
export function windowsProviders(config){
  if(process.platform!=='win32')return [];
  return [{tool:'screen.capture',platform:'win32',execute:async args=>{
    const target=await assertAllowedPath(args.path,config,{mustExist:false});
    await fs.mkdir(path.dirname(target),{recursive:true});
    const size=JSON.parse(await windowsHelper('capture',JSON.stringify({path:target})));
    const st=await fs.stat(target);const result={path:target,bytes:st.size,mimeType:'image/png',...size};
    if(args.returnBase64){if(st.size>config.maxReadBytes)throw new AgentError('Screenshot too large.','FILE_TOO_LARGE');result.data=(await fs.readFile(target)).toString('base64');}
    return result;
  }}];
}
