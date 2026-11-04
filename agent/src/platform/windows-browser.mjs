import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {AgentError} from '../errors.mjs';
import {recordVerification,resolveVerification,readVerificationRecords} from '../human-verification.mjs';

const fail=code=>new AgentError(code.replaceAll('_',' ')+'.',code);
const verification=/\b(hcaptcha|recaptcha|captcha|turnstile|verify\s+(?:you\s+are|that\s+you\s+are)\s+human|human\s+verification|checking\s+your\s+browser)\b/i;
function browserName(value){
  const name=String(value??'Microsoft Edge').toLowerCase().replace(/\.exe$/,'');
  if(['edge','msedge','microsoft edge'].includes(name))return 'edge';
  if(['chrome','google chrome'].includes(name))return 'chrome';
  throw fail('BROWSER_UNSUPPORTED');
}
function httpUrl(value){const url=new URL(value);if(!['http:','https:'].includes(url.protocol))throw fail('URL_SCHEME_DENIED');return url.href;}
function ownsProfile(commandLine,profile){
  const escaped=profile.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  return new RegExp('(?:^|\\s|")--user-data-dir="?'+escaped+'(?:"(?=\\s|$)|(?=\\s|$))','i').test(String(commandLine??''));
}

// A bounded CDP transport. Callers expose fixed browser operations, never raw
// protocol commands or arbitrary page scripts through the model tool surface.
export class BrowserConnection {
  constructor(socket){
    this.socket=socket;this.next=1;this.pending=new Map();this.listeners=new Map();this.disconnected=false;
    socket.addEventListener('message',event=>{
      if(typeof event.data!=='string'||Buffer.byteLength(event.data)>2*1024*1024){this.close();return;}
      let message;try{message=JSON.parse(event.data);}catch{this.close();return;}
      if(message.method){for(const listener of this.listeners.get(message.method)??[])try{listener(message.params??{},message.sessionId);}catch{}return;}
      const request=this.pending.get(message.id);if(!request)return;
      this.pending.delete(message.id);clearTimeout(request.timer);
      message.error?request.reject(fail('BROWSER_PROTOCOL_FAILED')):request.resolve(message.result);
    });
    socket.addEventListener('close',()=>this.rejectPending());
    socket.addEventListener('error',()=>this.rejectPending());
  }
  on(method,listener){if(!this.listeners.has(method))this.listeners.set(method,new Set());this.listeners.get(method).add(listener);return()=>this.listeners.get(method)?.delete(listener);}
  static async open(endpoint){
    const socket=new WebSocket(endpoint),connection=new BrowserConnection(socket);
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{socket.close();reject(fail('BROWSER_CONNECTION_TIMEOUT'));},5000);
      socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
      socket.addEventListener('error',()=>{clearTimeout(timer);reject(fail('BROWSER_CONNECTION_UNAVAILABLE'));},{once:true});
    });
    return connection;
  }
  send(method,params={},sessionId){
    if(this.socket.readyState!==WebSocket.OPEN)return Promise.reject(fail('BROWSER_CONNECTION_UNAVAILABLE'));
    const id=this.next++;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(fail('BROWSER_COMMAND_OUTCOME_UNCERTAIN'));},10000);
      this.pending.set(id,{resolve,reject,timer});
      this.socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
    });
  }
  rejectPending(){for(const request of this.pending.values()){clearTimeout(request.timer);request.reject(fail('BROWSER_CONNECTION_LOST'));}this.pending.clear();if(!this.disconnected){this.disconnected=true;for(const listener of this.listeners.get('disconnected')??[])try{listener();}catch{}}}
  close(){this.rejectPending();this.socket.close();}
}

export class WindowsBrowser {
  constructor(config,{processIdentity,profileOccupants}={}){this.config=config;this.processIdentity=processIdentity;this.profileOccupants=profileOccupants;this.tail=Promise.resolve();this.sessions=new Map();}
  async executable(name){
    const candidates=name==='chrome'?
      [path.join(process.env.ProgramFiles??'','Google/Chrome/Application/chrome.exe'),path.join(process.env.LOCALAPPDATA??'','Google/Chrome/Application/chrome.exe')]:
      [path.join(process.env['ProgramFiles(x86)']??'','Microsoft/Edge/Application/msedge.exe'),path.join(process.env.ProgramFiles??'','Microsoft/Edge/Application/msedge.exe')];
    for(const file of candidates)if(await fs.stat(file).then(s=>s.isFile(),()=>false))return fs.realpath(file);
    throw fail('BROWSER_NOT_INSTALLED');
  }
  directory(name){return path.join(this.config.stateDir,'browsers',name);}
  async existing(name){
    const directory=this.directory(name);
    let record;try{record=JSON.parse(await fs.readFile(path.join(directory,'connection.json'),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw fail('BROWSER_CONNECTION_STATE_INVALID');}
    if(!Number.isSafeInteger(record.pid)||typeof record.endpoint!=='string')throw fail('BROWSER_CONNECTION_STATE_INVALID');
    const endpoint=new URL(record.endpoint);
    if(endpoint.protocol!=='ws:'||endpoint.hostname!=='127.0.0.1'||!/^\/devtools\/browser\/[a-zA-Z0-9-]+$/.test(endpoint.pathname))throw fail('BROWSER_CONNECTION_STATE_INVALID');
    const executable=await this.executable(name),profile=path.join(directory,'profile');
    const identity=await this.processIdentity(record.pid);
    if(!identity?.pid||String(identity.executable).toLowerCase()!==executable.toLowerCase()||!ownsProfile(identity.commandLine,profile)){
      // The saved PID may now belong to an unrelated process. Never attach to
      // it, and never replace an active browser that still owns this profile.
      // A verified empty occupancy permits the ordinary open_url path to
      // launch the preserved profile again; list_tabs remains read-only.
      let occupancy;
      try{occupancy=await this.profileOccupants?.(name,profile);}catch{throw fail('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');}
      if(occupancy?.complete!==true||!Array.isArray(occupancy.pids)||occupancy.pids.some(pid=>!Number.isSafeInteger(pid)||pid<2))throw fail('BROWSER_PROFILE_OCCUPANCY_UNKNOWN');
      if(occupancy.pids.length)throw fail('BROWSER_PROCESS_REPLACED');
      return null;
    }
    const [port,browserPath]=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).trim().split(/\r?\n/);
    if(record.endpoint!=='ws://127.0.0.1:'+port+browserPath)throw fail('BROWSER_CONNECTION_STATE_INVALID');
    return record;
  }
  async connect(name,{launch=false}={}){
    let record=await this.existing(name);
    if(!record){
      if(!launch)throw fail('BROWSER_NOT_OPEN');
      const executable=await this.executable(name),directory=this.directory(name),profile=path.join(directory,'profile');
      await fs.mkdir(profile,{recursive:true,mode:0o700});
      const activePort=path.join(profile,'DevToolsActivePort');await fs.rm(activePort,{force:true});
      const child=spawn(executable,['--user-data-dir='+profile,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--enable-automation','--force-renderer-accessibility=complete','--no-first-run','--no-default-browser-check','about:blank'],{windowsHide:false,stdio:'ignore'});
      try{
        let launchError;child.once('error',error=>{launchError=error;});child.unref();
        for(let i=0;i<100;i++){
          if(launchError||child.exitCode!==null)throw fail('BROWSER_START_FAILED');
          try{
            const [port,browserPath]=(await fs.readFile(activePort,'utf8')).trim().split(/\r?\n/);
            if(!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535||!/^\/devtools\/browser\/[a-zA-Z0-9-]+$/.test(browserPath))throw Error();
            record={pid:child.pid,endpoint:'ws://127.0.0.1:'+port+browserPath};break;
          }catch{await delay(100);}
        }
        if(!record)throw fail('BROWSER_START_TIMEOUT');
        // A concurrent Chromium singleton may take this profile after the
        // empty-occupancy scan. Bind the endpoint to our live child before
        // recording it; a port file by itself is not ownership proof.
        const proof=await BrowserConnection.open(record.endpoint);
        try{
          const identity=await this.processIdentity?.(child.pid);
          const command=await proof.send('Browser.getBrowserCommandLine');
          const processes=await proof.send('SystemInfo.getProcessInfo');
          if(identity?.pid!==child.pid||String(identity.executable).toLowerCase()!==executable.toLowerCase()||!ownsProfile(identity.commandLine,profile)||
            !Array.isArray(command.arguments)||!command.arguments.some(argument=>ownsProfile(argument,profile))||
            !Array.isArray(processes.processInfo)||!processes.processInfo.some(process=>process.type==='browser'&&process.id===child.pid))throw fail('BROWSER_PROCESS_REPLACED');
        }finally{proof.close();}
        const target=path.join(directory,'connection.json'),temporary=target+'.'+randomUUID()+'.tmp';
        try{await fs.writeFile(temporary,JSON.stringify(record),{mode:0o600,flag:'wx'});await fs.rename(temporary,target);}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
      }catch(error){if(child.exitCode===null)child.kill();throw error;}
    }
    const connection=await BrowserConnection.open(record.endpoint);
    let state=this.sessions.get(name);
    if(!state||state.endpoint!==record.endpoint){state={endpoint:record.endpoint,windows:new Map(),tabs:new Map()};this.sessions.set(name,state);}
    state.pid=record.pid;
    return {connection,state};
  }
  async tabs(connection,state){
    const targets=(await connection.send('Target.getTargets')).targetInfos.filter(t=>t.type==='page'&&!t.subtype);
    const tabs=[];
    for(const target of targets){
      let window;try{window=await connection.send('Browser.getWindowForTarget',{targetId:target.targetId});}catch{continue;}
      if(!state.windows.has(window.windowId))state.windows.set(window.windowId,state.windows.size+1);
      if(!state.tabs.has(target.targetId))state.tabs.set(target.targetId,state.tabs.size+1);
      tabs.push({tabId:target.targetId,windowIndex:state.windows.get(window.windowId),tabIndex:state.tabs.get(target.targetId),title:target.title,url:target.url});
    }
    return tabs.sort((a,b)=>a.windowIndex-b.windowIndex||a.tabIndex-b.tabIndex);
  }
  async attached(connection,target,fn){
    const {sessionId}=await connection.send('Target.attachToTarget',{targetId:target.tabId,flatten:true});
    try{return await fn(sessionId);}finally{await connection.send('Target.detachFromTarget',{sessionId}).catch(()=>{});}
  }
  async observe(connection,session,expression){
    const {frameTree}=await connection.send('Page.getFrameTree',{},session);
    const {executionContextId}=await connection.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'Personal Commands observation'},session);
    return connection.send('Runtime.evaluate',{expression,contextId:executionContextId,returnByValue:true},session);
  }
  async active(connection,state,args,expectedTabId,{stage='activeTargetReadback',activationAcknowledged=false}={}){
    let previous=null,last=null,tabs=[],observedTargets=[];
    for(let attempt=0;attempt<20;attempt++){
      tabs=(await this.tabs(connection,state)).filter(t=>args.windowIndex===undefined||t.windowIndex===args.windowIndex);
      if(args.tabId){const target=tabs.find(t=>t.tabId===args.tabId);if(!target)throw fail('BROWSER_TAB_STALE');return target;}
      if(!tabs.length)throw fail('BROWSER_TAB_STALE');
      const visible=[],focused=[];observedTargets=[];
      for(const tab of tabs){
        const observation={tabId:tab.tabId,windowIndex:tab.windowIndex,tabIndex:tab.tabIndex,visible:null,focused:null};
        observedTargets.push(observation);
        try{
          const result=await this.attached(connection,tab,session=>this.observe(connection,session,'({visible:document.visibilityState==="visible",focused:document.hasFocus()})'));
          const value=result.result?.value;
          if(typeof value?.visible==='boolean')observation.visible=value.visible;
          if(typeof value?.focused==='boolean')observation.focused=value.focused;
          if(result.result?.value?.focused)focused.push(tab);if(result.result?.value?.visible)visible.push(tab);
        }catch{}
      }
      const candidate=focused.length===1&&visible.some(t=>t.tabId===focused[0].tabId)?focused[0]:focused.length===0&&visible.length===1?visible[0]:null;
      // Activation ACK is not a settled target readback. Read only; never
      // repeat activation or choose arbitrarily among multiple visible tabs.
      if(candidate&&candidate.tabId===previous&&(!expectedTabId||candidate.tabId===expectedTabId))return candidate;
      previous=candidate?.tabId??null;last=candidate;if(attempt<19)await delay(50);
    }
    const error=fail(expectedTabId&&last?'BROWSER_SWITCH_UNVERIFIED':'BROWSER_WINDOW_AMBIGUOUS');
    // Preserve the refusal rather than inventing a selected target. Bounded,
    // historical identity observations let the caller inspect fresh state and
    // continue a named read without replaying an earlier activation/navigation.
    error.details={stage,effectOutcome:activationAcknowledged?'unknown':'not_started',activationAcknowledged,
      foregroundVerified:false,observationsAreHistorical:true,...(expectedTabId?{expectedTabId}:{}),
      totalObservedTargets:observedTargets.length,observedTargets:observedTargets.slice(0,50),targetsTruncated:observedTargets.length>50,
      recoveryTool:'browser.list_tabs',repeatMutation:false,
      recovery:'Inspect fresh browser.list_tabs state. If the intended target is still present, read it with its explicit tabId and windowIndex. This does not verify foreground selection. Reconcile the original operation before repeating any create, navigate or activate action.'};
    throw error;
  }
  async navigate(connection,target,url){
    return this.attached(connection,target,async session=>{
      await connection.send('Page.enable',{},session);
      const navigated=await connection.send('Page.navigate',{url},session);
      if(navigated.errorText)throw fail('BROWSER_NAVIGATION_FAILED');
      for(let i=0;i<80;i++){
        const current=(await connection.send('Target.getTargetInfo',{targetId:target.tabId})).targetInfo;
        const frame=(await connection.send('Page.getFrameTree',{},session)).frameTree.frame;
        const page=await this.observe(connection,session,'({url:location.href,ready:document.readyState})').catch(()=>null);
        const committed=navigated.loaderId?frame.loaderId===navigated.loaderId:current.url===url;
        if(committed&&page?.result?.value?.ready==='complete'&&page.result.value.url===current.url&&current.url!=='about:blank')return {...target,title:current.title,url:current.url,navigated:true,verified:true};
        await delay(100);
      }
      throw fail('BROWSER_NAVIGATION_OUTCOME_UNCERTAIN');
    });
  }
  call(method,args={}){
    const run=this.tail.then(()=>this.execute(method,args)).then(result=>{
      const name=browserName(args.browser??args.app);
      return {...result,browserPid:this.sessions.get(name)?.pid,nativeApp:name==='chrome'?'chrome.exe':'msedge.exe'};
    });this.tail=run.catch(()=>{});return run;
  }
  async execute(method,args){
    const destination=['openUrl','navigate'].includes(method)?httpUrl(args.url):null;
    if(['navigate','switchTab'].includes(method)&&!args.tabId)throw fail('BROWSER_TAB_ID_REQUIRED');
    const name=browserName(args.browser??args.app),{connection,state}=await this.connect(name,{launch:method==='openUrl'});
    try{
      if(method==='openUrl'){
        const {targetId}=await connection.send('Target.createTarget',{url:'about:blank'});
        const target=(await this.tabs(connection,state)).find(t=>t.tabId===targetId);if(!target)throw fail('BROWSER_TAB_STALE');
        const result=await this.navigate(connection,target,destination);await connection.send('Target.activateTarget',{targetId});return {browser:name,profile:'Personal Commands',opened:true,...result};
      }
      if(method==='listTabs'){const all=(await this.tabs(connection,state)).filter(t=>args.windowIndex===undefined||t.windowIndex===args.windowIndex),snapshotSha256=createHash('sha256').update(JSON.stringify(all.map(t=>[t.windowIndex,t.tabId,t.url]))).digest('hex');if(args.expectedSnapshot&&args.expectedSnapshot!==snapshotSha256)throw fail('BROWSER_TAB_STALE');const offset=args.offset??0,tabs=all.slice(offset,offset+(args.limit??50)),next=offset+tabs.length;return {browser:name,profile:'Personal Commands',count:tabs.length,totalTabs:all.length,offset,nextOffset:next<all.length?next:null,moreAvailable:next<all.length,truncated:next<all.length,snapshotSha256,tabs};}
      if(method==='switchTab'){
        const tabs=await this.tabs(connection,state),target=tabs.find(t=>t.tabId===args.tabId);
        if(!target||args.tabIndex!==undefined&&target.tabIndex!==args.tabIndex||args.windowIndex!==undefined&&target.windowIndex!==args.windowIndex||args.expectedUrl&&target.url!==args.expectedUrl)throw fail('BROWSER_TAB_STALE');
        await connection.send('Target.activateTarget',{targetId:target.tabId});
        const selected=await this.active(connection,state,{windowIndex:target.windowIndex},target.tabId,{stage:method,activationAcknowledged:true});
        if(selected.tabId!==target.tabId)throw fail('BROWSER_SWITCH_UNVERIFIED');
        return {...target,browser:name,switched:true,verified:true,activeUrl:selected.url};
      }
      const target=await this.active(connection,state,args,undefined,{stage:method});
      if(method==='frontUrl')return {browser:name,...target};
      if(method==='frontTitle')return {browser:name,title:target.title,tabId:target.tabId,windowIndex:target.windowIndex,tabIndex:target.tabIndex};
      if(method==='navigate')return {browser:name,...await this.navigate(connection,target,destination)};
      if(method==='verificationStatus'){
        const observedRecords=await readVerificationRecords(this.config.humanVerificationGuardFile);
        const nodes=await this.attached(connection,target,session=>connection.send('Accessibility.getFullAXTree',{depth:8},session));
        const text=[target.url,target.title,...nodes.nodes.slice(0,args.maxElements??350).map(n=>n.name?.value??'')].join('\n');
        const detected=verification.test(text),file=this.config.humanVerificationGuardFile,current={browser:name,provider:'CDP',processId:state.pid,browserSessionId:createHash('sha256').update(state.endpoint).digest('hex'),tabId:target.tabId};
        let paused=detected;
        if(detected)await recordVerification(file,{detectedAt:new Date().toISOString(),...current,url:target.url,title:target.title});
        else{
          if(nodes.nodes.length>=(args.maxElements??350))return {detected:null,humanRequired:null,automationPaused:true,complete:false,browser:name};
          paused=(await resolveVerification(file,current,{observedRecords})).activeRecords.length>0;
        }
        return {detected,humanRequired:paused,automationPaused:paused,browser:name,url:target.url,title:target.title};
      }
      throw fail('BROWSER_METHOD_UNSUPPORTED');
    }finally{connection.close();}
  }
}

export function windowsBrowserProviders(config,options){
  const browser=new WindowsBrowser(config,options);
  const methods={open_url:'openUrl',front_url:'frontUrl',front_title:'frontTitle',list_tabs:'listTabs',navigate:'navigate',switch_tab:'switchTab',verification_status:'verificationStatus'};
  return Object.entries(methods).map(([name,method])=>({tool:'browser.'+name,platform:'win32',inputProperties:{...(method!=='openUrl'&&method!=='listTabs'?{tabId:{type:'string',minLength:1,maxLength:100}}:{}),...(method!=='openUrl'?{windowIndex:{type:'integer',minimum:1}}:{})},...(['navigate','switchTab'].includes(method)?{inputRequired:['tabId']}:{}),description:`Windows browser ${name} in the persistent Personal Commands browser profile. Microsoft Edge is the default; Google Chrome is also supported. Open a URL first; websites may need an initial sign-in in this profile. Inspect browser.list_tabs and pass its stable tabId for navigation or switching. Tab indices are stable within this browser session.`,execute:args=>browser.call(method,args)}));
}
