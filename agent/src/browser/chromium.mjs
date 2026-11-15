import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {createConnection} from 'node:net';
import {BrowserConnection} from '../platform/windows-browser.mjs';
import {DeviceAuthority} from '../device-authority.mjs';
import {AgentError} from '../errors.mjs';

export const browserError=code=>new AgentError(code.replaceAll('_',' ')+'.',code);

export async function chromiumExecutable(explicit){
  const candidates=explicit?[explicit]:process.platform==='win32'?[
    path.join(process.env.ProgramFiles??'','Google/Chrome/Application/chrome.exe'),
    path.join(process.env['ProgramFiles(x86)']??'','Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env.LOCALAPPDATA??'','Google/Chrome/Application/chrome.exe')
  ]:process.platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge','/Applications/Chromium.app/Contents/MacOS/Chromium']:['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
  for(const candidate of candidates)if(await fs.stat(candidate).then(x=>x.isFile(),()=>false))return fs.realpath(candidate);
  throw browserError('BROWSER_NOT_INSTALLED');
}

function isAlive(pid){
  if(!Number.isSafeInteger(pid)||pid<1)throw browserError('BROWSER_PROCESS_RECORD_INVALID');
  try{process.kill(pid,0);return true;}catch(error){
    if(error.code==='ESRCH')return false;
    throw browserError('BROWSER_PROCESS_UNVERIFIED');
  }
}

async function verifyConnection(connection,profile,pid){
  const actual=await connection.send('Browser.getBrowserCommandLine');
  const {processInfo}=await connection.send('SystemInfo.getProcessInfo');
  if(!actual.arguments.includes('--user-data-dir='+profile)||
    !processInfo.some(p=>p.type==='browser'&&p.id===pid))throw browserError('BROWSER_PROCESS_REPLACED');
}

function endpointFromRecord(record){
  let endpoint;try{endpoint=new URL(record.endpoint);}catch{throw browserError('BROWSER_PROCESS_RECORD_INVALID');}
  if(endpoint.protocol!=='ws:'||endpoint.hostname!=='127.0.0.1'||!endpoint.port||
    endpoint.username||endpoint.password||endpoint.search||endpoint.hash||
    !/^\/devtools\/browser\/[\w-]+$/.test(endpoint.pathname))throw browserError('BROWSER_PROCESS_RECORD_INVALID');
  return endpoint.href;
}

// Chrome on macOS can exit the child launched by us and leave a new main
// process for the same profile. The child's exit alone cannot certify that the
// profile is no longer active. Inspect only this exact profile and executable;
// an ambiguous process or debug endpoint keeps the session recoverable.
function macProfilePids(profile){
 let output;
 try{output=execFileSync('/bin/ps',['-ww','-axo','pid=,command='],{encoding:'utf8',timeout:5000,maxBuffer:16*1024*1024});}
 catch{throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');}
 const needle='--user-data-dir='+profile,pids=[];
 for(const line of output.split('\n')){
  const match=/^\s*(\d+)\s+(.+)$/.exec(line);if(!match)continue;
  const command=match[2],at=command.indexOf(needle);
  if(at<0||at>0&&!/[\s"]/.test(command[at-1])||!/[\s"]/.test(command[at+needle.length]??' '))continue;
  const pid=Number(match[1]);if(!Number.isSafeInteger(pid)||pid<2)throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');
  pids.push(pid);
 }
 return pids;
}
async function macCanonicalExecutable(pid,{allowExited=false}={}){
 let value;
 try{value=execFileSync('/bin/ps',['-p',String(pid),'-o','comm='],{encoding:'utf8',timeout:5000,maxBuffer:4096}).trim();}
 catch{if(allowExited&&!isAlive(pid))return null;throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');}
 if(!value&&allowExited&&!isAlive(pid))return null;
 if(!path.isAbsolute(value))throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');
 try{return await fs.realpath(value);}catch{throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');}
}
async function macProfileEndpoint(profile){
 const file=path.join(profile,'DevToolsActivePort');let stat;
 try{stat=await fs.lstat(file);}catch(error){if(error.code==='ENOENT')return null;throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4096)throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');
 let raw;try{raw=await fs.readFile(file,'utf8');}catch{throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');}
 const lines=raw.trim().split(/\r?\n/);if(lines.length!==2||!/^\d+$/.test(lines[0])||+lines[0]<1||+lines[0]>65535||!/^\/devtools\/browser\/[\w-]+$/.test(lines[1]))throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');
 return {port:+lines[0],endpoint:'ws://127.0.0.1:'+lines[0]+lines[1]};
}
async function macPortOpen(port){
 return new Promise((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port});
  const timer=setTimeout(()=>{socket.destroy();reject(browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN'));},750);
  socket.once('connect',()=>{clearTimeout(timer);socket.destroy();resolve(true);});
  socket.once('error',error=>{clearTimeout(timer);socket.destroy();error.code==='ECONNREFUSED'?resolve(false):reject(browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN'));});
 });
}
async function macProfileActive(profile,expectedExecutable){
 const candidates=macProfilePids(profile);
 const pids=[],mainPids=[],appRoot=path.dirname(path.dirname(path.dirname(expectedExecutable)));
 for(const pid of candidates){
  const executable=await macCanonicalExecutable(pid,{allowExited:true});if(executable===null)continue;
  pids.push(pid);
  if(executable===expectedExecutable)mainPids.push(pid);
  else if(!executable.startsWith(appRoot+path.sep))throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');
 }
 const endpoint=await macProfileEndpoint(profile);
 if(!endpoint)return pids.length>0;
 const open=await macPortOpen(endpoint.port);
 if(!open)return pids.length>0;
 let connection;
 try{
  connection=await BrowserConnection.open(endpoint.endpoint);
  const command=await connection.send('Browser.getBrowserCommandLine'),info=await connection.send('SystemInfo.getProcessInfo');
  if(!command.arguments?.includes('--user-data-dir='+profile)||!Array.isArray(info.processInfo)||!info.processInfo.some(row=>row.type==='browser'&&mainPids.includes(row.id)))throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');
  return true;
 }catch{throw browserError('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');}
 finally{connection?.close();}
}
export async function assertMacProfileStopped(profile,expectedExecutable){
 if(process.platform!=='darwin')return;
 let idle=0;
 for(let i=0;i<8;i++){
  await delay(250);
  idle=await macProfileActive(profile,expectedExecutable)?0:idle+1;
 }
 if(idle<4)throw browserError('BROWSER_CLEANUP_UNCONFIRMED');
}

// A newly published DevToolsActivePort, or a browser kept alive after its
// manager crashes, can briefly refuse a WebSocket handshake. Retry only this
// pre-command connection step. Every attempt rechecks the candidate; browser
// identity is still verified by CDP before any page command is sent.
async function openExactEndpoint(endpoint,assertCandidate,openConnection){
  for(let attempt=0;attempt<12;attempt++){
    await assertCandidate();
    try{return await openConnection(endpoint);}
    catch(error){
      if(error?.code!=='BROWSER_CONNECTION_UNAVAILABLE'||attempt===11)throw error;
      await delay(100);
    }
  }
}

// Only a live ChildProcess held by this launcher may enter signal escalation.
// Adopted/persisted PIDs continue to use verified CDP and never reach this path.
export async function settleOwnedBrowserChild(child,{graceMs=1000,forceMs=3000}={}){
  const gone=()=>child.exitCode!==null||child.signalCode!==null;
  if(gone())return;
  child.kill('SIGTERM');
  for(let elapsed=0;elapsed<graceMs&&!gone();elapsed+=25)await delay(25);
  if(!gone()){
    child.kill('SIGKILL');
    for(let elapsed=0;elapsed<forceMs&&!gone();elapsed+=25)await delay(25);
  }
  if(!gone())throw browserError('BROWSER_CLEANUP_UNCONFIRMED');
}

// Retirement never launches a replacement, attaches to a page, sends input, or
// signals a persisted PID. A live process must prove its profile and have zero
// page/background targets twice before Browser.close is permitted. A dead
// persisted PID says nothing about another browser using that same profile.
export async function retireInactiveChromium({directory,expectedSession,openConnection=endpoint=>BrowserConnection.open(endpoint),alive=isAlive,assertActive=async()=>{}}){
  const authority=new DeviceAuthority({stateDir:directory});await authority.acquire();
  let connection;
  try{
    await assertActive();
    let sessionRaw;const sessionPath=path.join(directory,'session.json');
    if(expectedSession){sessionRaw=await fs.readFile(sessionPath,'utf8');const current=JSON.parse(sessionRaw);if(current.sessionId!==expectedSession.sessionId||current.owner!==expectedSession.owner||current.profileId!==expectedSession.profileId||current.state==='closed')throw browserError('BROWSER_SESSION_SUPERSEDED');}
    const recordPath=path.join(directory,'process.json'),raw=await fs.readFile(recordPath,'utf8'),record=JSON.parse(raw);
    if(!Number.isSafeInteger(record.pid)||record.pid<2)throw browserError('BROWSER_PROCESS_RECORD_INVALID');
    const endpoint=endpointFromRecord(record),profile=path.join(directory,'profile');
    if(!alive(record.pid))throw browserError('BROWSER_PROFILE_ABSENCE_UNVERIFIED');
    const unchanged=async()=>{if(sessionRaw!==undefined&&await fs.readFile(sessionPath,'utf8')!==sessionRaw)throw browserError('BROWSER_SESSION_SUPERSEDED');if(await fs.readFile(recordPath,'utf8')!==raw)throw browserError('BROWSER_PROCESS_REPLACED');};
    {
      connection=await openConnection(endpoint);await verifyConnection(connection,profile,record.pid);
      const empty=async()=>{const value=await connection.send('Target.getTargets');if(!Array.isArray(value.targetInfos)||value.targetInfos.some(t=>!t||typeof t.type!=='string'))throw browserError('BROWSER_RESPONSE_INVALID');if(value.targetInfos.some(t=>t.type==='page'||t.type==='webview'))throw browserError('BROWSER_LIVE_PAGES_PRESENT');if(value.targetInfos.some(t=>{try{const url=new URL(t.url);return t.type!=='browser_ui'||url.protocol!=='chrome:'||!['tab-search.top-chrome','omnibox-popup.top-chrome'].includes(url.hostname)||url.pathname!=='/'||url.search||url.hash||url.username||url.password;}catch{return true;}}))throw browserError('BROWSER_BACKGROUND_TARGETS_PRESENT');};
      await empty();await verifyConnection(connection,profile,record.pid);await empty();
      await unchanged();await assertActive();
      await connection.send('Browser.close').catch(error=>{if(!['BROWSER_CONNECTION_LOST','BROWSER_COMMAND_OUTCOME_UNCERTAIN'].includes(error.code))throw error;});
      for(let i=0;i<100&&alive(record.pid);i++)await delay(50);
      if(alive(record.pid))throw browserError('BROWSER_CLEANUP_UNCONFIRMED');
    }
    // Do not remove a newer process record written during recovery.
    await unchanged();await assertActive();
    await fs.rm(recordPath);
    return {retired:true,processId:record.pid,livePages:0,verificationBasis:'VERIFIED_OWNED_BROWSER_WITHOUT_PAGES',profilePreserved:true,replacementLaunched:false};
  }finally{connection?.close();await authority.release();}
}

export async function launchChromium({directory,executable,headless=false,width=1200,height=800,resume=false,openConnection=endpoint=>BrowserConnection.open(endpoint)}){
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  const authority=new DeviceAuthority({stateDir:directory});await authority.acquire();
  const recordPath=path.join(directory,'process.json'),profile=path.join(directory,'profile');
  let child,connection,pid,endpoint,reconnected=false,macExecutable;
  try{
    const oldRaw=await fs.readFile(recordPath,'utf8').catch(error=>{if(error.code==='ENOENT')return 'null';throw error;});
    const old=JSON.parse(oldRaw);
    if(old&&isAlive(old.pid)){
      if(!resume)throw browserError('BROWSER_PROFILE_BUSY');
      endpoint=endpointFromRecord(old);pid=old.pid;
      connection=await openExactEndpoint(endpoint,async()=>{
        if(!isAlive(pid))throw browserError('BROWSER_PROFILE_ABSENCE_UNVERIFIED');
        if(await fs.readFile(recordPath,'utf8').catch(()=>null)!==oldRaw)throw browserError('BROWSER_PROCESS_REPLACED');
      },openConnection);
      await verifyConnection(connection,profile,pid);
      if(process.platform==='darwin')macExecutable=await macCanonicalExecutable(pid);
      reconnected=true;
    }else{
      await fs.mkdir(profile,{recursive:true,mode:0o700});
      const portFile=path.join(profile,'DevToolsActivePort');await fs.rm(portFile,{force:true});
      const args=['--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--enable-automation','--force-renderer-accessibility=complete','--no-first-run','--no-default-browser-check','--window-size='+width+','+height,...(headless?['--headless=new']:[]),'about:blank'];
      const binary=await chromiumExecutable(executable);
      if(process.platform==='darwin')macExecutable=await fs.realpath(binary);
      child=spawn(binary,args,{detached:true,windowsHide:true,stdio:'ignore'});pid=child.pid;
      let launchError;child.once('error',error=>{launchError=error;});
      for(let attempt=0;attempt<150;attempt++){
        if(launchError||child.exitCode!==null)throw browserError('BROWSER_START_FAILED');
        try{const [port,target]=(await fs.readFile(portFile,'utf8')).trim().split(/\r?\n/);if(!/^\d+$/.test(port)||+port<1||+port>65535||!/^\/devtools\/browser\/[\w-]+$/.test(target))throw Error();endpoint='ws://127.0.0.1:'+port+target;break;}catch{await delay(100);}
      }
      if(!endpoint)throw browserError('BROWSER_START_TIMEOUT');
      connection=await openExactEndpoint(endpoint,()=>{
        if(child.exitCode!==null||child.signalCode!==null||!isAlive(pid))throw browserError('BROWSER_START_FAILED');
      },openConnection);
      await verifyConnection(connection,profile,pid);
      await fs.writeFile(recordPath,JSON.stringify({pid,endpoint}),{mode:0o600});
    }
    let closing,detached=false;
    const detach=async()=>{if(detached)return;detached=true;connection.close();child?.unref();await authority.release();};
    const close=()=>closing??=(async()=>{
      // Reverify before closing an adopted process. Never signal a PID from disk.
      const gone=()=>child?child.exitCode!==null||child.signalCode!==null:!isAlive(pid);
      if(!gone()){
        if(connection.disconnected&&!child){
          // An adopted PID is never a signal target. Reconnect to the exact
          // recorded browser and reverify its profile + PID before closing it.
          const restored=await BrowserConnection.open(endpoint);
          try{await verifyConnection(restored,profile,pid);}catch(error){restored.close();throw error;}
          connection=restored;
        }
        if(!connection.disconnected){
          try{
            await verifyConnection(connection,profile,pid);
            await connection.send('Browser.close').catch(()=>{});
          }catch(error){
            // CDP may disappear between the initial check and readback. Only
            // our live child has an independent safe cleanup path. Identity
            // contradictions and every adopted-process error still propagate.
            if(!child||!['BROWSER_CONNECTION_UNAVAILABLE','BROWSER_CONNECTION_LOST','BROWSER_CONNECTION_TIMEOUT','BROWSER_COMMAND_OUTCOME_UNCERTAIN'].includes(error.code))throw error;
          }
          connection.close();
        }
        // Windows can retain a just-closed adopted process beyond 2.5 seconds.
        // Allow its native shutdown to settle; an adopted PID is never signaled.
        const exitPolls=process.platform==='win32'&&!child?200:50;
        for(let i=0;i<exitPolls&&!gone();i++)await delay(50);
        // The live ChildProcess is ours even when CDP has gone away. Previously
        // this fallback was unreachable after a disconnected socket.
        if(child&&!gone())await settleOwnedBrowserChild(child);
      }
      if(!gone())throw browserError('BROWSER_CLEANUP_UNCONFIRMED');
      connection.close();
      await assertMacProfileStopped(profile,macExecutable);
      await fs.rm(recordPath,{force:true});await authority.release();
    })().catch(error=>{closing=undefined;throw error;});
    return {connection,close,detach,pid,profile,authority,reconnected};
  }catch(error){connection?.close();child?.kill();await authority.release();throw error;}
}
