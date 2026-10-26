import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd();
let source=await fs.readFile('agent/tests/windows-browser.test.mjs','utf8');
source=source.replace("'../src/platform/windows-browser.mjs'",JSON.stringify(pathToFileURL(path.join(root,'agent/src/platform/windows-browser.mjs')).href));
source=source.replace("import {windowsHelper} from '../src/platform/windows.mjs';",`import {windowsHelper,windowsDesktop} from ${JSON.stringify(pathToFileURL(path.join(root,'agent/src/platform/windows.mjs')).href)};`);
const injection=`
const baseActive=WindowsBrowser.prototype.active;
WindowsBrowser.prototype.active=async function(connection,state,args,expectedTabId){
 const rounds=[],baseTabs=this.tabs,baseObserve=this.observe;
 const foreground=async()=>{try{const f=await windowsDesktop({action:'frontmost'});return {pid:f.pid,windowNumber:f.windowNumber};}catch(e){return {code:e.code};}};
 const before=await foreground();
 this.tabs=async(...a)=>{const tabs=await baseTabs.apply(this,a);const windows=[];
  for(const t of tabs){try{const w=await connection.send('Browser.getWindowForTarget',{targetId:t.tabId});windows.push({tabId:t.tabId,windowIndex:t.windowIndex,windowId:w.windowId,windowState:w.bounds?.windowState});}catch(e){windows.push({tabId:t.tabId,code:e.code});}}
  rounds.push({tabs:tabs.map(t=>({tabId:t.tabId,windowIndex:t.windowIndex,tabIndex:t.tabIndex,fixture:t.url.startsWith('http://127.0.0.1:')?new URL(t.url).pathname:t.url==='about:blank'?'about:blank':'nonfixture'})),windows,observations:[]});return tabs;};
 this.observe=async(...a)=>{try{const value=await baseObserve.apply(this,a);rounds.at(-1)?.observations.push({sessionId:a[1],value:value.result?.value});return value;}catch(e){rounds.at(-1)?.observations.push({sessionId:a[1],code:e.code});throw e;}};
 let result,error;try{result=await baseActive.call(this,connection,state,args,expectedTabId);return result;}catch(e){error=e;throw e;}finally{
  this.tabs=baseTabs;this.observe=baseObserve;
  const trace={at:new Date().toISOString(),pid:state.pid,args,expectedTabId,before,after:await foreground(),rounds,selected:result?.tabId,code:error?.code};
  await fs.appendFile(process.env.PC_EDGE_TRACE_FILE,JSON.stringify(trace)+'\\n');
 }
};
`;
source=source.replace("for(const browserName of ['Google Chrome','Microsoft Edge'])",injection+"\nfor(const browserName of ['Microsoft Edge'])");
await fs.writeFile('output/edge-repro/instrumented.test.mjs',source);
