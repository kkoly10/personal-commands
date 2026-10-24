import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {windowsHelper} from './source/agent/src/platform/windows.mjs';
import {WebHubStore} from './source/cloud/connection/src/web-hub-store.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),reportFile=path.join(root,'account-ui-outcomes.json');
try{await fs.access(reportFile);throw Error('Reconcile the existing outcome instead of repeating it');}catch(e){if(e.code!=='ENOENT')throw e;}
const vault=JSON.parse(await windowsHelper('secret',await fs.readFile(path.join(os.homedir(),'.personal-commands-device','cloud-service.dpapi'),'utf8'),['-Action','unprotect']));
const principal=createHash('sha256').update(vault.owner).digest('hex'),hub=new WebHubStore({url:'https://personal-commands-connection.vercel.app',ownerToken:vault.owner});
const win='cdd440c8-12f0-4ef0-9dfe-f021f012c8cf',mac='944ba56a-aa36-4e55-90d5-e3c143c5f5d5',sessionId='fe7f82ab-c4f3-4856-833f-9b8641a6d48d',origin='http://127.0.0.1:4319';
const nonce=randomUUID(),content='Personal Commands account access — café 日本語 '+nonce,windowsFile=path.join(root,'account-owned-'+nonce+'.txt'),macFile='/Users/komlankouhikocrecyolympe/Documents/PC-Workspace-Live-20261024/account-owned-'+nonce+'.txt';
const report={at:new Date().toISOString(),source:'ed6db7c55ff1464d10977ed8f0bd88900b3c9514',identity:'verified Supabase iCloud account',requests:[],checks:[],files:{windows:windowsFile,mac:macFile,sha256:createHash('sha256').update(content).digest('hex')},cleanup:{}};
const wait=ms=>new Promise(r=>setTimeout(r,ms)),save=()=>fs.writeFile(reportFile,JSON.stringify(report,null,2)+'\n');
async function call(tool,args,deviceId=win){const requestId=randomUUID();report.requests.push({requestId,deviceId,tool,state:'submitted'});await save();const value=await hub.call({deviceId,tool,args,principal,requestId});if(value.pending)throw Object.assign(Error('Reconcile pending receipt'),{code:'PENDING'});report.requests.at(-1).state=value.requestState;await save();if(value.error)throw Object.assign(Error(value.error.code),{code:value.error.code});return value;}
const observe=()=>call('browser.session.observe',{sessionId});
async function until(predicate,label){for(let n=0;n<24;n++){const o=await observe();if(predicate(o))return o;await wait(250);}throw Error('Not observed: '+label);}
async function control(role,name,kind='click',text){const o=await until(o=>o.nodes.some(n=>n.role===role&&n.name===name),role+' '+name),node=o.nodes.find(n=>n.role===role&&n.name===name);return call('browser.session.act',{sessionId,observationId:o.observationId,operationId:'account-ui-'+randomUUID(),action:{kind,ref:node.ref,...(kind==='type'?{text}:{}),...(kind==='select'?{value:text}:{})}});}
async function go(hash){const o=await observe();await call('browser.session.act',{sessionId,observationId:o.observationId,operationId:'account-ui-nav-'+randomUUID(),action:{kind:'navigate',url:origin+'/app/#'+hash}});await until(o=>o.url===origin+'/app/#'+hash,'selected app route');}
async function select(id,label){await control('combobox','Selected computer','select',id);await until(o=>o.nodes.some(n=>n.role==='combobox'&&n.name==='Selected computer'&&n.value?.includes(label)),'exact selected computer');}
try{
 let o=await observe();if(!o.nodes.some(n=>n.name==='komlankouhiko@icloud.com'))throw Error('Account identity missing');
 await go('action/filesystem.write');await select(win,'Windows');await control('textbox','Path','type',windowsFile);await control('textbox','Content','type',content);await control('button','Run on Komlan’s Windows PC');
 let actual;for(let n=0;n<30;n++){try{actual=await fs.readFile(windowsFile,'utf8');break;}catch(e){if(e.code!=='ENOENT')throw e;await wait(250);}}
 if(actual!==content)throw Error('Windows file final state incorrect');
 report.checks.push({name:'verified account UI -> web API -> exact Windows worker -> independently read Unicode file',passed:true});await save();
 await select(mac,'Mac');await control('textbox','Path','type',macFile);await control('textbox','Content','type',content);await control('button','Run on Komlan’s Mac');
 let read;for(let n=0;n<20;n++){try{read=await call('filesystem.read',{path:macFile},mac);if(read.content===content)break;}catch(e){if(!['PATH_NOT_FOUND','FILE_NOT_FOUND'].includes(e.code))throw e;}await wait(300);}
 if(read?.content!==content||read.sourceSha256!==report.files.sha256)throw Error('Mac Unicode final state incorrect');
 report.checks.push({name:'same verified account UI -> selected Mac -> write -> independent native source-hashed read',passed:true});await save();
 await go('action/system.info');await select(win,'Windows');await control('button','Run on Komlan’s Windows PC');await until(o=>o.nodes.some(n=>n.name.includes('DESKTOP-GK1O0VJ')),'actual Windows system info');report.checks.push({name:'same account UI reads current Windows system information',passed:true});await save();
 await select(mac,'Mac');await control('button','Run on Komlan’s Mac');await until(o=>o.nodes.some(n=>n.name.includes('komlans-MacBook-Air')),'actual Mac system info');report.checks.push({name:'same account UI reads current Mac system information',passed:true});
 await fs.unlink(windowsFile);report.cleanup.windowsFileRemoved=true;
 await call('filesystem.trash',{path:macFile},mac);report.cleanup.macFileMovedToTrash=true;
 await go('devices');report.completed=true;
}catch(e){report.failure={code:e.code??'ACCEPTANCE_FAILED',message:e.code??e.message};process.exitCode=1;}
finally{await save();console.log(JSON.stringify({completed:report.completed??false,checks:report.checks.length,cleanup:report.cleanup,failure:report.failure,receiptCount:report.requests.length}));}
