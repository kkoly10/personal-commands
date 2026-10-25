import {App} from '@modelcontextprotocol/ext-apps';
import {acceptBrowserStatus,liveBrowserView,browserReplyMatches,browserKeyInput,browserAddress,browserViewerEnvelope,mergeBrowserHostContext,browserPanelGeometry} from './state.mjs';
const $=id=>document.getElementById(id),canvas=$('screen'),ctx=canvas.getContext('2d'),embedded=window.parent!==window;
let bridge,ws,binding,session,frame,lastFrameAt=0,requestId=0,sequence=0,composing=false,inputTail=Promise.resolve(),frameGeneration=0,rendering=0,paintId=0,latestFrame,connectionGeneration=0,stopped=false,renewing=false,connectionTimer,connectionError,connectedHint,useImageDecoder=false,sending=false,handingBack=false,expanded=false,zoom=1,selectedExecutor='',interacted=false,hostRestored=false;
let webAccountScope=null,webAccountInvalidated=false;
let pendingInputCount=0,typingOpen=false,presentationContext={},messageTimer,reconnectTimer,refreshTimer,automaticViewer=false,autoReconnectPaused=false;
let navigating=false,addressDirty=false,addressPointer,addressSelectionTimer,viewReadNotice;
const viewRetryBudgets=new Map();
const requests=new Map(),sessions=new Map(),pendingOpens=new Map(),pendingRecoveries=new Map(),openingExecutors=new Set(),recoveringExecutors=new Set(),profileDrafts=new Map(),addressDrafts=new Map();
const profileLoads=new Map(),availableProfiles=new Map(),profileChoices=new Map();
const recoveryRequired=new Set();
const writeText=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value;};
function message(value,{transient=false}={}){clearTimeout(messageTimer);writeText('message',value);$('message').hidden=!value;if(transient)messageTimer=setTimeout(()=>{$('message').hidden=true;},5000);}
const target=b=>({execution:b.execution,deviceId:b.deviceId,sessionId:b.sessionId});
const executorKey=b=>b.execution+':'+b.deviceId,opening=()=>openingExecutors.has($('executor').value),recovering=()=>recoveringExecutors.has($('executor').value);
function remember(result){const meta=browserViewerEnvelope(result)?._meta?.['pc/browser'];if(meta)sessions.set(meta.execution+':'+meta.deviceId,meta);return meta;}
async function acceptReply(result,generation,expected,{automatic=false}={}){if(webAccountInvalidated||generation!==connectionGeneration)return false;result=browserViewerEnvelope(result);const metadata=result?._meta?.['pc/browser'];if(!metadata)throw Error('This ChatGPT host reply did not include the browser connection details. Open a fresh browser panel.');if(expected&&['execution','deviceId','sessionId'].some(key=>metadata[key]!==expected[key]))throw Error('The host returned connection details for a different browser. Reconnect this panel.');if(!browserReplyMatches({requestGeneration:generation,currentGeneration:connectionGeneration,selectedExecutor:$('executor').value,metadata}))throw Error('The host returned connection details for a different computer.');remember(result);await connect(result,{automatic});return true;}
function browserFailure(value){
 let error=value?.error;for(const block of value?.content??[])if(!error&&block.type==='text')try{error=JSON.parse(block.text)?.error;}catch{}
 const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(error.code)?error.code:'BROWSER_REQUEST_FAILED';
 const descriptions={BROWSER_SESSION_CLOSED:'This browser was closed. Tap Connect to start it again on this computer.',BROWSER_SESSION_NOT_FOUND:'This browser is no longer available. Tap Connect to start one on this computer.',BROWSER_SESSION_NOT_READY:'This browser needs to be restored. Tap Restore browser; previous actions will not be repeated.',DEVICE_OFFLINE:'This computer is offline. Choose another online computer or reconnect it.',BROWSER_SESSION_CAPACITY:'A browser is already open on this computer. Choose its saved browser to reconnect. No new browser was opened.'};
 return Object.assign(Error(descriptions[code]??code),{code});
}
function forgetClosed(error,exact){if(!['BROWSER_SESSION_CLOSED','BROWSER_SESSION_NOT_FOUND'].includes(error.code))return false;const key=executorKey(exact);if(sessions.get(key)?.sessionId===exact.sessionId)sessions.delete(key);if(pendingRecoveries.get(key)?.sessionId===exact.sessionId)pendingRecoveries.delete(key);if(binding?.sessionId===exact.sessionId&&executorKey(binding)===key)binding=null;availableProfiles.set(key,(availableProfiles.get(key)??[]).filter(p=>p.sessionId!==exact.sessionId));if($('executor').value===key){profileChoices.set(key,'');renderProfiles();}message(error.message);controls();return true;}
async function server(name,args={}){
 if(!bridge&&(webAccountInvalidated||!webAccountScope))throw Error(webAccountInvalidated?'WEB_ACCOUNT_CHANGED':'WEB_SESSION_REQUIRED');
 const accountScope=webAccountScope;
 const path={'browser.workspace.executors':'executors','browser.workspace.profiles':'profiles','browser.workspace':'workspace','browser.viewer.renew':'renew','browser.workspace.recover':'recover'}[name];
 const value=bridge?await bridge.callServerTool({name,arguments:args},{timeout:20000}):await fetchServer(path,args);
 if(!bridge&&(webAccountInvalidated||webAccountScope!==accountScope))throw Error('WEB_ACCOUNT_CHANGED');
 if(value.isError||value.structuredContent?.error)throw browserFailure(value.structuredContent?.error?value.structuredContent:value);return value;
}
async function fetchServer(path,args){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);try{const r=await fetch('/app/api/browser/'+path,{method:path==='executors'?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:{'x-pc-account':webAccountScope,...(path==='executors'?{}:{'content-type':'application/json'})},signal:controller.signal,...(path==='executors'?{}:{body:JSON.stringify(args)})}),value=await r.json();if(!r.ok){if(['WEB_ACCOUNT_CHANGED','WEB_SESSION_REQUIRED','WEB_WORKSPACE_REQUIRED'].includes(value.error?.code))invalidateWebAccount();throw browserFailure(value);}return value;}finally{clearTimeout(timer);}}
function controls(){
 const live=liveBrowserView({socketOpen:ws?.readyState===WebSocket.OPEN,session,frame,lastFrameAt}),human=live&&session.controller==='human',selected=!!$('executor').value,authBlocked=!embedded&&(!webAccountScope||webAccountInvalidated),busy=opening()||renewing||recovering()||profileLoads.has($('executor').value)||authBlocked,restore=!!binding&&recoveryRequired.has(executorKey(binding));
 const empty=!binding?(selected?'No browser open on this computer':'Choose a computer'):'View disconnected';
 $('open').disabled=busy||!selected;$('open').hidden=!!binding||live;
 $('reconnect').disabled=!binding||busy;$('reconnect').hidden=!binding||live||restore;
 $('recover').disabled=!binding||live||busy;$('recover').hidden=!binding||live||!restore;
 $('executor').disabled=authBlocked;
 $('take').disabled=!live||human||handingBack||navigating;$('take').hidden=!live||human;
 $('return').disabled=!human||sending||pendingInputCount>0||handingBack||navigating;$('return').hidden=!human;writeText('return',handingBack?'Returning…':'Done — continue task');
 $('type').disabled=!human||handingBack;$('type').hidden=!human||typingOpen;$('type').setAttribute('aria-expanded',String(typingOpen&&human));$('typing-close').hidden=!human||!typingOpen;$('typing-close').disabled=handingBack;
 $('typing').hidden=!human||!typingOpen;$('controls').hidden=!live;
 document.body.classList.toggle('typing-open',!!human&&typingOpen);
 document.body.classList.toggle('live-view',!!live);
 $('text').disabled=!human||handingBack;$('send').disabled=!human||sending||composing||!$('text').value;$('enter').disabled=!human||sending||composing;$('next').disabled=!human||sending||composing;$('show').disabled=!human;$('clear').disabled=!$('text').value||sending;
 const navigationBusy=navigating||handingBack||sending||pendingInputCount>0||busy,navigationReady=live&&session.capabilities?.navigation===true&&frame.pageId===session.pageId&&frame.documentGeneration===session.documentGeneration&&frame.viewportGeneration===session.viewportGeneration;
 $('back').disabled=!navigationReady||navigationBusy||!session.navigation?.canGoBack;$('forward').disabled=!navigationReady||navigationBusy||!session.navigation?.canGoForward;$('reload').disabled=!navigationReady||navigationBusy;
 $('expand').disabled=!binding;$('zoom').disabled=!live;$('go').disabled=navigationBusy||(!live&&(!!binding||!selected));
 $('connection-settings').hidden=authBlocked||live&&$('existing-label').hidden;
 $('owner').hidden=!!human;writeText('owner',live?(human?'You have control':'Agent has control'):empty);writeText('state',authBlocked?'Sign in required':live?(human?'You have control':'Connected'):busy?'Connecting…':reconnectTimer?'Reconnecting…':ws?.readyState===WebSocket.OPEN?'Waiting for live view':!binding&&selected?'Ready to connect':empty);
 document.body.classList.toggle('auth-required',authBlocked);canvas.classList.toggle('human-control',!!human);canvas.style.opacity=live?'1':'.4';
}
function clearDraft({closeTyping=true}={}){if(closeTyping)typingOpen=false;$('text').value='';$('text').type='password';writeText('show','Show text');$('show').setAttribute('aria-pressed','false');}
function syncAddress(){if(!addressDirty&&document.activeElement!==$('url')&&/^https?:/.test(session?.url??''))$('url').value=session.url;}
function state(v){if(binding&&v.sessionId!==binding.sessionId)return;const prior=session;session=acceptBrowserStatus(session,v);if(prior&&(prior.leaseEpoch!==session.leaseEpoch||prior.pageId&&session.pageId&&prior.pageId!==session.pageId||prior.documentGeneration!==undefined&&session.documentGeneration!==undefined&&prior.documentGeneration!==session.documentGeneration))clearDraft();syncAddress();controls();}
function closeView(){viewReadNotice=undefined;navigating=false;pendingInputCount=0;clearTimeout(reconnectTimer);clearTimeout(refreshTimer);reconnectTimer=refreshTimer=undefined;connectionGeneration++;frameGeneration++;rendering=0;clearTimeout(connectionTimer);latestFrame=null;ws?.close();ws=null;frame=null;session=null;lastFrameAt=0;renewing=false;sending=false;handingBack=false;composing=false;clearDraft();for(const {reject,timer}of requests.values()){clearTimeout(timer);reject(Error('View disconnected'));}requests.clear();controls();}
function invalidateWebAccount(){
 if(embedded||webAccountInvalidated)return;
 webAccountInvalidated=true;addressDirty=false;stopped=true;closeView();binding=null;sessions.clear();pendingOpens.clear();pendingRecoveries.clear();openingExecutors.clear();recoveringExecutors.clear();profileDrafts.clear();addressDrafts.clear();profileLoads.clear();availableProfiles.clear();profileChoices.clear();selectedExecutor='';
 recoveryRequired.clear();$('options').hidden=true;document.body.classList.toggle('options-open',false);$('more').setAttribute('aria-expanded','false');$('advanced').open=false;$('keys').open=false;
 ctx.clearRect(0,0,canvas.width,canvas.height);canvas.hidden=true;$('empty').hidden=false;
 $('empty').textContent='Sign in to your workspace, then reload this browser.';
 $('executor').replaceChildren(new Option('Sign in to your workspace…',''));$('url').value='';$('profile').value='workspace';$('text').value='';
 $('existing').replaceChildren(new Option('Sign in to your workspace…',''));$('existing-label').hidden=true;
 $('signin').hidden=false;controls();message('Your workspace account changed. This view was cleared; no browser action was repeated.');
}
window.addEventListener('storage',event=>{if(!embedded&&webAccountScope&&event.key==='pc.account-scope'&&event.newValue!==webAccountScope)invalidateWebAccount();});
function request(action,args={}){return new Promise((resolve,reject)=>{if(ws?.readyState!==WebSocket.OPEN)return reject(Error('View disconnected'));const id=++requestId,timer=setTimeout(()=>{requests.delete(id);reject(Error('Input outcome unconfirmed; inspect the page before retrying.'));},12000);requests.set(id,{resolve,reject,timer});ws.send(JSON.stringify({type:'request',id,action,args}));});}
async function decodeFrame(jpeg){
 if(!useImageDecoder&&typeof createImageBitmap==='function')try{return await new Promise((resolve,reject)=>{let active=true;const timer=setTimeout(()=>{active=false;reject(Error('Bitmap decoding timed out'));},2500);Promise.resolve().then(()=>createImageBitmap(new Blob([Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0))],{type:'image/jpeg'}))).then(bitmap=>{if(!active){bitmap.close?.();return;}clearTimeout(timer);resolve(bitmap);},error=>{clearTimeout(timer);reject(error);});});}catch{useImageDecoder=true;}
 // HTMLImageElement is available on older WKWebView versions too. Only the
 // authenticated relay's bounded JPEG is decoded; no remote image URL is used.
 return new Promise((resolve,reject)=>{const img=new Image(),timer=setTimeout(()=>{img.onload=img.onerror=null;reject(Error('Frame decoding timed out'));},4000);img.onload=()=>{clearTimeout(timer);resolve(img);};img.onerror=()=>{clearTimeout(timer);reject(Error('Frame decoding failed'));};img.src='data:image/jpeg;base64,'+jpeg;});
}
async function paint(){if(rendering||!latestFrame||stopped)return;const job=++paintId;rendering=job;const m=latestFrame;latestFrame=null;const generation=frameGeneration;try{const bitmap=await decodeFrame(m.jpeg);if(generation===frameGeneration){if(viewReadNotice){if($('message').textContent===viewReadNotice)message('');viewReadNotice=undefined;}const first=!frame;canvas.width=m.frame.width;canvas.height=m.frame.height;ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);frame=m.frame;lastFrameAt=Date.now();canvas.hidden=false;$('empty').hidden=true;clearTimeout(connectionTimer);if(first){scheduleTicketRenewal();message(automaticViewer?connectedHint:session?.controller==='human'?'You have control. Tap a webpage field, then Type.':connectedHint,{transient:true});}controls();}bitmap.close?.();}catch{if(generation===frameGeneration){connectionError='The live picture could not be decoded on this device.';message(connectionError);}}finally{if(rendering===job)rendering=0;if(latestFrame)void paint();}}
function selectBinding(){const value=executorKey(binding);if(!Array.from($('executor').options).some(o=>o.value===value))$('executor').add(new Option('Selected computer',value));$('executor').value=value;selectedExecutor=value;}
async function connect(result,{automatic=false}={}){
 result=browserViewerEnvelope(result);const metadata=result._meta?.['pc/browser'],recovery=result.structuredContent?.recovery??{needsNavigation:result.structuredContent?.url==='about:blank'};if(!metadata)throw Error('The host reply is missing browser connection details.');
 if(binding?.sessionId!==metadata.sessionId||executorKey(binding)!==executorKey(metadata))addressDirty=false;closeView();binding=metadata;recoveryRequired.delete(executorKey(binding));sessions.set(executorKey(binding),binding);selectBinding();if(result.structuredContent?.profileId)$('profile').value=result.structuredContent.profileId;profileDrafts.set(selectedExecutor,$('profile').value);
 const generation=connectionGeneration;automaticViewer=automatic;autoReconnectPaused=false;connectionError=null;connectedHint=automatic?'View reconnected. Unsent text was cleared; select a webpage field before typing.':recovery?.needsNavigation?'Browser recovered to a blank page. Press Go to navigate; previous actions were not replayed.':result.structuredContent?.reattachedExisting?'Reconnected to the browser already open for this profile. Press Go to navigate.':'Connected. Tap Take control to interact.';
 message('Opening the live connection…');ws=new WebSocket(binding.url);const socket=ws;
 connectionTimer=setTimeout(()=>{if(generation!==connectionGeneration||frame)return;connectionError??='No live picture arrived. The connection could not finish on this device.';socket.close();message(connectionError+' Tap Reconnect.');controls();queueViewReconnect();},15000);
 socket.onopen=()=>{if(generation!==connectionGeneration)return;message('Authenticating the live view…');socket.send(JSON.stringify({type:'authenticate',ticket:binding.viewerToken}));};
 socket.onmessage=event=>{
  if(generation!==connectionGeneration||event.data.length>1500000)return;let m;try{m=JSON.parse(event.data);}catch{return;}
  if(m.type==='welcome'){message('Relay authenticated. Waiting for the live picture…');void request('status').then(state).catch(e=>{if(generation===connectionGeneration)message(e.message);});}
  else if(m.type==='status')state(m.value);
  else if(m.type==='frame'){latestFrame=m;void paint();}
  else if(m.type==='response'){const pending=requests.get(m.id);if(pending){clearTimeout(pending.timer);requests.delete(m.id);m.error?pending.reject(Error(m.error.code)):pending.resolve(m.value);}}
  else if(m.type==='error'){
   const code=m.error?.code;
   if(['BROWSER_PROTOCOL_FAILED','BROWSER_OBSERVATION_FAILED','BROWSER_INPUT_STALE'].includes(code)){viewReadNotice='The page is updating…';message(viewReadNotice);}
   else{connectionError=code==='BROWSER_SESSION_NOT_READY'?'This browser needs to be restored.':code==='BROWSER_SESSION_CLOSED'?'This browser was closed.':'The live view is temporarily unavailable.';message(connectionError);}
  }
 };
 socket.onclose=event=>{if(generation!==connectionGeneration)return;clearTimeout(connectionTimer);clearTimeout(refreshTimer);autoReconnectPaused=event.code===1012;const reason=event.code===1012?'This browser’s live connection changed or its computer disconnected.':connectionError??(event.code===1008?'The live-view connection expired or was rejected.':event.code===1006?'The connection to the live view was interrupted.':event.code===1012?'The computer disconnected from the live view.':'The live connection closed.');connectionError=reason;message(reason+' Tap Reconnect.'+(session?.controller==='human'?' Your browser stays under your control until you return it.':''));session=null;frame=null;lastFrameAt=0;controls();if([1006,1008].includes(event.code))queueViewReconnect();};
 socket.onerror=()=>{if(generation===connectionGeneration){connectionError='This device could not reach the live relay. Check the connection and tap Reconnect view.';message(connectionError);}};
 controls();
}
async function renewView({automatic=false}={}){if(webAccountInvalidated||!binding||renewing||stopped||automatic&&autoReconnectPaused)return;const exact=target(binding);if(!automatic){autoReconnectPaused=false;viewRetryBudgets.delete(executorKey(binding)+':'+binding.sessionId);}closeView();const generation=connectionGeneration;renewing=true;controls();message('Connecting to this browser…');try{const accepted=await acceptReply(await server('browser.viewer.renew',exact),generation,exact,{automatic});if(accepted)recoveryRequired.delete(executorKey(exact));return accepted?'connected':'stale';}catch(e){if(generation!==connectionGeneration)return 'stale';if(forgetClosed(e,exact))return 'closed';if(e.code==='BROWSER_SESSION_NOT_READY')recoveryRequired.add(executorKey(exact));message('Could not reconnect this browser. '+e.message);return 'failed';}finally{if(generation===connectionGeneration)renewing=false;controls();}}
// View recovery renews only this exact session. It never opens a replacement,
// changes controller, sends a continuation or retries a website action.
const viewVisible=()=>!document.hidden&&(typeof navigator==='undefined'||navigator.onLine!==false);
function queueViewReconnect({delay}={}){
 if(stopped||webAccountInvalidated||autoReconnectPaused||!binding||renewing||reconnectTimer||handingBack||!viewVisible())return false;
 const generation=connectionGeneration,exact=target(binding),key=executorKey(binding)+':'+binding.sessionId;
 let budget=viewRetryBudgets.get(key);if(!budget||Date.now()-budget.started>=60000){budget={started:Date.now(),attempts:0};viewRetryBudgets.set(key,budget);}
 if(budget.attempts>=3){message((connectionError??'The live view is unavailable.')+' Automatic reconnection paused. Tap Reconnect to try again.');return false;}
 const attempt=async()=>{
  reconnectTimer=undefined;if(generation!==connectionGeneration||stopped||webAccountInvalidated||!binding||executorKey(binding)!==exact.execution+':'+exact.deviceId||binding.sessionId!==exact.sessionId||!viewVisible()||handingBack)return;
  if(liveBrowserView({socketOpen:ws?.readyState===WebSocket.OPEN,session,frame,lastFrameAt})&&(sending||composing||pendingInputCount>0)){queueViewReconnect({delay:1000});return;}
  budget.attempts++;const outcome=await renewView({automatic:true});
  if(outcome==='failed'&&binding&&executorKey(binding)===exact.execution+':'+exact.deviceId&&binding.sessionId===exact.sessionId)queueViewReconnect();
 };
 if(delay===0)void attempt();else reconnectTimer=setTimeout(attempt,delay??1000*2**budget.attempts);
 return true;
}
function scheduleTicketRenewal(){
 clearTimeout(refreshTimer);if(!Number.isFinite(binding?.expiresAt))return;const generation=connectionGeneration;
 refreshTimer=setTimeout(()=>{refreshTimer=undefined;if(generation===connectionGeneration)queueViewReconnect({delay:0});},Math.max(0,binding.expiresAt-Date.now()-60000));
}
function resumeView({immediate=false}={}){
 if(webAccountInvalidated||autoReconnectPaused||!binding||!viewVisible())return;
 const wasStopped=stopped;stopped=false;
 if(!liveBrowserView({socketOpen:ws?.readyState===WebSocket.OPEN,session,frame,lastFrameAt})||binding.expiresAt<=Date.now()+60000)queueViewReconnect({delay:wasStopped||immediate?0:undefined});
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(reconnectTimer);reconnectTimer=undefined;}else resumeView();});
window.addEventListener('online',resumeView);
// Tool results are restored when a chat is reopened on another device. The
// embedded ticket is single-use; renew only the exact identity it describes.
async function restoreResult(result){if(interacted||hostRestored||!browserViewerEnvelope(result)?._meta?.['pc/browser'])return;hostRestored=true;const metadata=remember(result);closeView();binding=metadata;selectBinding();if(result.structuredContent?.profileId)$('profile').value=result.structuredContent.profileId;profileDrafts.set(selectedExecutor,$('profile').value);await renewView();}
async function loadExecutors(){const result=await server('browser.workspace.executors'),values=result.structuredContent??result,selected=$('executor').value||selectedExecutor;$('executor').replaceChildren(new Option('Choose a computer…',''));for(const item of values.executors??[]){const option=new Option(item.label+(item.status==='online'?'':' · offline'),item.execution+':'+item.deviceId);option.disabled=item.status!=='online'||!item.mediaAvailable;$('executor').add(option);}if(binding)$('executor').value=executorKey(binding);else if(Array.from($('executor').options).some(o=>o.value===selected))$('executor').value=selected;selectedExecutor=$('executor').value;controls();}
function renderProfiles(){const key=$('executor').value,rows=availableProfiles.get(key)??[],available=rows.filter(p=>!['opening','recovering'].includes(p.state));$('existing').replaceChildren(new Option('New browser',''));for(const row of rows){const option=new Option(row.profileId+(row.state==='ready'?' · open':' · needs recovery'),row.sessionId);option.disabled=['opening','recovering'].includes(row.state);$('existing').add(option);}$('existing-label').hidden=rows.length<=1;const desired=binding?.sessionId??(profileChoices.has(key)?profileChoices.get(key):available.length===1?available[0].sessionId:'');const row=rows.find(p=>p.sessionId===desired);$('existing').value=row?.sessionId??'';if(row){$('profile').value=row.profileId;profileDrafts.set(key,row.profileId);}}
async function loadProfiles(){const key=$('executor').value;if(!key)return;const generation=connectionGeneration,token={};profileLoads.set(key,token);controls();try{const [execution,deviceId]=key.split(':'),r=await server('browser.workspace.profiles',{execution,deviceId});if(generation!==connectionGeneration||$('executor').value!==key)return;const value=r.structuredContent??r;availableProfiles.set(key,Array.isArray(value.profiles)?value.profiles:[]);renderProfiles();if(!binding&&$('existing').value)message('Your saved browser is already open. Tap Connect to connect to it; its address and sign-in stay in place.');}catch(e){if(generation===connectionGeneration&&$('executor').value===key)message('Could not list open browsers. '+e.message);}finally{if(profileLoads.get(key)===token)profileLoads.delete(key);controls();}}
$('executor').onchange=async()=>{if(webAccountInvalidated)return;interacted=true;const selected=$('executor').value;if(selectedExecutor){profileDrafts.set(selectedExecutor,$('profile').value);addressDrafts.set(selectedExecutor,$('url').value);}selectedExecutor=selected;closeView();addressDirty=false;binding=sessions.get(selected);$('profile').value=profileDrafts.get(selected)??'workspace';$('url').value=addressDrafts.get(selected)??'https://example.com/';$('empty').hidden=false;canvas.hidden=true;renderProfiles();controls();if(binding)await renewView();else message('Tap Connect to connect on this computer, or enter an address and tap Go.');if($('executor').value===selected)await loadProfiles();};
$('existing').onchange=()=>{interacted=true;const key=$('executor').value,row=(availableProfiles.get(key)??[]).find(p=>p.sessionId===$('existing').value);closeView();sessions.delete(key);profileChoices.set(key,row?.sessionId??'');const [execution,deviceId]=key.split(':');binding=row?{execution,deviceId,sessionId:row.sessionId}:null;$('profile').value=row?.profileId??'workspace';profileDrafts.set(key,$('profile').value);controls();message(row?'Tap Connect to connect to this saved browser.':'Enter a profile name and tap Connect for a new browser.');};
$('profile').oninput=()=>{interacted=true;const key=$('executor').value;profileChoices.set(key,'');$('existing').value='';if(binding){closeView();binding=null;sessions.delete(key);}profileDrafts.set(key,$('profile').value);controls();};
$('open').onclick=async()=>{if(webAccountInvalidated)return;
 interacted=true;stopped=false;
 if(binding&&!opening()&&!renewing&&!recovering()){const generation=connectionGeneration,key=executorKey(binding);await enlargeView();if(generation!==connectionGeneration)return;if(liveBrowserView({socketOpen:ws?.readyState===WebSocket.OPEN,session,frame,lastFrameAt}))return;if(await renewView()!=='closed'||$('executor').value!==key||stopped)return;}
 let generation=connectionGeneration;const key=$('executor').value;
 if(opening()||renewing||recovering()||profileLoads.has(key))return;
 if($('existing').value){const [execution,deviceId]=key.split(':');binding={execution,deviceId,sessionId:$('existing').value};if(await renewView()!=='closed'||$('executor').value!==key||stopped)return;generation=connectionGeneration;}
 try{const [execution,deviceId]=key.split(':');if(!deviceId)throw Error('Choose an online computer.');const profileId=$('profile').value,url=browserAddress($('url').value);$('url').value=url;if(!/^[a-zA-Z0-9][\w-]{0,79}$/.test(profileId))throw Error('Use a profile name with letters, numbers, underscores or dashes.');const fingerprint=JSON.stringify({execution,deviceId,profileId,url});let pending=pendingOpens.get(key);if(pending&&pending.fingerprint!==fingerprint)throw Error('The previous opening on this computer is unconfirmed. Retry its original address and profile to reconcile it before opening another browser here.');if(!pending){pending={fingerprint,args:{execution,deviceId,profileId,url,operationId:'open-'+crypto.randomUUID()}};pendingOpens.set(key,pending);}openingExecutors.add(key);controls();message('Opening the selected browser…');const result=await server('browser.workspace',pending.args);if(await acceptReply(result,generation))pendingOpens.delete(key);}catch(e){if(['BROWSER_SESSION_CAPACITY','BROWSER_PROFILE_BUSY','BROWSER_VIEWER_NOT_READY','DEVICE_OFFLINE','BROWSER_EXECUTOR_UNAVAILABLE','BROWSER_EXECUTOR_REQUIRED','BROWSER_EXECUTOR_MISMATCH'].includes(e.code))pendingOpens.delete(key);if(generation===connectionGeneration)message(e.message);}finally{openingExecutors.delete(key);controls();}
};
$('reconnect').onclick=()=>{if(webAccountInvalidated)return;interacted=true;stopped=false;return renewView();};
$('recover').onclick=async()=>{interacted=true;stopped=false;if(!binding||opening()||renewing||recovering())return;const generation=connectionGeneration,exact=target(binding),key=executorKey(binding);try{let pending=pendingRecoveries.get(key);if(!pending){pending={...exact,operationId:'recover-'+crypto.randomUUID()};pendingRecoveries.set(key,pending);}if(pending.sessionId!==binding.sessionId)throw Error('Reconcile the previous recovery on this computer before changing sessions.');recoveringExecutors.add(key);controls();message('Recovering this same browser without replaying actions…');const result=await server('browser.workspace.recover',pending);if(await acceptReply(result,generation,exact))pendingRecoveries.delete(key);}catch(e){if(generation===connectionGeneration&&!forgetClosed(e,exact))message(e.message);}finally{recoveringExecutors.delete(key);controls();}};
function input(event){const generation=connectionGeneration;pendingInputCount++;controls();return queueInput(event).finally(()=>{if(generation===connectionGeneration){pendingInputCount=Math.max(0,pendingInputCount-1);controls();}});}
function queueInput(event){if(navigating&&!['navigate','history','reload'].includes(event.kind)){message('Wait for the page to finish changing before interacting.');return Promise.resolve(false);}if(handingBack||session?.controller!=='human'||!liveBrowserView({socketOpen:ws?.readyState===WebSocket.OPEN,session,frame,lastFrameAt})){message('Text was not sent. '+(connectionError?connectionError+' ':'')+'Reconnect, take control and select a field in the browser first.');return Promise.resolve(false);}const semantic=['navigate','history','reload'].includes(event.kind),f={...(semantic&&Number.isInteger(session.documentGeneration)?session:frame)},epoch=session.leaseEpoch,generation=connectionGeneration,deadline=Date.now()+4000;inputTail=inputTail.catch(()=>{}).then(async()=>{if(Date.now()>deadline||epoch!==session?.leaseEpoch||generation!==connectionGeneration||!liveBrowserView({socketOpen:ws?.readyState===WebSocket.OPEN,session,frame,lastFrameAt})){if(generation===connectionGeneration)message('The browser changed before input was sent. Select the field again.');return false;}const {pageId,documentGeneration,viewportGeneration}=f;const result=await request('input',{protocolVersion:2,pageId,documentGeneration,viewportGeneration,leaseEpoch:epoch,sequence:++sequence,deadline,event});return result?.delivered===true;}).catch(e=>{if(generation===connectionGeneration){if(/unconfirmed|disconnected|connection|timeout|BROWSER_PROTOCOL_FAILED/i.test(e.message)){clearDraft({closeTyping:false});message('Input outcome unconfirmed. Inspect the webpage before trying again. The local draft was cleared; nothing was repeated.');}else message(e.message==='BROWSER_TEXT_TARGET_REQUIRED'?'Select a text field in the webpage, then tap Send text. Your unsent draft is still here.':e.message==='BROWSER_HISTORY_STALE'?'The page history changed. Check the current page before trying again.':e.message==='BROWSER_NAVIGATION_OUTCOME_UNCERTAIN'?'The page change is unconfirmed. Inspect the current page before trying again. Nothing was repeated.':e.message);}return false;});return inputTail;}
async function control(controller){const generation=connectionGeneration;try{const value=await request('control',{controller,leaseEpoch:session.leaseEpoch});if(generation!==connectionGeneration)return false;state(value);sequence=0;if(controller==='human')canvas.focus();message(controller==='human'?'You have control. Tap a webpage field, then Type.':'Control returned to the agent.',{transient:true});return true;}catch(e){if(generation===connectionGeneration)message(e.message);return false;}}
$('take').onclick=()=>control('human');
$('type').onclick=()=>{if(session?.controller!=='human'||handingBack)return;typingOpen=!typingOpen;controls();if(typingOpen){$('text').focus();$('text').scrollIntoView({block:'nearest'});}else $('text').blur();};
$('typing-close').onclick=()=>{typingOpen=false;$('text').blur();controls();};
function options(open){$('options').hidden=!open;document.body.classList.toggle('options-open',open);$('more').setAttribute('aria-expanded',String(open));}
$('more').onclick=()=>options($('options').hidden);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('options').hidden){e.preventDefault();options(false);$('more').focus();}});
document.addEventListener('pointerdown',e=>{if(!$('options').hidden&&!$('options').contains(e.target)&&!$('more').contains(e.target))options(false);});
// Hand back this exact live browser, not exported credentials or a new profile.
// Only an explicit human click sends a continuation into the conversation.
$('return').onclick=async()=>{
 if(handingBack||sending||pendingInputCount>0||navigating||session?.controller!=='human')return;
 const generation=connectionGeneration,exact=target(binding);handingBack=true;controls();
 try{
  if(!await control('agent'))return;
  clearDraft();
  const prompt='I have finished the manual browser step. Continue my task in this SAME Personal Commands browser: '+JSON.stringify(exact)+'. First inspect this exact session with devices.call using its deviceId, tool browser.session.observe and args {sessionId}, or the equivalent explicit-executor browser tool. Verify whether sign-in succeeded before continuing. Do not open a new session, switch computers, or request/copy credentials.';
  try{
   let sent;
   if(bridge?.sendMessage)sent=await bridge.sendMessage({role:'user',content:[{type:'text',text:prompt}]},{timeout:5000});
   else if(window.openai?.sendFollowUpMessage)sent=await window.openai.sendFollowUpMessage({prompt});
   else throw Error('Host continuation unavailable');
   if(sent?.isError)throw Error('Host rejected continuation');
   if(generation===connectionGeneration){if(expanded)await enlargeView('inline');if(generation===connectionGeneration)message('Control returned. ChatGPT has been asked to inspect this same browser and continue.');}
  }catch{if(generation===connectionGeneration)message('Control returned. ChatGPT could not be notified; tell it “I finished signing in; continue in this same browser.”');}
 }finally{if(generation===connectionGeneration)handingBack=false;controls();}
};
function applyPresentationContext(patch={}){
 presentationContext=mergeBrowserHostContext(presentationContext,patch);
 const mode=presentationContext.displayMode;if(['inline','fullscreen','pip'].includes(mode)){expanded=mode==='fullscreen';document.body.classList.toggle('expanded',expanded);const label=expanded?'Close enlarged view':'Enlarge view';$('expand').setAttribute('aria-label',label);$('expand').setAttribute('title',label);$('expand').setAttribute('aria-pressed',String(expanded));}
 const geometry=browserPanelGeometry(presentationContext,{width:window.innerWidth??document.documentElement.clientWidth,height:window.innerHeight??document.documentElement.clientHeight,embedded,expanded,visualHeight:window.visualViewport?.height});
 document.documentElement.style.setProperty('--pc-host-height',geometry.height+'px');for(const edge of ['top','right','bottom','left'])document.documentElement.style.setProperty('--pc-safe-'+edge,geometry[edge]+'px');
 document.body.classList.toggle('compact-height',geometry.height-geometry.top-geometry.bottom<480);
 if(zoom>1)canvas.style.width=$('stage').clientWidth*zoom+'px';
}
function presentation(mode){if(['inline','fullscreen','pip'].includes(mode))applyPresentationContext({displayMode:mode});}
async function enlargeView(mode='fullscreen'){try{let result;if(bridge?.requestDisplayMode)result=await bridge.requestDisplayMode({mode},{timeout:5000});else if(window.openai?.requestDisplayMode)result=await window.openai.requestDisplayMode({mode});else if(document.documentElement?.requestFullscreen&&mode==='fullscreen'){await document.documentElement.requestFullscreen();result={mode:'fullscreen'};}else if(document.fullscreenElement&&document.exitFullscreen&&mode==='inline'){await document.exitFullscreen();result={mode:'inline'};}else throw Error('No fullscreen host');presentation(result?.mode??window.openai?.displayMode??'inline');if(!expanded&&mode==='fullscreen')message('This host kept the inline view. Use Browser options → Zoom in to make the webpage fields larger.');}catch{message(mode==='inline'?'Control is returned. Use the host’s close control to return to chat.':'This host could not enlarge the view. Use More → Zoom in, then tap the webpage field.');}}
$('expand').onclick=()=>enlargeView(expanded?'inline':'fullscreen');
$('zoom').onclick=()=>{options(false);const stage=$('stage');zoom=zoom===1?2:1;canvas.style.width=zoom===1?'':stage.clientWidth*zoom+'px';canvas.style.maxWidth=zoom===1?'':'none';canvas.style.maxHeight=zoom===1?'':'none';stage.style.display=zoom===1?'':'block';stage.scrollLeft=zoom===1?0:stage.clientWidth/2;stage.scrollTop=0;$('zoom').textContent=zoom===1?'Zoom in':'Fit view';message(zoom===1?'Whole page view.':'Larger page. Swipe sideways to move the view; tap a webpage field before typing.');};
let touch,lastTouchAt=0;
const clickAt=e=>{const r=canvas.getBoundingClientRect();input({kind:'click',x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height});};
canvas.onclick=e=>{if(Date.now()-lastTouchAt>700)clickAt(e);};
canvas.onpointerdown=e=>{if(e.pointerType!=='touch'||session?.controller!=='human')return;if(touch){touch=null;return;}e.preventDefault();lastTouchAt=Date.now();touch={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,generation:connectionGeneration,epoch:session.leaseEpoch};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!touch||touch.id!==e.pointerId)return;e.preventDefault();if(Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>8)touch.moved=true;};
canvas.onpointerup=e=>{if(!touch||touch.id!==e.pointerId)return;e.preventDefault();lastTouchAt=Date.now();const value=touch;touch=null;canvas.releasePointerCapture(e.pointerId);if(value.generation!==connectionGeneration||value.epoch!==session?.leaseEpoch)return;if(value.moved||Math.hypot(e.clientX-value.x,e.clientY-value.y)>8){if(zoom>1&&Math.abs(value.x-e.clientX)>Math.abs(value.y-e.clientY)){$('stage').scrollLeft+=value.x-e.clientX;return;}const r=canvas.getBoundingClientRect();input({kind:'scroll',deltaY:Math.max(-10000,Math.min(10000,Math.round((value.y-e.clientY)*canvas.height/r.height)))});}else clickAt(e);};
canvas.onpointercancel=()=>{touch=null;};
canvas.onwheel=e=>{if(session?.controller==='human'){e.preventDefault();input({kind:'scroll',deltaY:Math.max(-10000,Math.min(10000,Math.round(e.deltaY)))});}};
canvas.onkeydown=e=>{if(session?.controller!=='human')return;const event=browserKeyInput(e);if(event){e.preventDefault();input(event);}};
async function deliverDraft(){const text=$('text').value;if(!text)return true;const generation=connectionGeneration,delivered=await input({kind:'text',text});if(generation!==connectionGeneration)return false;if(delivered){const current=$('text').value;if(current.startsWith(text))$('text').value=current.slice(text.length);message('Text sent. Check the webpage field.',{transient:true});}return delivered;}
// Keep one explicit submission busy through BOTH text and key acknowledgment.
// No retry is dispatched if text delivery is uncertain or the lease changes.
async function typingTransaction(action){if(sending||composing||handingBack||navigating)return false;const generation=connectionGeneration;sending=true;controls();try{return await action();}finally{if(generation===connectionGeneration)sending=false;controls();}}
async function sendDraft(){return typingTransaction(deliverDraft);}
async function sendKey(key){return typingTransaction(async()=>{const generation=connectionGeneration,epoch=session?.leaseEpoch;if(!await deliverDraft()||generation!==connectionGeneration||epoch!==session?.leaseEpoch)return false;return input({kind:'key',key});});}
$('text').oncompositionstart=()=>{composing=true;controls();};$('text').oncompositionend=()=>{composing=false;controls();};$('text').oninput=()=>controls();$('text').onkeydown=e=>{if(e.isComposing||composing)return;if(e.key==='Enter'){e.preventDefault();void sendKey('Enter');}else if(e.key==='Backspace'&&!$('text').value){e.preventDefault();void input({kind:'key',key:'Backspace'});}};
$('send').onclick=sendDraft;$('next').onclick=()=>sendKey('Tab');$('show').onclick=()=>{const show=$('text').type==='password';$('text').type=show?'text':'password';$('show').textContent=show?'Hide text':'Show text';$('show').setAttribute('aria-pressed',String(show));};$('clear').onclick=()=>{clearDraft({closeTyping:false});controls();message('Unsent text cleared.',{transient:true});};
async function browserNavigation(event){
 if(navigating||sending||pendingInputCount>0||handingBack)return false;
 const generation=connectionGeneration;navigating=true;controls();
 try{
  if(!liveBrowserView({socketOpen:ws?.readyState===WebSocket.OPEN,session,frame,lastFrameAt}))throw Error('Tap Reconnect to reconnect this browser.');
  if(event.kind!=='navigate'&&session.capabilities?.navigation!==true)throw Error('This computer needs the browser navigation update.');
  if(session.controller!=='human'&&!await control('human'))return false;
  if(generation!==connectionGeneration)return false;
  const pageId=session.pageId??frame?.pageId;
  state(await request('status'));
  if(generation!==connectionGeneration)return false;
  if(session.pageId&&session.pageId!==pageId)throw Error('The selected page changed. Check the browser before navigating.');
  // A control ACK can precede a new frame; bind history to the entry the
  // operator actually chose. Never recompute and retry a shifted history step.
  const delivered=await input(event);if(!delivered||generation!==connectionGeneration)return false;
  addressDirty=false;$('url').blur();options(false);state(await request('status'));syncAddress();return true;
 }catch(error){if(generation===connectionGeneration)message(error.message==='BROWSER_HISTORY_STALE'?'The page history changed. Check the current page before trying again.':error.message);return false;}
 finally{if(generation===connectionGeneration)navigating=false;controls();}
}
async function navigateFromAddress(){try{const url=browserAddress($('url').value);$('url').value=url;if(!binding){await $('open').onclick();return;}return await browserNavigation({kind:'navigate',url});}catch(error){message(error.message);}}
for(const direction of ['back','forward'])$(''+direction).onclick=()=>{if($(''+direction).disabled)return;const entryId=session?.navigation?.[direction+'EntryId'];if(Number.isInteger(entryId))return browserNavigation({kind:'history',direction,entryId});};
$('reload').onclick=()=>{if(!$('reload').disabled)return browserNavigation({kind:'reload'});};
$('go').onclick=navigateFromAddress;
function selectAddress(){
 const field=$('url'),value=field.value;field.select();clearTimeout(addressSelectionTimer);
 // WKWebView may place its caret after focus/click handlers. Run once after
 // that native default; later gestures, edits and blur cancel this selection.
 addressSelectionTimer=setTimeout(()=>{if(document.activeElement===field&&field.value===value)field.setSelectionRange(0,value.length);},0);
}
$('url').onpointerdown=e=>{clearTimeout(addressSelectionTimer);addressPointer={first:document.activeElement!==$('url'),x:e.clientX,y:e.clientY};};
$('url').onpointermove=e=>{if(addressPointer&&Math.hypot(e.clientX-addressPointer.x,e.clientY-addressPointer.y)>8){addressPointer.first=false;clearTimeout(addressSelectionTimer);}};
$('url').onpointercancel=()=>{addressPointer=undefined;clearTimeout(addressSelectionTimer);};
$('url').onfocus=selectAddress;
$('url').onclick=()=>{if(addressPointer?.first)selectAddress();addressPointer=undefined;};
$('url').oninput=()=>{addressDirty=true;addressPointer=undefined;clearTimeout(addressSelectionTimer);};
$('url').onblur=()=>{addressPointer=undefined;clearTimeout(addressSelectionTimer);syncAddress();};
$('url').onkeydown=e=>{if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();void navigateFromAddress();}else if(e.key==='Escape'){e.preventDefault();addressDirty=false;$('url').blur();syncAddress();}};
$('enter').onclick=()=>sendKey('Enter');
window.addEventListener('pagehide',()=>{stopped=true;closeView();});
window.addEventListener('pageshow',()=>{if(webAccountInvalidated)return;const wasStopped=stopped;stopped=false;if(wasStopped)resumeView({immediate:true});});
window.addEventListener('resize',()=>applyPresentationContext());
window.visualViewport?.addEventListener('resize',()=>applyPresentationContext());
setInterval(()=>{if(!stopped){controls();if(frame&&Date.now()-lastFrameAt>12000)queueViewReconnect();}},1000);
document.body.classList.toggle('embedded',embedded);applyPresentationContext();
if(embedded){bridge=new App({name:'Personal Commands Browser',version:'0.1.0'},{});bridge.ontoolresult=restoreResult;bridge.onhostcontextchanged=applyPresentationContext;await bridge.connect();applyPresentationContext(bridge.getHostContext?.()??{});}
try{
 if(!embedded){const response=await fetch('/app/api/session',{credentials:'same-origin',cache:'no-store'}),value=await response.json();if(!response.ok||value.authenticated!==true)throw Error(value.error?.code??'WEB_SESSION_REQUIRED');webAccountScope=value.user?.id??'connection_key';if(value.user&&!value.workspace)throw Error('WEB_WORKSPACE_REQUIRED');}
 await loadExecutors();if($('executor').value)await loadProfiles();
}catch(e){if(!embedded){$('signin').hidden=false;if(!webAccountScope||e.message==='WEB_WORKSPACE_REQUIRED'){webAccountScope=null;$('executor').replaceChildren(new Option('Sign in to see your computers',''));$('empty').textContent=e.message==='WEB_WORKSPACE_REQUIRED'?'Link your workspace to see its computers.':'Sign in to your workspace to use your browsers.';}}controls();message(e.message==='WEB_SESSION_REQUIRED'?'Sign in with email through your workspace.':e.message==='WEB_WORKSPACE_REQUIRED'?'Your account is signed in. Link your existing workspace before opening its browsers.':e.message);}
