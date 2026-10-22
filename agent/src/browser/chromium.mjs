import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserConnection} from '../platform/windows-browser.mjs';
import {DeviceAuthority} from '../device-authority.mjs';
import {AgentError} from '../errors.mjs';

export const browserError=code=>new AgentError(code.replaceAll('_',' ')+'.',code);
export async function chromiumExecutable(explicit){
  const candidates=explicit?[explicit]:process.platform==='win32'?[
    path.join(process.env.ProgramFiles??'','Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)']??'','Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env.LOCALAPPDATA??'','Google/Chrome/Application/chrome.exe')
  ]:process.platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge','/Applications/Chromium.app/Contents/MacOS/Chromium']:['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome'];
  for(const candidate of candidates)if(await fs.stat(candidate).then(x=>x.isFile(),()=>false))return fs.realpath(candidate);
  throw browserError('BROWSER_NOT_INSTALLED');
}
export async function launchChromium({directory,executable,headless=false,width=1200,height=800}){
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  const authority=new DeviceAuthority({stateDir:directory});await authority.acquire();
  let child,connection;
  try{
    const recordPath=path.join(directory,'process.json');
    const old=JSON.parse(await fs.readFile(recordPath,'utf8').catch(e=>{if(e.code==='ENOENT')return 'null';throw e;}));
    if(old?.pid){let alive=false;try{process.kill(old.pid,0);alive=true;}catch(e){if(e.code!=='ESRCH')alive=true;}if(alive)throw browserError('BROWSER_PROFILE_BUSY');}
    const profile=path.join(directory,'profile');await fs.mkdir(profile,{recursive:true,mode:0o700});
    const portFile=path.join(profile,'DevToolsActivePort');await fs.rm(portFile,{force:true});
    const args=['--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--enable-automation','--force-renderer-accessibility=complete','--no-first-run','--no-default-browser-check','--window-size='+width+','+height,...(headless?['--headless=new']:[]),'about:blank'];
    child=spawn(await chromiumExecutable(executable),args,{windowsHide:true,stdio:'ignore'});
    let launchError;child.once('error',e=>{launchError=e;});
    let endpoint;
    for(let attempt=0;attempt<150;attempt++){
      if(launchError||child.exitCode!==null)throw browserError('BROWSER_START_FAILED');
      try{const [port,target]=(await fs.readFile(portFile,'utf8')).trim().split(/\r?\n/);if(!/^\d+$/.test(port)||+port<1||+port>65535||!/^\/devtools\/browser\/[\w-]+$/.test(target))throw Error();endpoint='ws://127.0.0.1:'+port+target;break;}catch{await delay(100);}
    }
    if(!endpoint)throw browserError('BROWSER_START_TIMEOUT');
    connection=await BrowserConnection.open(endpoint);
    const actual=await connection.send('Browser.getBrowserCommandLine');
    if(!actual.arguments.includes('--user-data-dir='+profile))throw browserError('BROWSER_PROCESS_REPLACED');
    await fs.writeFile(recordPath,JSON.stringify({pid:child.pid,endpoint}),{mode:0o600});
    let closing;
    const close=()=>closing??=(async()=>{
      await connection.send('Browser.close').catch(()=>{});connection.close();
      for(let i=0;i<30&&child.exitCode===null;i++)await delay(50);
      if(child.exitCode===null){child.kill();for(let i=0;i<20&&child.exitCode===null;i++)await delay(50);}
      if(child.exitCode===null)throw browserError('BROWSER_CLEANUP_UNCONFIRMED');
      await fs.rm(recordPath,{force:true});await authority.release();
    })();
    return {connection,close,pid:child.pid,profile,authority};
  }catch(error){connection?.close();child?.kill();await authority.release();throw error;}
}
