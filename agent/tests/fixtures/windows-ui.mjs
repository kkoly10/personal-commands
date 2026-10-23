import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {windowsDesktop} from '../../src/platform/windows.mjs';
export async function ownedWindowsUI(effect,{mode='plain'}={}){
 const exe=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const script=fileURLToPath(new URL('./acceptance-ui.ps1',import.meta.url));
 const child=spawn(exe,['-NoProfile','-STA','-WindowStyle','Hidden','-File',script,'-EffectPath',effect,'-Mode',mode],{stdio:['ignore','pipe','pipe']});
 let failure,diagnostic='';child.on('error',e=>{failure=e;});
 for(const s of [child.stdout,child.stderr])s.on('data',b=>{diagnostic=(diagnostic+b).slice(-4096);});
 const close=async()=>{if(child.exitCode===null&&child.pid){const exited=new Promise(resolve=>child.once('close',resolve));child.kill();await Promise.race([exited,delay(2000)]);}child.unref();};
 try{
  let previous;
  for(let i=0;i<60;i++){
   if(failure)throw failure;
   if(child.exitCode!==null)throw Error('OWNED_UI_FIXTURE_EXITED:'+diagnostic);
   const windows=(await windowsDesktop({action:'app_list'})).apps.filter(w=>w.pid===child.pid&&w.window==='Personal Commands Acceptance Fixture'&&w.enabled===true);
   if(windows.length===1&&previous===windows[0].windowNumber)return {child,app:'powershell',windowNumber:windows[0].windowNumber,close};
   previous=windows.length===1?windows[0].windowNumber:null;
   await delay(100);
  }
  throw Error('OWNED_UI_FIXTURE_NOT_VISIBLE:'+diagnostic);
 }catch(e){await close();throw e;}
}
