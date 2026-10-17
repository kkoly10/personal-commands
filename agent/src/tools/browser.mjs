import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {macExecFile} from './mac-exec.mjs';
import { AgentError } from '../errors.mjs';
import {nativeUI} from '../native-ui.mjs';

const HUMAN_VERIFICATION = /\b(hcaptcha|recaptcha|captcha|turnstile|verify\s+(?:you\s+are|that\s+you\s+are)\s+human|i\s*['’]?m\s+not\s+a\s+robot|human\s+verification|checking\s+your\s+browser)\b/i;
const SUPPORTED = ['Safari', 'Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge'];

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

function quote(v) { return String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }
export function parseTabs(raw) {
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||rows.some(t=>!Number.isInteger(t.windowIndex)||t.windowIndex<1||!Number.isInteger(t.tabIndex)||t.tabIndex<1||typeof t.title!=='string'||typeof t.url!=='string'))throw new AgentError('Invalid browser tab response.','BROWSER_RESPONSE_INVALID');
 return rows;
}

export function createBrowserTools(config,{commandRunner=execFile}={}) {
  const osa=async script=>(await commandRunner('/usr/bin/osascript',['-e',script])).stdout.trim();
  function requireMac() { if (process.platform !== 'darwin') throw new AgentError('Browser Apple Events currently require macOS.', 'MACOS_REQUIRED'); }

  async function openUrl(args) {
    requireMac();
    const url = new URL(String(args.url));
    if (!['http:', 'https:'].includes(url.protocol)) throw new AgentError('Only http/https URLs are supported.', 'URL_SCHEME_DENIED');
    const cmd = args.app ? ['-a', String(args.app), url.toString()] : [url.toString()];
    await commandRunner('/usr/bin/open', cmd);
    return { opened: true, url: url.toString(), app: args.app ?? null };
  }

  async function frontUrl(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    if (browser === 'Safari') {
      const url = await osa('tell application "Safari" to return URL of front document');
      return { browser, url };
    }
    if (SUPPORTED.includes(browser) && browser !== 'Safari') {
      const url = await osa(`tell application "${quote(browser)}" to return URL of active tab of front window`);
      return { browser, url };
    }
    throw new AgentError(`Unsupported browser for front_url: ${browser}`, 'BROWSER_UNSUPPORTED');
  }

  async function frontTitle(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    if (browser === 'Safari') return { browser, title: await osa('tell application "Safari" to return name of front document') };
    if (SUPPORTED.includes(browser) && browser !== 'Safari') return { browser, title: await osa(`tell application "${quote(browser)}" to return title of active tab of front window`) };
    throw new AgentError(`Unsupported browser for front_title: ${browser}`, 'BROWSER_UNSUPPORTED');
  }

  async function listTabs(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    const limit = Math.max(1, Math.min(Number(args.limit) || 50, 200));
    if(!SUPPORTED.includes(browser))throw new AgentError('Unsupported browser.','BROWSER_UNSUPPORTED');
    const titleProperty=browser==='Safari'?'name':'title';
    const script=`const app=Application(${JSON.stringify(browser)}); const tabs=[];app.windows().forEach((w,wi)=>w.tabs().forEach((t,ti)=>tabs.push({windowIndex:wi+1,tabIndex:ti+1,title:t.${titleProperty}(),url:t.url()})));JSON.stringify(tabs);`;
    const output=(await commandRunner('/usr/bin/osascript',['-l','JavaScript','-e',script])).stdout;
    const tabs=parseTabs(output).slice(0,limit);
    return { browser, count: tabs.length, tabs };
  }

  async function verificationStatus(args) {
    requireMac();
    const browser = String(args.browser ?? 'Safari');
    if (!SUPPORTED.includes(browser)) throw new AgentError(`Unsupported browser: ${browser}`, 'BROWSER_UNSUPPORTED');
    const url=(await frontUrl({browser})).url;
    const title=(await frontTitle({browser})).title;
    const snapshot=await nativeUI({action:'inspect',app:browser,includeValues:false,maxElements:args.maxElements??350});
    const accessibility=snapshot.elements.map(e=>`${e.name} ${e.description}`).join('\n');
    const haystack = `${url}\n${title}\n${accessibility}`;
    const detected = HUMAN_VERIFICATION.test(haystack);
    if (detected) {
      const record = { detectedAt: new Date().toISOString(), browser, url, title, reason: 'human verification / CAPTCHA detected', action: 'Complete the challenge manually, then call browser.verification_status again.' };
      await fs.mkdir(path.dirname(config.humanVerificationGuardFile), { recursive: true, mode: 0o700 });
      const temporary=config.humanVerificationGuardFile+'.tmp-'+randomUUID();
      await fs.writeFile(temporary,JSON.stringify(record,null,2),{encoding:'utf8',mode:0o600});await fs.rename(temporary,config.humanVerificationGuardFile);
      return { detected: true, humanRequired: true, browser, url, title, automationPaused: true };
    }
    const existing=JSON.parse(await fs.readFile(config.humanVerificationGuardFile,'utf8').catch(()=>'null'));
    if(!existing || existing.browser===browser)await fs.rm(config.humanVerificationGuardFile, { force: true });
    if(existing && existing.browser!==browser)return {detected:false,humanRequired:true,browser,automationPaused:true,reason:'Verification in another browser remains unresolved.'};
    return { detected: false, humanRequired: false, browser, url, title, automationPaused: false };
  }

  async function navigate(args){
    requireMac();const browser=String(args.browser??'Safari');if(!SUPPORTED.includes(browser))throw new AgentError('Unsupported browser.','BROWSER_UNSUPPORTED');
    const url=new URL(args.url);if(!['http:','https:'].includes(url.protocol))throw new AgentError('HTTP(S) only.','URL_SCHEME_DENIED');
    await osa(browser==='Safari'?`tell application "Safari" to set URL of current tab of front window to "${quote(url.href)}"`:`tell application "${quote(browser)}" to set URL of active tab of front window to "${quote(url.href)}"`);
    return {navigated:true,browser,url:url.href};
  }
  async function switchTab(args){
    requireMac();
    const browser=String(args.browser??'Safari');
    if(!SUPPORTED.includes(browser))throw new AgentError('Unsupported browser.','BROWSER_UNSUPPORTED');
    const windowIndex=Number(args.windowIndex??1),tabIndex=Number(args.tabIndex);
    if(!Number.isInteger(windowIndex)||windowIndex<1||!Number.isInteger(tabIndex)||tabIndex<1)
      throw new AgentError('Positive tab/window indices required.','INVALID_ARGUMENT');
    let candidate=null;
    try {
      const listed=await listTabs({browser,limit:200});
      candidate=listed.tabs.find(t=>t.windowIndex===windowIndex&&t.tabIndex===tabIndex)??null;
    }catch(error){
      // Large sessions may exceed the JXA output cap. A targeted tab query
      // is still valid without enumerating the full browser session.
      if(error?.code!=='BROWSER_RESPONSE_TOO_LARGE')throw error;
    }
    if(!candidate){
      // The public list is bounded to 200 rows; its omission alone does not
      // prove a tab is missing, especially in a second browser window.
      try{
        const targetUrl=await osa('tell application "'+quote(browser)+'" to get URL of tab '+tabIndex+' of window '+windowIndex);
        if(!targetUrl)throw new Error('empty tab URL');
        candidate={windowIndex,tabIndex,title:null,url:targetUrl};
      }catch(error){
        // Do not relabel an Apple Events timeout or permission error as a
        // stale tab; preserve the actual recovery/authorization failure.
        if(error?.code&&error.code!=='BROWSER_COMMAND_FAILED')throw error;
        if(error?.code==='BROWSER_COMMAND_FAILED' &&
          !/invalid tab index|can't get tab|can’t get tab|-1728/i.test(error.message??''))throw error;
        throw new AgentError('Requested tab no longer exists. Refresh browser.list_tabs; indices may have shifted.','BROWSER_TAB_STALE');
      }
    }
    await osa(browser==='Safari'?
      'tell application "Safari" to set current tab of window '+windowIndex+' to tab '+tabIndex+' of window '+windowIndex:
      'tell application "'+quote(browser)+'" to set active tab index of window '+windowIndex+' to '+tabIndex);
    const actualIndex=Number(await osa(browser==='Safari'?
      'tell application "Safari" to get index of current tab of window '+windowIndex:
      'tell application "'+quote(browser)+'" to get active tab index of window '+windowIndex));
    if(actualIndex!==tabIndex)
      throw new AgentError('Browser did not activate the requested tab index.','BROWSER_SWITCH_UNVERIFIED',
        {expectedIndex:tabIndex,observedIndex:actualIndex});
    // Query the selected window, not merely the *frontmost* browser window.
    // Otherwise a background-window tab switch could be reported incorrectly.
    const actualUrl=await osa(browser==='Safari'?
      'tell application "Safari" to get URL of current tab of window '+windowIndex:
      'tell application "'+quote(browser)+'" to get URL of active tab of window '+windowIndex);
    if(actualUrl!==candidate.url)
      throw new AgentError('The browser tab changed while selecting it; list tabs and retry.','BROWSER_TAB_STALE',
        {windowIndex,tabIndex,expectedUrl:candidate.url,observedUrl:actualUrl});
    return {switched:true,verified:true,browser,windowIndex,tabIndex,
      titleAtSelection:candidate.title,activeUrl:actualUrl};
  }

  return { openUrl, frontUrl, frontTitle, listTabs, verificationStatus,navigate,switchTab };
}
