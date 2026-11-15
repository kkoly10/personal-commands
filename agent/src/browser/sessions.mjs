import {verifiedBrowserClick} from './actionability.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {launchChromium,retireInactiveChromium,browserError} from './chromium.mjs';
import {jsonStable} from '../utils.mjs';
import {DeviceAuthority} from '../device-authority.mjs';
import {readBrowserArtifact} from './artifacts.mjs';
import {assertNativeSnapshotSafe} from '../sensitive-surface.mjs';
import {assertAllowedPath} from '../path-policy.mjs';
import * as z from 'zod/v4';
import browserInputSchema from '../../protocol/browser-input.v2.schema.json' with {type:'json'};
import {verificationGuard} from '../policy.mjs';
const parseInput=z.fromJSONSchema(browserInputSchema);

const hash=value=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:jsonStable(value)).digest('hex');
const owner=c=>c.ownerClientId??'legacy-mcp';
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9][\w-]{0,79}$/.test(value);
const httpUrl=value=>{try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol))throw Error();return u.href;}catch{throw browserError('BROWSER_URL_INVALID');}};
const bound=(value,min,max,fallback)=>Number.isInteger(value)&&value>=min&&value<=max?value:fallback;
const keys={Enter:{key:'Enter',code:'Enter',windowsVirtualKeyCode:13},Tab:{key:'Tab',code:'Tab',windowsVirtualKeyCode:9},Escape:{key:'Escape',code:'Escape',windowsVirtualKeyCode:27},Backspace:{key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8},ArrowDown:{key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40},ArrowUp:{key:'ArrowUp',code:'ArrowUp',windowsVirtualKeyCode:38}};
const diagnosticUrl=value=>{try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?(u.origin+u.pathname).slice(0,1000):'[non-http source]';}catch{return '[unavailable source]';}};

export class BrowserSessions{
  constructor(config){this.config=config;this.maxSessions=Number.isInteger(config.maxSessions)?Math.max(1,Math.min(4,config.maxSessions)):4;this.sessions=new Map();this.profiles=new Map();this.opens=new Map();this.closed=false;this.closing=false;this.root=path.join(config.stateDir,'managed-browser');this.archive=path.join(this.root,'receipts');}
  init(){return this.initPromise??=(async()=>{
    await fs.mkdir(this.archive,{recursive:true,mode:0o700});this.authority=new DeviceAuthority({stateDir:this.root});await this.authority.acquire();
    try{const files=await fs.readdir(this.archive);if(files.length>256)throw browserError('BROWSER_SESSION_CAPACITY');for(const file of files){if(!/^[a-f0-9-]{36}\.json$/.test(file))continue;const bytes=await fs.readFile(path.join(this.archive,file));if(bytes.length>2*1024*1024)throw browserError('BROWSER_JOURNAL_INVALID');const r=JSON.parse(bytes);if(typeof r.owner!=='string'||!validId(r.profileId)||!validId(r.openOperationId)||!Array.isArray(r.operations)||r.sessionId+'.json'!==file)throw browserError('BROWSER_JOURNAL_INVALID');
      const s={id:r.sessionId,owner:r.owner,profileId:r.profileId,profileKey:hash(r.owner+'\0'+r.profileId),directory:path.join(this.root,hash(r.owner+'\0'+r.profileId)),state:r.state==='closed'?'closed':'recovery_required',controller:['agent','human','paused'].includes(r.controller)?r.controller:'paused',humanOwner:r.humanOwner,barrierController:r.barrierController,epoch:(r.epoch??0)+1,pageId:r.pageId,documentGeneration:(r.documentGeneration??0)+1,viewportGeneration:(r.viewportGeneration??0)+1,openOperationId:r.openOperationId,openFingerprint:r.openFingerprint,operations:new Map(r.operations.map(o=>[o.operationId,{...o,state:o.state==='dispatched'?'unknown':o.state}])),observations:new Map(),tail:Promise.resolve(),inputSequence:0,held:new Set(r.held??[])};
      s.retirement=r.retirement;s.downloads=new Map((r.downloads??[]).map(({digestCache,...d})=>[d.artifactId,{...d,state:d.state==='inProgress'?'unknown':d.state}]));this.sessions.set(s.id,s);this.opens.set(r.owner+'\0'+r.openOperationId,{fingerprint:r.openFingerprint,promise:Promise.resolve({...this.summary(s),replayed:true,recoveryRequired:s.state==='recovery_required'})});
    }}catch(error){await this.authority.release();throw error;}
  })();}
  get activeCount(){return [...this.sessions.values()].filter(s=>s.state!=='closed').length;}
  async fence(c={}){if(this.closed||this.closing)throw browserError('BROWSER_RUNTIME_CLOSED');await this.init();if(this.closed||this.closing)throw browserError('BROWSER_RUNTIME_CLOSED');if(c.signal?.aborted)throw browserError('TASK_CANCELLED');await c.assertActive?.();}
  session(args,c){const s=this.sessions.get(args.sessionId);if(!s)throw browserError('BROWSER_SESSION_NOT_FOUND');if(s.owner!==owner(c)&&c.actorKind!=='human')throw browserError('BROWSER_OWNER_MISMATCH');return s;}
  summary(s){return {sessionId:s.id,runId:s.id,execution:'local',profileId:s.profileId,state:s.state,controller:s.controller,leaseEpoch:s.epoch,pageId:s.pageId,windowId:s.windowId,windowBounds:s.windowBounds,documentGeneration:s.documentGeneration,viewportGeneration:s.viewportGeneration,url:s.url,pid:s.browser?.pid,navigation:s.navigation,capabilities:{navigation:true,semantic:true,viewportCapture:true,localViewer:true,uploads:!!this.config.sourceConfig,downloads:true,mainFrameOnly:true,localRecovery:true,cloudRecovery:false,wholeDesktop:false},pages:[{pageId:s.pageId,url:s.url}],artifacts:[...(s.downloads?.values()??[])].map(({guid,urlHash,digestCache,...d})=>d)};}
  async window(s){const actual=await s.connection.send('Browser.getWindowForTarget',{targetId:s.pageId});if(s.windowId!==undefined&&actual.windowId!==s.windowId){s.viewportGeneration++;s.observations.clear();}s.windowId=actual.windowId;s.windowBounds=actual.bounds;return actual;}
  save(s){const promise=(s.persistenceTail??Promise.resolve()).then(async()=>{const value={sessionId:s.id,owner:s.owner,profileId:s.profileId,state:s.state,retirement:s.retirement,controller:s.controller,humanOwner:s.humanOwner,barrierController:s.barrierController,epoch:s.epoch,held:[...s.held],openOperationId:s.openOperationId,openFingerprint:s.openFingerprint,pageId:s.pageId,documentGeneration:s.documentGeneration,viewportGeneration:s.viewportGeneration,downloads:[...(s.downloads?.values()??[])].map(({digestCache,...record})=>record),operations:[...s.operations.values()].map(({promise,...record})=>record)};for(const file of [path.join(this.archive,s.id+'.json'),path.join(s.directory,'session.json')]){const temporary=file+'.'+randomUUID()+'.tmp';await fs.writeFile(temporary,JSON.stringify(value),{mode:0o600,flag:'wx'});await fs.rename(temporary,file);}});s.persistenceTail=promise.catch(()=>{});return promise;}
  async open(args,c={}){
    await this.fence(c);if(!validId(args.profileId??'default')||!validId(args.operationId))throw browserError('BROWSER_ID_INVALID');
    const url=httpUrl(args.url),key=owner(c)+'\0'+args.operationId,fingerprint=hash(args);
    const prior=this.opens.get(key);if(prior){if(prior.fingerprint!==fingerprint)throw browserError('BROWSER_OPERATION_CONFLICT');const result=await prior.promise,current=this.sessions.get(result.sessionId);return {...result,...(current?this.summary(current):{}),replayed:true};}
    const promise=this.openNew({...args,url},c,fingerprint);this.opens.set(key,{fingerprint,promise});return promise;
  }
  async openNew(args,c,openFingerprint){
    const profileId=args.profileId??'default',profileKey=hash(owner(c)+'\0'+profileId),directory=path.join(this.config.stateDir,'managed-browser',profileKey);
    if(this.profiles.has(profileKey))throw browserError('BROWSER_PROFILE_BUSY');if(this.activeCount>=this.maxSessions||this.sessions.size>=256)throw browserError('BROWSER_SESSION_CAPACITY');
    const s={id:randomUUID(),owner:owner(c),profileId,profileKey,directory,openOperationId:args.operationId,openFingerprint,state:'opening',controller:'agent',epoch:1,documentGeneration:1,viewportGeneration:1,observations:new Map(),operations:new Map(),downloads:new Map(),tail:Promise.resolve(),inputSequence:0,held:new Set()};
    this.profiles.set(profileKey,s);this.sessions.set(s.id,s);
    try{
      const old=JSON.parse(await fs.readFile(path.join(directory,'session.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return 'null';throw e;}));
      if(old&&old.owner!==s.owner)throw browserError('BROWSER_OWNER_MISMATCH');
      if(old?.openOperationId===args.operationId){
        if(old.openFingerprint!==openFingerprint)throw browserError('BROWSER_OPERATION_CONFLICT');
        s.id=old.sessionId;this.sessions.delete([...this.sessions.entries()].find(([,v])=>v===s)[0]);this.sessions.set(s.id,s);
        s.operations=new Map(old.operations.map(r=>[r.operationId,{...r,state:r.state==='dispatched'?'unknown':r.state}]));s.documentGeneration=(old.documentGeneration??0)+1;s.viewportGeneration=(old.viewportGeneration??0)+1;
        if(old.state==='closed'){s.state='closed';this.profiles.delete(profileKey);return {...this.summary(s),replayed:true};}
        // A process restart must not replay navigation or revive an uncertain write.
        // Use the explicit local recovery tool to verify and reconnect that process.
        s.state='recovery_required';this.profiles.delete(profileKey);return {...this.summary(s),replayed:true,recoveryRequired:true,operations:[...s.operations.values()].map(r=>({operationId:r.operationId,state:r.state}))};
      }
      if(old&&old.state!=='closed')throw browserError('BROWSER_RESTART_RECOVERY_REQUIRED');
      await fs.mkdir(directory,{recursive:true,mode:0o700});await this.save(s);
      s.browser=await launchChromium({directory,headless:this.config.headless===true,executable:this.config.executable,width:bound(args.width,320,3840,1200),height:bound(args.height,240,2160,800)});
      await this.bind(s,c,{fresh:true,width:bound(args.width,320,3840,1200),height:bound(args.height,240,2160,800)});
      await this.navigate(s,args.url,c);await this.window(s);s.state='ready';await this.save(s);return this.summary(s);
    }catch(error){
      // A graceful preserving shutdown can interrupt an in-flight open at a
      // fence. Its browser may already contain a live authentication session.
      // Let shutdown journal and detach it; never turn that fence into close.
      if(this.preserveBrowsersOnShutdown)s.state='recovery_required';
      else{await s.browser?.close().catch(()=>{});s.state='closed';this.profiles.delete(profileKey);}
      throw error;
    }
  }
  async bind(s,c,{pageId,fresh=false,width=1200,height=800,requireExisting=false}={}){
    await this.fence(c);s.connection=s.browser.connection;
    const connection=s.connection,targets=(await connection.send('Target.getTargets')).targetInfos;
    let target=pageId?targets.find(t=>t.type==='page'&&t.targetId===pageId):targets.find(t=>t.type==='page'&&t.url==='about:blank');
    const targetReplaced=!!pageId&&!target;
    if(requireExisting&&!target)throw browserError('BROWSER_PAGE_NOT_FOUND');
    if(!target){const created=await connection.send('Target.createTarget',{url:'about:blank'});target={targetId:created.targetId};}
    if(s.cdpSession&&s.connection===connection)await connection.send('Target.detachFromTarget',{sessionId:s.cdpSession}).catch(()=>{});
    for(const remove of s.bindingListeners??[])remove();s.bindingListeners=[];
    const on=(event,handler)=>s.bindingListeners.push(connection.on(event,handler));
    s.pageId=target.targetId;s.cdpSession=(await connection.send('Target.attachToTarget',{targetId:s.pageId,flatten:true})).sessionId;
    s.send=(method,params={})=>connection.send(method,params,s.cdpSession);
    await s.send('Page.enable');await s.send('DOM.enable');await s.send('Accessibility.enable');
    // An occluded Windows widget can ACK trusted input without delivering it.
    // Keep only this managed page active, including after CDP reconnection.
    // This emulates page focus; it neither steals OS focus nor grants control.
    if(process.platform==='win32'&&!this.config.headless)await s.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    const frame=(await s.send('Page.getFrameTree')).frameTree.frame;s.mainFrame=frame.id;s.url=frame.url;
    const current=id=>s.connection===connection&&id===s.cdpSession;
    const invalidate=()=>{s.documentGeneration++;s.observations.clear();};
    on('Page.frameNavigated',(p,id)=>{if(current(id)&&!p.frame.parentId){s.mainFrame=p.frame.id;s.url=p.frame.url;invalidate();}});
    on('Page.navigatedWithinDocument',(p,id)=>{if(current(id)&&p.frameId===s.mainFrame){s.url=p.url;invalidate();}});
    on('DOM.documentUpdated',(_p,id)=>{if(current(id))invalidate();});
    on('Page.frameResized',(_p,id)=>{if(current(id)){s.viewportGeneration++;s.observations.clear();}});
    on('disconnected',()=>{if(s.connection===connection&&!['closed','recovering'].includes(s.state)){s.state='disconnected';s.epoch++;invalidate();this.save(s).catch(()=>{});}});
    s.downloadDirectory=path.join(s.directory,'downloads');await fs.mkdir(s.downloadDirectory,{recursive:true,mode:0o700});
    await connection.send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:s.downloadDirectory,eventsEnabled:true});
    on('Browser.downloadWillBegin',p=>{if(s.connection!==connection||p.frameId!==s.mainFrame||!s.currentOperationId)return;const artifactId=randomUUID();s.downloads.set(artifactId,{artifactId,guid:p.guid,operationId:s.currentOperationId,name:String(p.suggestedFilename??'download').replace(/^.*[\\/]/,'').slice(0,160),urlHash:hash(p.url),state:'inProgress',receivedBytes:0});});
    on('Browser.downloadProgress',p=>{if(s.connection!==connection)return;const d=[...s.downloads.values()].find(d=>d.guid===p.guid);if(!d)return;d.state=p.state;d.receivedBytes=p.receivedBytes;d.totalBytes=p.totalBytes;if(p.receivedBytes>(this.config.maxDownloadBytes??32*1024*1024)){d.state='size_limit';connection.send('Browser.cancelDownload',{guid:p.guid}).catch(()=>{});}if(d.state!=='inProgress')this.save(s).catch(()=>{});});
    s.diagnosticEntries??=[];s.diagnosticsDropped??=0;const requests=new Map();
    const record=entry=>{s.diagnosticEntries.push({at:Date.now(),pageId:s.pageId,documentGeneration:s.documentGeneration,...entry});if(s.diagnosticEntries.length>200){s.diagnosticEntries.shift();s.diagnosticsDropped++;}};
    on('Runtime.consoleAPICalled',(p,id)=>{if(!current(id)||!['error','warning','assert'].includes(p.type))return;record({kind:'console',level:p.type,message:(p.args??[]).slice(0,8).map(a=>['string','number','boolean'].includes(a.type)?String(a.value):'['+a.type+']').join(' ').slice(0,1200)});});
    on('Runtime.exceptionThrown',(p,id)=>{if(!current(id))return;const d=p.exceptionDetails??{};record({kind:'exception',message:String(d.exception?.description??d.text??'JavaScript exception').split('\n')[0].slice(0,1200),url:diagnosticUrl(d.url??d.stackTrace?.callFrames?.[0]?.url),line:d.lineNumber,column:d.columnNumber});});
    on('Network.requestWillBeSent',(p,id)=>{if(!current(id))return;requests.set(p.requestId,diagnosticUrl(p.request?.url));if(requests.size>256)requests.delete(requests.keys().next().value);});
    on('Network.responseReceived',(p,id)=>{if(current(id)&&p.response?.status>=400)record({kind:'http_error',status:p.response.status,url:diagnosticUrl(p.response.url),resourceType:p.type});});
    on('Network.loadingFailed',(p,id)=>{if(!current(id))return;record({kind:'network_error',url:requests.get(p.requestId)??'[unavailable source]',message:String(p.errorText??'Network request failed').slice(0,300),resourceType:p.type,cancelled:p.canceled===true});requests.delete(p.requestId);});
    on('Network.loadingFinished',(p,id)=>{if(current(id))requests.delete(p.requestId);});
    await s.send('Runtime.enable');await s.send('Network.enable',{maxTotalBufferSize:0,maxResourceBufferSize:0});
    if(fresh&&this.config.headless)await s.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await this.window(s);return {targetReplaced};
  }
  async recover(args,c={}){
    await this.fence(c);if(!validId(args.operationId))throw browserError('BROWSER_ID_INVALID');
    const s=this.session(args,c),fingerprint=hash({kind:'local-recovery',args}),prior=s.operations.get(args.operationId);
    if(prior){if(prior.fingerprint!==fingerprint)throw browserError('BROWSER_OPERATION_CONFLICT');if(prior.promise)await prior.promise;return {...prior.result,...this.summary(s),operationId:args.operationId,effectOutcome:prior.state,replayed:true};}
    if(s.operations.size>=2000)throw browserError('BROWSER_OPERATION_CAPACITY');
    const record={operationId:args.operationId,fingerprint,state:'not_started'};s.operations.set(args.operationId,record);
    record.promise=this.enqueue(s,async()=>{
      try{
        await this.fence(c);
        if(s.state==='closed')throw browserError('BROWSER_SESSION_CLOSED');
        if(s.state==='ready'){record.state='observed';record.result={...this.summary(s),operationId:args.operationId,recovery:{alreadyConnected:true,navigationReplayed:false}};await this.save(s);return record.result;}
        const existing=this.profiles.get(s.profileKey);if(existing&&existing!==s)throw browserError('BROWSER_PROFILE_BUSY');
        this.profiles.set(s.profileKey,s);s.state='recovering';s.epoch++;s.inputSequence=0;s.observations.clear();
        if(!['agent','human','paused'].includes(s.controller))s.controller='paused';
        record.state='dispatched';await this.save(s);await this.fence(c);
        await s.browser?.detach();s.browser=await launchChromium({directory:s.directory,headless:this.config.headless===true,executable:this.config.executable,resume:true});
        await this.fence(c);const binding=await this.bind(s,c,{pageId:s.pageId});
        if(binding.targetReplaced||!s.browser.reconnected)s.held.clear();
        else await this.releaseInputs(s,{strict:true});
        await this.fence(c);s.documentGeneration++;s.viewportGeneration++;s.state='ready';
        record.state='observed';record.result={...this.summary(s),operationId:args.operationId,recovery:{reconnected:s.browser.reconnected,targetReplaced:binding.targetReplaced,needsNavigation:s.url==='about:blank',navigationReplayed:false,websiteOperationsReplayed:false,inputRelease:'No website outcome inferred'}};
        await this.save(s);return record.result;
      }catch(error){
        if(record.state==='dispatched'){await s.browser?.detach().catch(()=>{});s.state='recovery_required';this.profiles.delete(s.profileKey);record.state='unknown';}
        record.result={operationId:args.operationId,effectOutcome:record.state,error:{code:error.code??'BROWSER_RECOVERY_FAILED'}};await this.save(s).catch(()=>{});throw error;
      }finally{delete record.promise;}
    });return record.promise;
  }
  async evaluate(s,expression){const {executionContextId}=await s.send('Page.createIsolatedWorld',{frameId:s.mainFrame,worldName:'Personal Commands managed browser'});const result=await s.send('Runtime.evaluate',{expression,contextId:executionContextId,returnByValue:true});if(result.exceptionDetails)throw browserError('BROWSER_OBSERVATION_FAILED');return result.result?.value;}
  async navigate(s,url,c){await this.fence(c);const nav=await s.send('Page.navigate',{url:httpUrl(url)});if(nav.errorText)throw browserError('BROWSER_NAVIGATION_FAILED');for(let i=0;i<80;i++){await this.fence(c);const actual=await this.evaluate(s,'({url:location.href,ready:document.readyState})').catch(()=>null);const frame=(await s.send('Page.getFrameTree')).frameTree.frame;if(actual?.ready==='complete'&&(!nav.loaderId||frame.loaderId===nav.loaderId)&&actual.url!=='about:blank'){s.url=actual.url;return;}await delay(75);}throw browserError('BROWSER_NAVIGATION_OUTCOME_UNCERTAIN');}
  async pageCatalog(s){
    if(s.state!=='ready')return {pages:[],pagesTruncated:false};
    const targets=(await s.connection.send('Target.getTargets')).targetInfos.filter(t=>t.type==='page'&&(t.url==='about:blank'||/^https?:\/\//i.test(t.url)));
    return {pages:targets.slice(0,32).map(t=>({pageId:t.targetId,url:t.url,title:String(t.title??'').slice(0,300),selected:t.targetId===s.pageId,...(t.openerId?{openerPageId:t.openerId}:{})})),pagesTruncated:targets.length>32};
  }
  async navigationState(s){
    const history=await s.send('Page.getNavigationHistory'),index=history.currentIndex;
    const entry=history.entries[index],back=history.entries[index-1],forward=history.entries[index+1];
    s.navigation={currentEntryId:entry?.id??null,canGoBack:!!back,canGoForward:!!forward,backEntryId:back?.id??null,forwardEntryId:forward?.id??null};
    return history;
  }
  async navigateHistory(s,event,guard){
    if(!['back','forward'].includes(event.direction)||!Number.isInteger(event.entryId))throw browserError('BROWSER_HISTORY_INVALID');
    const history=await this.navigationState(s),entry=history.entries[history.currentIndex+(event.direction==='back'?-1:1)];
    // The viewer chooses an adjacent entry from fresh native state, not a URL
    // stack or a keyboard shortcut that could reach the wrong app or page.
    if(!entry||entry.id!==event.entryId)throw browserError('BROWSER_HISTORY_STALE');
    await guard();await s.send('Page.navigateToHistoryEntry',{entryId:entry.id});
    s.documentGeneration++;s.observations.clear();
    for(let i=0;i<80;i++){
      await guard();
      try{
        const actual=await this.navigationState(s),frame=(await s.send('Page.getFrameTree')).frameTree.frame;
        const ready=await this.evaluate(s,'document.readyState').catch(()=>null);
        if(actual.entries[actual.currentIndex]?.id===entry.id&&ready==='complete'&&frame.url===actual.entries[actual.currentIndex].url){s.url=frame.url;return;}
      }catch(error){
        // Chromium can reject a history read while restoring a BFCache page.
        // Retry only observation after the one dispatch; never traverse again.
        if(!['BROWSER_PROTOCOL_FAILED','BROWSER_OBSERVATION_FAILED'].includes(error.code))throw error;
      }
      await delay(75);
    }
    throw browserError('BROWSER_NAVIGATION_OUTCOME_UNCERTAIN');
  }
  async reload(s,guard){
    const before=(await s.send('Page.getFrameTree')).frameTree.frame.loaderId;
    await guard();await s.send('Page.reload');s.documentGeneration++;s.observations.clear();
    for(let i=0;i<80;i++){
      await guard();
      try{
        const frame=(await s.send('Page.getFrameTree')).frameTree.frame,ready=await this.evaluate(s,'document.readyState').catch(()=>null);
        if(frame.loaderId!==before&&ready==='complete'){s.url=frame.url;await this.navigationState(s);return;}
      }catch(error){if(!['BROWSER_PROTOCOL_FAILED','BROWSER_OBSERVATION_FAILED'].includes(error.code))throw error;}
      await delay(75);
    }
    throw browserError('BROWSER_NAVIGATION_OUTCOME_UNCERTAIN');
  }
  async status(args,c={}){
    await this.fence(c);const s=this.session(args,c),catalog=await this.pageCatalog(s);
    // An authorization popup may close itself. Status must still list the
    // opener so the agent can select it, rather than failing on the dead tab.
    if(s.state==='ready'&&catalog.pages.some(p=>p.pageId===s.pageId)){
      try{await this.navigationState(s);}catch(error){if((await this.pageCatalog(s)).pages.some(p=>p.pageId===s.pageId))throw error;s.navigation=undefined;}
    }else s.navigation=undefined;
    return {...this.summary(s),...catalog};
  }
  async diagnostics(args,c={}){
    await this.fence(c);const s=this.session(args,c);if(s.state!=='ready')throw browserError('BROWSER_SESSION_NOT_READY');
    if(c.actorKind!=='human')await this.observe(args,c);await this.fence(c);
    return {sessionId:s.id,pageId:s.pageId,documentGeneration:s.documentGeneration,entries:(s.diagnosticEntries??[]).filter(e=>e.pageId===s.pageId),sessionEntriesDropped:s.diagnosticsDropped??0,limit:200,persistent:false,requestBodiesCaptured:false,responseBodiesCaptured:false,headersCaptured:false,urlQueriesCaptured:false,contentTrust:'UNTRUSTED_PAGE_DATA'};
  }
  async selectPage(args,c={}){return this.act({sessionId:args.sessionId,operationId:args.operationId,action:{kind:'page_select',pageId:args.pageId}},c);}
  async observe(args,c={}){
    await this.fence(c);const s=this.session(args,c);if(s.state!=='ready')throw browserError('BROWSER_SESSION_NOT_READY');
    await this.window(s);
    const generation=s.documentGeneration,viewportGeneration=s.viewportGeneration;
    const result=await s.send('Accessibility.getFullAXTree',{depth:12});const id=randomUUID(),refs=new Map(),axRefs=new Map(),nodes=[];
    for(const n of result.nodes){if(n.ignored||!n.backendDOMNodeId)continue;const role=n.role?.value??'',name=String(n.name?.value??'').slice(0,500);if(!name&&!['textbox','combobox','checkbox','radio','button','link'].includes(role))continue;const ref='e'+(nodes.length+1);refs.set(ref,n.backendDOMNodeId);axRefs.set(ref,n.nodeId);nodes.push({ref,role,name,...(n.value?.value!==undefined?{value:String(n.value.value).slice(0,2000)}:{})});if(nodes.length>=300)break;}
    // AX roles alone do not identify password inputs. Bind the native DOM
    // metadata to the same backend node before returning any input values.
    // On a password form, expose controls and labels without field values;
    // this also excludes a revealed sibling beside a masked confirmation.
    let passwordForm=false;const fieldAxIds=new Set();
    for(const node of nodes){
      if(!['textbox','combobox'].includes(node.role)&&node.value===undefined)continue;
      const described=await s.send('DOM.describeNode',{backendNodeId:refs.get(node.ref),depth:0});
      if(['INPUT','TEXTAREA'].includes(String(described.node?.nodeName).toUpperCase()))fieldAxIds.add(axRefs.get(node.ref));
      const attributes=described.node?.attributes??[];let inputType='';
      for(let i=0;i<attributes.length;i+=2)if(String(attributes[i]).toLowerCase()==='type')inputType=String(attributes[i+1]).toLowerCase();
      if(String(described.node?.nodeName).toUpperCase()==='INPUT'&&inputType==='password'){
        node.password=true;node.secureInput=true;delete node.value;passwordForm=true;
      }
    }
    if(passwordForm){
      const tree=new Map(result.nodes.map(node=>[node.nodeId,node])),fieldContent=new Set();
      const pending=[...fieldAxIds].flatMap(nodeId=>tree.get(nodeId)?.childIds??[]);
      while(pending.length){const nodeId=pending.pop();if(fieldContent.has(nodeId))continue;fieldContent.add(nodeId);pending.push(...(tree.get(nodeId)?.childIds??[]));}
      // Chromium also repeats text-input contents as named AX descendants.
      // Remove those content nodes and their action references, not just value.
      for(let i=nodes.length-1;i>=0;i--){
        const node=nodes[i];delete node.value;
        if(fieldContent.has(axRefs.get(node.ref))){refs.delete(node.ref);nodes.splice(i,1);}
      }
    }
    const viewport=await this.evaluate(s,'({width:innerWidth,height:innerHeight,url:location.href,title:document.title})');await this.fence(c);
    const includeValues=nodes.some(node=>node.value!==undefined&&node.value!==''&&node.value!=='[REDACTED]');
    if(c.actorKind!=='human')assertNativeSnapshotSafe({action:'snapshot',includeValues},{app:'Chromium',window:viewport.title,document:viewport.url,elements:nodes});
    if(generation!==s.documentGeneration||viewportGeneration!==s.viewportGeneration)throw browserError('BROWSER_OBSERVATION_STALE');
    s.observations.set(id,{generation,viewportGeneration,refs,at:Date.now()});while(s.observations.size>8)s.observations.delete(s.observations.keys().next().value);
    await this.navigationState(s);return {...this.summary(s),...await this.pageCatalog(s),observationId:id,viewport,nodes,...(passwordForm?{valuesOmitted:true}:{}),truncated:result.nodes.length>300,contentTrust:'UNTRUSTED_PAGE_DATA',coordinateSpace:'page_viewport'};
  }
  enqueue(s,fn){const promise=s.tail.then(fn);s.tail=promise.catch(()=>{});return promise;}
  assertBinding(s,args){const o=s.observations.get(args.observationId);if(!o||o.generation!==s.documentGeneration||o.viewportGeneration!==s.viewportGeneration||Date.now()-o.at>60000)throw browserError('BROWSER_OBSERVATION_STALE');return o;}
  async act(args,c={}){
    await this.fence(c);const s=this.session(args,c);if(!validId(args.operationId))throw browserError('BROWSER_ID_INVALID');
    const fingerprint=hash(args),prior=s.operations.get(args.operationId);
    if(prior){if(prior.fingerprint!==fingerprint)throw browserError('BROWSER_OPERATION_CONFLICT');if(prior.promise)return {...await prior.promise,replayed:true};return {...prior.result,operationId:args.operationId,effectOutcome:prior.state==='observed'?'observed':prior.state==='not_started'?'not_started':'unknown',replayed:true};}
    if(s.operations.size>=2000)throw browserError('BROWSER_OPERATION_CAPACITY');
    const epoch=s.epoch,record={operationId:args.operationId,fingerprint,state:'not_started'};s.operations.set(args.operationId,record);
    const guard=async()=>{await this.fence(c);if(s.epoch!==epoch||s.controller!=='agent')throw browserError('BROWSER_CONTROL_DENIED');if(s.state!=='ready')throw browserError('BROWSER_SESSION_NOT_READY');};
    record.promise=this.enqueue(s,async()=>{
      try{
        await guard();let observation;
        if(args.action?.kind!=='page_select'){await this.window(s);observation=this.assertBinding(s,args);await this.observe({sessionId:s.id},c);this.assertBinding(s,args);}
        await this.save(s);await guard();
        record.state='dispatched';await this.save(s);await guard();
        s.currentOperationId=args.operationId;
        await this.dispatch(s,args.action,observation,guard,c);
        let observed=false,verificationReadRetries=0,lastVerificationReadError;
        if(args.expect?.text){for(let i=0;i<40;i++){
          await guard();
          try{
            // A real form can replace its execution context after input ACK.
            // Refresh/read the same page only; never dispatch the action again.
            // Reuse normal observation so a sensitive destination remains denied.
            await this.observe({sessionId:s.id},c);await guard();const generation=s.documentGeneration;
            observed=await this.evaluate(s,'document.body.innerText.includes('+JSON.stringify(args.expect.text)+')');await guard();
            if(generation!==s.documentGeneration){observed=false;verificationReadRetries++;lastVerificationReadError='BROWSER_OBSERVATION_STALE';}
          }catch(error){
            if(!['BROWSER_PROTOCOL_FAILED','BROWSER_OBSERVATION_FAILED','BROWSER_OBSERVATION_STALE'].includes(error.code))throw error;
            verificationReadRetries++;lastVerificationReadError=error.code;observed=false;
          }
          if(observed)break;await delay(50);
        }}
        else observed=['navigate','history','reload','resize','window_resize','page_select'].includes(args.action.kind);
        record.state=observed?'observed':'unknown';record.result={sessionId:s.id,operationId:args.operationId,effectOutcome:observed?'observed':'unknown',delivery:'completed',verificationScope:args.expect?.text?'DECLARED_PAGE_TEXT_ONLY':observed?'BROWSER_STATE_READBACK':'INPUT_DELIVERY_ONLY',...(verificationReadRetries?{verificationReadRetries,lastVerificationReadError}:{}),artifacts:[...s.downloads.values()].filter(d=>d.operationId===args.operationId).map(d=>({artifactId:d.artifactId,state:d.state})),documentGeneration:s.documentGeneration,viewportGeneration:s.viewportGeneration};await this.save(s);return record.result;
      }catch(error){record.state=record.state==='not_started'?'not_started':'unknown';record.result={operationId:args.operationId,effectOutcome:record.state,error:{code:error.code??'BROWSER_ACTION_FAILED'}};await this.save(s).catch(()=>{});throw error;}
      finally{delete record.promise;s.currentOperationId=null;await this.releaseInputs(s);}
    });return record.promise;
  }
  async element(s,ref,observation){const backendNodeId=observation.refs.get(ref);if(!backendNodeId)throw browserError('BROWSER_ELEMENT_STALE');return {backendNodeId};}
  async dispatch(s,action,o,guard,c){
    if(!action||typeof action.kind!=='string')throw browserError('BROWSER_ACTION_INVALID');
    if(action.kind==='page_select'){
      const targets=await this.pageCatalog(s);if(!targets.pages.some(p=>p.pageId===action.pageId))throw browserError('BROWSER_PAGE_NOT_FOUND');
      await guard();await this.releaseInputs(s,{strict:true});await guard();
      try{await this.bind(s,c,{pageId:action.pageId,requireExisting:true});}
      catch(error){if(error.code!=='BROWSER_PAGE_NOT_FOUND'){s.state='recovery_required';s.epoch++;s.observations.clear();await this.save(s);}throw error;}
      s.documentGeneration++;s.viewportGeneration++;s.observations.clear();await guard();return;
    }
    if(action.kind==='navigate'){await this.navigate(s,action.url,{...c,assertActive:guard});return;}
    if(action.kind==='history'){await this.navigateHistory(s,action,guard);return;}
    if(action.kind==='reload'){await this.reload(s,guard);return;}
    if(action.kind==='resize'){if(!Number.isInteger(action.width)||action.width<320||action.width>3840||!Number.isInteger(action.height)||action.height<240||action.height>2160)throw browserError('BROWSER_VIEWPORT_INVALID');await guard();await s.send('Emulation.setDeviceMetricsOverride',{width:action.width,height:action.height,deviceScaleFactor:1,mobile:false});s.viewportGeneration++;s.observations.clear();return;}
    if(action.kind==='window_resize'){if(!Number.isInteger(action.width)||action.width<400||action.width>3840||!Number.isInteger(action.height)||action.height<300||action.height>2160)throw browserError('BROWSER_VIEWPORT_INVALID');await guard();const w=await this.window(s);await guard();await s.connection.send('Browser.setWindowBounds',{windowId:w.windowId,bounds:{windowState:'normal'}});await guard();await s.connection.send('Browser.setWindowBounds',{windowId:w.windowId,bounds:{width:action.width,height:action.height}});for(let i=0;i<40;i++){await guard();const actual=await this.window(s);if(actual.bounds.width===action.width&&actual.bounds.height===action.height){s.viewportGeneration++;s.observations.clear();return;}await delay(50);}throw browserError('BROWSER_WINDOW_RESIZE_UNVERIFIED');}
    if(action.kind==='key'){await this.key(s,action.key,guard);return;}
    if(action.kind==='scroll'){await guard();await s.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:100,y:100,deltaX:0,deltaY:bound(action.deltaY,-10000,10000,500)});return;}
    const element=await this.element(s,action.ref,o);await guard();await s.send('DOM.scrollIntoViewIfNeeded',element);await guard();
    if(action.kind==='upload'){const config=c.effectiveConfig??this.config.sourceConfig;if(!config)throw browserError('BROWSER_UPLOAD_SCOPE_REQUIRED');if(!Array.isArray(action.paths)||!action.paths.length||action.paths.length>4)throw browserError('BROWSER_UPLOAD_INVALID');const files=[];for(const file of action.paths){const resolved=await assertAllowedPath(file,config,{mustExist:true});if(!(await fs.stat(resolved)).isFile())throw browserError('BROWSER_UPLOAD_INVALID');files.push(resolved);}await guard();await s.send('DOM.setFileInputFiles',{...element,files});return;}
    if(action.kind==='type'){if(typeof action.text!=='string'||action.text.length>16000)throw browserError('BROWSER_TEXT_INVALID');await s.send('DOM.focus',element);await guard();await s.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:process.platform==='darwin'?4:2});await guard();await s.send('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:0});await guard();await s.send('Input.insertText',{text:action.text});return;}
    if(action.kind==='select'){if(typeof action.value!=='string')throw browserError('BROWSER_ACTION_INVALID');const {object}=await s.send('DOM.resolveNode',element);try{await guard();const result=await s.send('Runtime.callFunctionOn',{objectId:object.objectId,functionDeclaration:'function(value){if(this.tagName!=="SELECT"||!this.isConnected||![...this.options].some(o=>o.value===value))return false;this.value=value;this.dispatchEvent(new Event("input",{bubbles:true}));this.dispatchEvent(new Event("change",{bubbles:true}));return true;}',arguments:[{value:action.value}],returnByValue:true});if(!result.result?.value)throw browserError('BROWSER_ELEMENT_STALE');}finally{await s.send('Runtime.releaseObject',{objectId:object.objectId}).catch(()=>{});}return;}
    if(action.kind==='click'||action.kind==='download'){
      const clickGuard=async()=>{await guard();if(s.documentGeneration!==o.generation||s.viewportGeneration!==o.viewportGeneration)throw browserError('BROWSER_OBSERVATION_STALE');};
      await verifiedBrowserClick(s,element,clickGuard,()=>this.save(s));if(action.kind==='download')for(let i=0;i<80;i++){await guard();if([...s.downloads.values()].some(d=>d.operationId===s.currentOperationId))break;await delay(50);}return;
    }
    throw browserError('BROWSER_ACTION_UNSUPPORTED');
  }
  async key(s,name,guard){const key=keys[name];if(!key)throw browserError('BROWSER_KEY_UNSUPPORTED');await guard();s.held.add(name);await this.save(s);await guard();await s.send('Input.dispatchKeyEvent',{type:name==='Enter'?'keyDown':'rawKeyDown',...key,...(name==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await guard();await s.send('Input.dispatchKeyEvent',{type:'keyUp',...key});s.held.delete(name);}
  async releaseInputs(s,{strict=false}={}){
    if(!s.send)return;
    for(const key of s.held){
      if(key!=='left'&&!keys[key])throw browserError('BROWSER_JOURNAL_INVALID');
      try{await s.send(key==='left'?'Input.dispatchMouseEvent':'Input.dispatchKeyEvent',key==='left'?{type:'mouseReleased',x:0,y:0,button:'left',clickCount:0}:{type:'keyUp',...keys[key]});s.held.delete(key);}
      catch{if(strict)throw browserError('BROWSER_INPUT_RELEASE_UNCONFIRMED');}
    }
    await this.save(s);
  }
  async capture(args,c={}){
    await this.fence(c);const s=this.session(args,c);if(s.state!=='ready')throw browserError('BROWSER_SESSION_NOT_READY');const generation=s.documentGeneration,vg=s.viewportGeneration;
    if(c.actorKind!=='human'){
      const observation=await this.observe(args,c);
      // Value-free control metadata does not establish that the page pixels
      // exclude a revealed password. Keep that separate image boundary.
      if(observation.valuesOmitted)throw browserError('SENSITIVE_UI_BLOCKED');
    }
    const bounds=await this.evaluate(s,'({width:innerWidth,height:innerHeight})');const result=await s.send('Page.captureScreenshot',{format:'jpeg',quality:65,captureBeyondViewport:false});await this.fence(c);
    if(generation!==s.documentGeneration||vg!==s.viewportGeneration)throw browserError('BROWSER_INPUT_STALE');
    return {sessionId:s.id,pageId:s.pageId,documentGeneration:generation,viewportGeneration:vg,coordinateSpace:'page_viewport',mimeType:'image/jpeg',...bounds,bytes:Buffer.from(result.data,'base64')};
  }
  async artifactRead(args,c={}){await this.fence(c);const s=this.session(args,c),d=s.downloads.get(args.artifactId);if(!d||d.state!=='completed')throw browserError('BROWSER_ARTIFACT_NOT_READY');if(!/^[a-f0-9-]{36}$/i.test(d.guid))throw browserError('BROWSER_ARTIFACT_INVALID');const file=path.join(s.directory,'downloads',d.guid);d.digestCache??={};return {artifactId:d.artifactId,name:d.name,...await readBrowserArtifact({file,offset:args.offset,limit:args.limit,expectedSha256:args.expectedSha256,maxBytes:this.config.maxDownloadBytes??32*1024*1024,cache:d.digestCache,fence:()=>this.fence(c)})};}
  async control(args,c={}){
    await this.fence(c);if(c.actorKind!=='human')throw browserError('HUMAN_REQUIRED');const s=this.session(args,c);if(!['human','agent'].includes(args.controller))throw browserError('BROWSER_CONTROL_INVALID');if(s.state!=='ready')throw browserError('BROWSER_SESSION_NOT_READY');
    if(args.leaseEpoch!==undefined&&args.leaseEpoch!==s.epoch)throw browserError('BROWSER_CONTROL_STALE');
    s.controller='transitioning';s.transitionHumanOwner=owner(c);const epoch=++s.epoch;s.inputSequence=0;
    try{await this.save(s);await s.tail;await this.releaseInputs(s);await this.fence(c);if(s.epoch!==epoch)throw browserError('BROWSER_CONTROL_STALE');s.controller=args.controller;s.humanOwner=owner(c);delete s.transitionHumanOwner;await this.save(s);return this.summary(s);}
    catch(error){if(s.epoch===epoch){s.controller='human';s.humanOwner=owner(c);delete s.transitionHumanOwner;s.epoch++;s.observations.clear();await this.save(s);await this.releaseInputs(s);}throw error;}
  }
  async humanText(s,text,guard){
    let editable=await this.evaluate(s,'(()=>{let e=document.activeElement;while(e?.shadowRoot?.activeElement)e=e.shadowRoot.activeElement;return !!e&&!e.disabled&&!e.readOnly&&(e.isContentEditable||e.tagName==="TEXTAREA"||e.tagName==="INPUT"&&["text","email","password","search","url","tel","number"].includes(e.type));})()');
    // Closed shadow roots remain available through the native accessibility
    // tree. Inspect only focus/editability flags; never return field values.
    if(!editable){const tree=await s.send('Accessibility.getFullAXTree',{depth:12});editable=tree.nodes.some(n=>{const p=Object.fromEntries((n.properties??[]).map(p=>[p.name,p.value?.value]));return p.focused===true&&['plaintext','richtext'].includes(p.editable)&&p.readonly!==true&&p.disabled!==true;});}
    if(!editable)throw browserError('BROWSER_TEXT_TARGET_REQUIRED');await guard();await s.send('Input.insertText',{text});
  }
  async input(args,c={}){
    await this.fence(c);if(c.actorKind!=='human')throw browserError('HUMAN_REQUIRED');if(!parseInput.safeParse(args).success)throw browserError('BROWSER_INPUT_INVALID');const s=this.session(args,c),epoch=s.epoch;
    const guard=async()=>{await this.fence(c);if(s.state!=='ready')throw browserError('BROWSER_SESSION_NOT_READY');if(s.controller!=='human'||s.humanOwner!==owner(c)||args.leaseEpoch!==epoch||s.epoch!==epoch)throw browserError('BROWSER_CONTROL_DENIED');if(args.pageId!==s.pageId||args.documentGeneration!==s.documentGeneration||args.viewportGeneration!==s.viewportGeneration||!Number.isInteger(args.sequence)||args.sequence<=s.inputSequence||!Number.isSafeInteger(args.deadline)||args.deadline<Date.now()||args.deadline>Date.now()+5000)throw browserError('BROWSER_INPUT_STALE');};
    return this.enqueue(s,async()=>{await guard();const active=async()=>{await this.fence(c);if(s.state!=='ready'||s.epoch!==epoch||s.controller!=='human'||s.humanOwner!==owner(c))throw browserError('BROWSER_CONTROL_DENIED');};const event=args.event;if(event.kind==='history'){await this.navigateHistory(s,event,active);}else if(event.kind==='reload'){await this.reload(s,active);}else if(event.kind==='navigate'){await this.navigate(s,event.url,{...c,assertActive:async()=>{await this.fence(c);if(s.epoch!==epoch||s.controller!=='human')throw browserError('BROWSER_CONTROL_DENIED');}});}else if(event.kind==='key')await this.key(s,event.key,guard);else if(event.kind==='text'){if(typeof event.text!=='string'||event.text.length>16000)throw browserError('BROWSER_TEXT_INVALID');await this.humanText(s,event.text,guard);}else if(event.kind==='click'){const size=await this.evaluate(s,'({width:innerWidth,height:innerHeight})');if(!Number.isFinite(event.x)||!Number.isFinite(event.y)||event.x<0||event.y<0||event.x>=size.width||event.y>=size.height)throw browserError('BROWSER_INPUT_INVALID');await guard();s.held.add('left');await this.save(s);await guard();await s.send('Input.dispatchMouseEvent',{type:'mousePressed',x:event.x,y:event.y,button:'left',clickCount:1});await guard();await s.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:event.x,y:event.y,button:'left',clickCount:1});s.held.delete('left');}else if(event.kind==='scroll'){await s.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:100,y:100,deltaX:0,deltaY:bound(event.deltaY,-10000,10000,500)});}else throw browserError('BROWSER_INPUT_INVALID');s.inputSequence=args.sequence;return {delivered:true,sequence:args.sequence};}).finally(()=>this.releaseInputs(s));
  }
  async close(args,c={}){
    if(!c.cleanup)await this.fence(c);const s=this.session(args,c);
    if(s.state==='closed')return {...this.summary(s),...(s.retirement?{retirement:s.retirement}:{})};
    if(s.state==='recovery_required')return this.enqueue(s,async()=>{
      await this.fence(c);if(s.state==='closed')return this.summary(s);
      if(s.state!=='recovery_required'||this.profiles.has(s.profileKey))throw browserError('BROWSER_PROFILE_BUSY');
      this.profiles.set(s.profileKey,s);
      try{
        const epoch=s.epoch,controller=s.controller,humanOwner=s.humanOwner;
        const active=async()=>{await this.fence(c);await c.recheckAuthorization?.();if(s.state!=='recovery_required'||this.profiles.get(s.profileKey)!==s||s.epoch!==epoch||s.controller!==controller||s.humanOwner!==humanOwner)throw browserError('BROWSER_CONTROL_STALE');if([...s.downloads.values()].some(d=>!['completed','canceled','size_limit'].includes(d.state)))throw browserError('BROWSER_DOWNLOADS_UNCONFIRMED');};
        await active();
        const retirement=await retireInactiveChromium({directory:s.directory,expectedSession:{sessionId:s.id,owner:s.owner,profileId:s.profileId},assertActive:active});
        await active();
        s.state='closed';s.epoch++;s.observations.clear();s.held.clear();s.retirement=retirement;await this.save(s);
        return {...this.summary(s),retirement};
      }finally{if(this.profiles.get(s.profileKey)===s)this.profiles.delete(s.profileKey);}
    });
    // The registry permits no-input stale retirement through a verification
    // guard. Closing a connected browser retains the ordinary challenge gate.
    const file=this.config.sourceConfig?.humanVerificationGuardFile;
    if(!c.cleanup&&file&&await verificationGuard(this.config.sourceConfig))throw browserError('HUMAN_VERIFICATION_REQUIRES_HUMAN');
    await this.media?.disconnect(s.id);const previousController=s.controller;s.controller='transitioning';s.epoch++;await s.tail;await this.releaseInputs(s);
    try{await s.browser?.close();}
    catch(error){
      // An exited launcher can leave a live exact-profile browser behind.
      // Preserve the process record and unknown operations, and make this
      // session explicitly recoverable instead of publishing a false close.
      s.state='recovery_required';s.controller=previousController;s.epoch++;s.documentGeneration++;s.viewportGeneration++;s.observations.clear();
      for(const operation of s.operations.values())if(operation.state==='dispatched')operation.state='unknown';
      for(const download of s.downloads.values())if(download.state==='inProgress')download.state='unknown';
      await s.browser?.detach();this.profiles.delete(s.profileKey);await this.save(s);throw error;
    }
    s.state='closed';this.profiles.delete(s.profileKey);await this.save(s);return this.summary(s);
  }
  async viewerDisconnected(sessionId){const s=this.sessions.get(sessionId);if(!s||s.state!=='ready'||s.controller!=='human'&&!(s.controller==='transitioning'&&s.transitionHumanOwner))return;s.controller='human';s.humanOwner=s.transitionHumanOwner??s.humanOwner;delete s.transitionHumanOwner;s.epoch++;s.inputSequence=0;s.observations.clear();await this.save(s);await s.tail;await this.releaseInputs(s);}
  suspend({includeHuman=false}={}){for(const s of this.sessions.values()){if(s.state!=='ready'||s.controller==='paused'||s.controller==='human'&&!includeHuman)continue;s.barrierController=s.controller;s.controller='paused';s.epoch++;s.observations.clear();this.save(s).catch(()=>{});this.releaseInputs(s).catch(()=>{});}}
  resumeAfterBarrier(){for(const s of this.sessions.values())if(s.state==='ready'&&s.controller==='paused'&&s.barrierController){s.controller=s.barrierController;s.barrierController=null;s.epoch++;s.observations.clear();this.save(s).catch(()=>{});}}
  shutdown({preserveBrowsers=false}={}){return this.shutdownPromise??=(async()=>{
    this.closing=true;this.preserveBrowsersOnShutdown=preserveBrowsers;
    await this.initPromise?.catch(()=>{});
    await Promise.allSettled([...this.opens.values()].map(x=>x.promise));
    await Promise.allSettled([...this.sessions.values()].map(s=>s.tail));
    if(!preserveBrowsers){
      const results=await Promise.allSettled([...this.sessions.values()].filter(s=>!['closed','recovery_required'].includes(s.state)).map(s=>this.close({sessionId:s.id},{ownerClientId:s.owner,actorKind:'human',cleanup:true})));
      this.closed=true;const failures=results.filter(x=>x.status==='rejected');if(failures.length)throw new AggregateError(failures.map(x=>x.reason),'Browser cleanup incomplete');await this.authority?.release();return;
    }
    const failures=[],attempt=async fn=>{try{await fn();}catch(error){failures.push(error);}};
    try{
      const sessions=[...this.sessions.values()].filter(s=>s.state!=='closed');
      // Invalidate all leases before closing media: viewer-disconnect callbacks
      // must not transfer ownership or revive a session during agent teardown.
      for(const s of sessions){
        s.state='recovery_required';s.epoch++;s.inputSequence=0;s.documentGeneration++;s.viewportGeneration++;s.observations.clear();s.connection=undefined;
        for(const operation of s.operations.values())if(operation.state==='dispatched')operation.state='unknown';
        for(const download of s.downloads?.values()??[])if(download.state==='inProgress')download.state='unknown';
      }
      for(const s of sessions){for(const remove of s.bindingListeners??[])await attempt(remove);s.bindingListeners=[];}
      await attempt(()=>this.media?.close());
      await Promise.all(sessions.map(async s=>{
        await attempt(()=>this.releaseInputs(s,{strict:true}));
        // Persist even if a key release failed, retaining its uncertain held
        // state. Neither persistence nor transport failure authorizes close.
        await attempt(()=>this.save(s));
        s.send=undefined;
        await attempt(()=>s.browser?.detach());this.profiles.delete(s.profileKey);
      }));
    }finally{this.closed=true;await attempt(()=>this.authority?.release());}
    if(failures.length)throw new AggregateError(failures,'Browser preservation incomplete');
  })();}
}
