import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {macExecFile} from './mac-exec.mjs';
import { AgentError } from '../errors.mjs';
import {nativeUI} from '../native-ui.mjs';
import {MAC_BROWSER_IDENTITIES,createMacInstanceBridge} from './mac-app-instances.mjs';
import {createMacBrowserRouter} from './mac-browser-routing.mjs';

const HUMAN_VERIFICATION = /\b(hcaptcha|recaptcha|captcha|turnstile|verify\s+(?:you\s+are|that\s+you\s+are)\s+human|i\s*['’]?m\s+not\s+a\s+robot|human\s+verification|checking\s+your\s+browser)\b/i;
const CAPTCHA_PROVIDER = '(?:recaptcha|hcaptcha|(?:cloudflare\\s+)?turnstile)';
const CAPTCHA_SUBJECT = '(?:'+CAPTCHA_PROVIDER+'|captcha)';
const PROVIDER_ATTRIBUTION = new RegExp('^(?:this\\s+(?:site|website|page|form)\\s+is\\s+)?protected\\s+by\\s+'+CAPTCHA_PROVIDER+'\\b(.*)$','i');
const LEGAL_LABEL = '(?:privacy(?:\\s+policy)?|terms(?:\\s+of\\s+service)?)';
const PROVIDER_LEGAL_LABEL = new RegExp('^(?:'+CAPTCHA_PROVIDER+'(?:[\'’]s)?\\s+'+LEGAL_LABEL+'(?:\\s*(?:and|&|\\||-)\\s*'+LEGAL_LABEL+')?(?:\\s+apply)?|'+LEGAL_LABEL+'\\s+(?:for|of)\\s+'+CAPTCHA_PROVIDER+')[.]?$','i');
const DOCUMENTATION_LINK = new RegExp('^(?:(?:(?:view|read|open)\\s+)?'+CAPTCHA_SUBJECT+'\\s+(?:documentation|docs)|(?:(?:view|read|open)\\s+)?(?:documentation|docs)\\s+(?:for|about)\\s+'+CAPTCHA_SUBJECT+')[.]?$','i');

function benignVerificationMetadata(element,value){
 if(typeof value!=='string')return false;
 const text=value.trim().replace(/\s+/g,' '),role=String(element?.role??'').toLowerCase().replace(/^ax/,'');
 const staticText=['statictext','text'].includes(role),link=['link','hyperlink'].includes(role);
 if(!staticText&&!link)return false;
 if(PROVIDER_LEGAL_LABEL.test(text))return true;
 if(link)return DOCUMENTATION_LINK.test(text);
 const attribution=PROVIDER_ATTRIBUTION.exec(text);
 if(!attribution)return false;
 // Accept only the attribution's legal suffix. A challenge instruction or
 // unknown suffix must remain visible to the existing detection expression.
 const remainder=attribution[1]
  .replace(/\b(?:and|the|its|their|google|hcaptcha|cloudflare|privacy|policy|terms|of|service|apply|applies)\b/gi,'')
  .replace(/['’]s\b/gi,'')
  .replace(/[\s.,:;'"’()\-–—|&®™]/g,'');
 return remainder==='';
}
export const SUPPORTED_MAC_BROWSERS=Object.freeze(['Safari', 'Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge']);
const SUPPORTED=SUPPORTED_MAC_BROWSERS;

async function execFile(executable,args,{timeoutMs=12000}={}){
  try{
    return await macExecFile(executable,args,{timeoutMs,maxOutputBytes:512*1024});
  }catch(error){
    const code=error?.code==='MAC_COMMAND_TIMEOUT'?'BROWSER_COMMAND_TIMEOUT':
      error?.code==='MAC_COMMAND_OUTPUT_LIMIT'?'BROWSER_RESPONSE_TOO_LARGE':'BROWSER_COMMAND_FAILED';
    throw new AgentError(
      code==='BROWSER_COMMAND_TIMEOUT'?'Browser automation helper did not respond. Verify browser process/window and retry.':
      code==='BROWSER_RESPONSE_TOO_LARGE'?'Browser returned excessive tab metadata. Reduce the number of tabs being inspected.':
      error?.message??'Browser command failed.',
      code,{cause:error?.code??'UNKNOWN'});
  }
}

export function parseTabs(raw) {
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||rows.some(t=>!Number.isInteger(t.windowIndex)||t.windowIndex<1||!Number.isInteger(t.tabIndex)||t.tabIndex<1||typeof t.title!=='string'||typeof t.url!=='string'))throw new AgentError('Invalid browser tab response.','BROWSER_RESPONSE_INVALID');
 return rows;
}

export function createBrowserTools(config,{commandRunner=execFile,platform=process.platform,instanceQuery,nativeUi=nativeUI}={}) {
 const query=instanceQuery??createMacInstanceBridge(commandRunner),router=createMacBrowserRouter({query});
 function requireMac(){if(platform!=='darwin')throw new AgentError('Browser Apple Events currently require macOS.','MACOS_REQUIRED');}
 function httpUrl(value){const url=new URL(String(value));if(!['http:','https:'].includes(url.protocol))throw new AgentError('Only http/https URLs are supported.','URL_SCHEME_DENIED');return url.href;}
 async function openUrl(args){
  requireMac();const url=httpUrl(args.url);
  if(args.expectedPid!==undefined||args.app&&args.app!=='Safari'&&Object.hasOwn(MAC_BROWSER_IDENTITIES,args.app)){
   try{return await router.openUrl({...args,browser:args.app??args.browser??'Safari',url});}
   catch(error){
    // Only an observed empty catalog before any event permits the legacy OS launch.
    // A stale explicit target or uncertain event must never create another profile/tab.
    if(error.code!=='APP_NOT_RUNNING'||error.details?.effectOutcome!=='not_started'||args.expectedPid!==undefined||args.expectedProcessStart!==undefined||args.windowId!==undefined)throw error;
   }
  }
  if(args.expectedProcessStart!==undefined||args.windowId!==undefined)throw new AgentError('Select the browser process from browser.list_tabs.','APP_PROCESS_IDENTITY_REQUIRED');
  await commandRunner('/usr/bin/open',args.app?['-a',String(args.app),url]:[url]);
  return {opened:true,url,app:args.app??null,targetIdentityBound:false};
 }
 async function frontUrl(args={}){requireMac();return router.read(args);}
 async function frontTitle(args={}){requireMac();return router.read(args);}
 async function listTabs(args={}){requireMac();return router.listTabs(args);}
 async function navigate(args){requireMac();return router.navigate({...args,url:httpUrl(args.url)});}
 async function switchTab(args){requireMac();return router.switchTab(args);}
 async function verificationStatus(args={}){
  requireMac();const current=await router.read(args),browser=current.browser;
  const before=await nativeUi({action:'frontmost'});
  if(before.pid!==current.processId)return {detected:null,humanRequired:null,browser,processId:current.processId,processStart:current.processStart,complete:false,automationPaused:true,reason:'The selected instance is not foreground. Focus it by PID before checking its visible verification UI.'};
  const sameDocument=value=>value.processId===current.processId&&value.processStart===current.processStart&&value.windowId===current.windowId&&(current.tabId!==null?value.tabId===current.tabId:value.tabIndex===current.tabIndex)&&value.url===current.url;
  const visible=await router.read({browser,expectedPid:current.processId,expectedProcessStart:current.processStart});
  if(!sameDocument(visible))return {detected:null,humanRequired:null,browser,processId:current.processId,processStart:current.processStart,complete:false,automationPaused:true,reason:'The selected document is not the browser instance\'s front document. Switch to that exact tab before checking its visible verification UI.'};
  // Foreground PID was independently verified above. A name selector can pick
  // another Chrome instance in the native adapter; inspect that foreground
  // window and retain the exact PID/document checks around the observation.
  const snapshot=await nativeUi({action:'snapshot',expectedWindow:current.title||undefined,includeValues:false,maxElements:args.maxElements??350});
  if(snapshot.pid!==current.processId)throw new AgentError('The inspected browser instance changed.','APP_INSTANCE_CHANGED');
  const after=await router.read({browser,expectedPid:current.processId,expectedProcessStart:current.processStart});
  const foregroundAfter=await nativeUi({action:'frontmost'});
  if(!sameDocument(after)||foregroundAfter.pid!==current.processId)throw new AgentError('The browser document changed while checking verification.','BROWSER_TAB_STALE');
  // Footer attribution and explicit documentation links do not establish an
  // active challenge. Keep unknown text, interactive controls, the document
  // URL/title, and separate challenge descriptions in the detection input.
  // Bare provider-brand links remain unknown; absence of values proves nothing.
  const metadata=snapshot.elements.flatMap(element=>[element.name,element.description]
   .filter(value=>typeof value==='string'&&!benignVerificationMetadata(element,value))).join('\n');
  const haystack=current.url+'\n'+current.title+'\n'+metadata;
  const detected=HUMAN_VERIFICATION.test(haystack);
  if(detected){
   const record={detectedAt:new Date().toISOString(),browser,processId:current.processId,processStart:current.processStart,windowId:current.windowId,tabId:current.tabId,tabIndex:current.tabIndex,url:current.url,title:current.title,reason:'human verification / CAPTCHA detected',action:'Complete the challenge manually, then call browser.verification_status again.'};
   await fs.mkdir(path.dirname(config.humanVerificationGuardFile),{recursive:true,mode:0o700});
   const temporary=config.humanVerificationGuardFile+'.tmp-'+randomUUID();await fs.writeFile(temporary,JSON.stringify(record,null,2),{mode:0o600});await fs.rename(temporary,config.humanVerificationGuardFile);
   return {detected:true,humanRequired:true,browser,processId:current.processId,processStart:current.processStart,automationPaused:true,complete:true};
  }
  const existing=JSON.parse(await fs.readFile(config.humanVerificationGuardFile,'utf8').catch(()=>'null'));
  const tabMatches=current.tabId!==null?existing?.tabId===current.tabId:existing?.tabId==null&&existing?.tabIndex===current.tabIndex&&existing?.url===current.url;
  // Pre-instance releases stored browser/URL/title only. A fresh visible clear
  // document with all three exact values can resolve that weaker old record;
  // records without document metadata never earn a guessed process identity.
  const legacyRecheck=existing&&existing.processId===undefined&&existing.processStart===undefined&&existing.windowId===undefined&&existing.browser===browser&&typeof existing.url==='string'&&existing.url===current.url&&typeof existing.title==='string'&&existing.title===current.title;
  const sameGuard=!existing||legacyRecheck||existing.browser===browser&&existing.processId===current.processId&&existing.processStart===current.processStart&&existing.windowId===current.windowId&&tabMatches;
  if(sameGuard)await fs.rm(config.humanVerificationGuardFile,{force:true});
  return {detected:false,humanRequired:!sameGuard,browser,processId:current.processId,processStart:current.processStart,automationPaused:!sameGuard,complete:true,...(legacyRecheck?{guardResolution:'LEGACY_VISIBLE_DOCUMENT_RECHECK'}:{}),...(!sameGuard?{reason:'Verification in another or previously unbound browser document remains unresolved.'}:{})};
 }
 return {openUrl,frontUrl,frontTitle,listTabs,verificationStatus,navigate,switchTab};
}
