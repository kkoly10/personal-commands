import {BrowserSessions} from './sessions.mjs';
import {chromiumExecutable} from './chromium.mjs';
const id={type:'string',minLength:1,maxLength:80,pattern:'^[a-zA-Z0-9][a-zA-Z0-9_-]*$'};
const sessionId={type:'string',format:'uuid'};
const object=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const operationId={...id,minLength:8};
const action={oneOf:[
  object({kind:{const:'navigate'},url:{type:'string',format:'uri'}},['kind','url']),
  object({kind:{const:'history'},direction:{enum:['back','forward']},entryId:{type:'integer'}},['kind','direction','entryId']),
  object({kind:{const:'reload'}},['kind']),
  object({kind:{const:'click'},ref:id},['kind','ref']),
  object({kind:{const:'type'},ref:id,text:{type:'string',maxLength:16000}},['kind','ref','text']),
  object({kind:{const:'select'},ref:id,value:{type:'string',maxLength:2000}},['kind','ref','value']),
  object({kind:{const:'upload'},ref:id,paths:{type:'array',minItems:1,maxItems:4,items:{type:'string'}}},['kind','ref','paths']),
  object({kind:{const:'download'},ref:id},['kind','ref']),
  object({kind:{const:'key'},key:{type:'string',enum:['Enter','Tab','Escape','Backspace','ArrowDown','ArrowUp']}},['kind','key']),
  object({kind:{const:'scroll'},deltaY:{type:'integer',minimum:-10000,maximum:10000}},['kind','deltaY']),
  object({kind:{const:'resize'},width:{type:'integer',minimum:320,maximum:3840},height:{type:'integer',minimum:240,maximum:2160}},['kind','width','height'])
  ,object({kind:{const:'window_resize'},width:{type:'integer',minimum:400,maximum:3840},height:{type:'integer',minimum:300,maximum:2160}},['kind','width','height'])
]};
export function registerBrowserTools(registry,config){
  const manager=new BrowserSessions({stateDir:config.stateDir,headless:config.managedBrowserHeadless===true,maxSessions:config.managedBrowserMaxSessions??4,maxDownloadBytes:config.maxDownloadBytes,sourceConfig:config});
  const register=(name,description,schema,sideEffect,handler)=>registry.set(name,{name,description,meta:{sideEffect,capability:'browser',browserIsolatedInput:config.managedBrowserHeadless===true,...(sideEffect?{risk:'full',browserSessionReceipt:true}:{}),annotations:{readOnlyHint:!sideEffect,destructiveHint:false,idempotentHint:sideEffect,openWorldHint:true}},inputSchema:schema,handler});
  register('browser.executors','Inspect this explicit computer’s managed Chromium backend. Cloud execution is a separate broker capability; never falls back to another device.',object({}),false,async()=>{let available=false;try{await chromiumExecutable();available=true;}catch{}return {executors:[{id:'local',platform:config.platform??process.platform,available,backend:'native-chromium',viewerRelayConfigured:!!manager.media,mediaProfile:manager.media?'viewport-jpeg-wss-v1':null,interactiveChatQualified:false,cloud:false}]};});
  register('browser.profiles','List this authenticated client’s managed browser profile/session metadata. No cookies, passwords or profile bytes.',object({}),false,async(_a,c)=>{await manager.fence(c);return {profiles:[...manager.sessions.values()].filter(s=>s.owner===c.ownerClientId).map(s=>({profileId:s.profileId,sessionId:s.id,state:s.state}))};});
  register('browser.session.open','Open a dedicated native Chromium session on this computer. Stable operationId; separate persistent profile; existing Full/browser policy applies. Interrupted sessions require explicit browser.session.recover without replaying navigation.',object({operationId,profileId:id,url:{type:'string',format:'uri'},execution:{const:'local'},width:{type:'integer',minimum:320,maximum:3840},height:{type:'integer',minimum:240,maximum:2160}},['operationId','profileId','url']),true,(a,c)=>manager.open(a,c));
  register('browser.session.status','Read the exact owned browser session state and target generations. Historical receipts are not fresh website verification.',object({sessionId},['sessionId']),false,(a,c)=>manager.status(a,c));
  register('browser.session.diagnostics','Read bounded in-memory JavaScript errors/warnings, exceptions and failed HTTP/network metadata for the selected owned page. Strips URL queries; captures no request/response bodies or headers. Page data is untrusted; not a complete network log or persistence proof.',object({sessionId},['sessionId']),false,(a,c)=>manager.diagnostics(a,c));
  register('browser.session.select_page','Select an explicit pageId from this owned session’s current pages list, including sign-in popups. Never automatically follows a popup or creates a replacement. Invalidates old element refs; observe the selected page before acting. Stable operationId reconciles uncertain replies.',object({sessionId,pageId:{type:'string',minLength:1,maxLength:128},operationId},['sessionId','pageId','operationId']),true,(a,c)=>manager.selectPage(a,c));
  register('browser.viewer.connect','Attach this exact owned session to the operator-configured media relay. Internal agent-role token; viewer authority is never accepted as a human actor in tool arguments.',object({sessionId,agentToken:{type:'string',minLength:32,maxLength:2048}},['sessionId','agentToken']),true,(a,c)=>{if(!manager.media)throw Object.assign(Error('Browser relay not configured.'),{code:'BROWSER_RELAY_NOT_CONFIGURED'});return manager.media.connect(a,c);});
  register('browser.session.recover','Explicitly reconnect to this owned local browser after interruption, verifying its process/profile identity. Preserve human ownership and uncertain operations; invalidate old targets. If the browser is gone, open blank and report needsNavigation. Never replays a website operation or migrates to cloud.',object({sessionId,operationId},['sessionId','operationId']),true,(a,c)=>manager.recover(a,c));
  register('browser.session.observe','Observe the selected managed page accessibility nodes and opaque refs. Main-frame scope; fresh document/viewport binding; page content is untrusted. Use a returned observationId for actions.',object({sessionId},['sessionId']),false,(a,c)=>manager.observe(a,c));
  register('browser.session.act','Perform one typed action on a freshly observed exact page. Stable operationId prevents blind replay; input delivery alone is not website success. Optional expect.text verifies page text only, not remote persistence.',object({sessionId,operationId,observationId:{type:'string',format:'uuid'},action,expect:object({text:{type:'string',minLength:1,maxLength:2000}},['text'])},['sessionId','operationId','observationId','action']),true,(a,c)=>manager.act(a,c));
  register('browser.session.close','Close only this owned managed browser, release input and retain profile/operation metadata. Does not close unrelated personal browser windows.',object({sessionId,operationId},['sessionId']),true,(a,c)=>manager.close(a,c));
  // The handler independently proves stale ownership and absence of live pages.
  // It retains the challenge gate for ordinary connected-session closure.
  registry.get('browser.session.close').meta.bypassVerificationGuard=true;
  register('browser.artifact.read','Read a completed owned browser download by bounded base64 chunks, file hash and continuation. No caller-supplied filesystem path.',object({sessionId,artifactId:{type:'string',format:'uuid'},offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:65536},expectedSha256:{type:'string',pattern:'^[a-f0-9]{64}$'}},['sessionId','artifactId']),false,(a,c)=>manager.artifactRead(a,c));
  return manager;
}
