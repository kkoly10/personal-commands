import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {windowsHelper} from './source/agent/src/platform/windows.mjs';
import {WebHubStore} from './source/cloud/connection/src/web-hub-store.mjs';
const root=path.dirname(new URL(import.meta.url).pathname.replace(/^\//,'')), reportFile=path.join(root,'owner-link-result.json');
const deviceId='cdd440c8-12f0-4ef0-9dfe-f021f012c8cf', sessionId='fe7f82ab-c4f3-4856-833f-9b8641a6d48d';
const vault=JSON.parse(await windowsHelper('secret',await fs.readFile(path.join(os.homedir(),'.personal-commands-device','cloud-service.dpapi'),'utf8'),['-Action','unprotect']));
const ownerToken=vault.owner, principal=createHash('sha256').update(ownerToken).digest('hex'),hub=new WebHubStore({url:'https://personal-commands-connection.vercel.app',ownerToken});
const report={at:new Date().toISOString(),source:'ed6db7c55ff1464d10977ed8f0bd88900b3c9514',requests:[],ownerProofDisclosed:false,completed:false};
try { await fs.access(reportFile);throw Error('Existing receipt: reconcile instead of repeating'); } catch(e) { if(e.code!=='ENOENT')throw e; }
async function save(){await fs.writeFile(reportFile,JSON.stringify(report,null,2)+'\n');}
async function call(tool,args){
 const requestId=randomUUID();report.requests.push({requestId,tool,state:'submitted'});await save();
 const value=await hub.call({deviceId,tool,args,principal,requestId});
 if(value.pending)throw Object.assign(Error('Pending; reconcile receipt'),{code:'PENDING'});
 report.requests.at(-1).state=value.requestState;await save();
 if(value.error)throw Object.assign(Error(value.error.code),{code:value.error.code});
 return value;
}
try{
 let o=await call('browser.session.observe',{sessionId});
 if(o.url!=='http://127.0.0.1:4319/app/#devices'||!o.nodes.some(n=>n.name.includes('komlankouhiko@icloud.com'))||!o.nodes.some(n=>n.name==='Bring your computers into your account.'))throw Error('Unexpected account or page');
 const input=o.nodes.find(n=>n.role==='textbox'&&n.name==='Connection key');if(!input)throw Error('Missing existing-workspace proof form');
 await call('browser.session.act',{sessionId,observationId:o.observationId,operationId:'workspace-owner-proof-entry-20261024',action:{kind:'type',ref:input.ref,text:ownerToken}});
 o=await call('browser.session.observe',{sessionId});
 if(JSON.stringify(o).includes(ownerToken))throw Error('Owner proof appeared in observation');
 const button=o.nodes.find(n=>n.role==='button'&&n.name==='Open workspace');if(!button)throw Error('Missing workspace link control');
 await call('browser.session.act',{sessionId,observationId:o.observationId,operationId:'workspace-owner-link-submit-20261024',action:{kind:'click',ref:button.ref}});
 for(let n=0;n<10;n++){
  o=await call('browser.session.observe',{sessionId});
  if(o.nodes.some(x=>x.name==='Komlan’s Windows PC')&&o.nodes.some(x=>x.name==='Komlan’s Mac')){report.completed=true;break;}
  await new Promise(resolve=>setTimeout(resolve,350));
 }
 report.accountEmailObserved=o.nodes.some(n=>n.name.includes('komlankouhiko@icloud.com'));report.existingDevicesObserved=report.completed;
 if(!report.completed)throw Error('Owner-linked device view not observed');
}catch(e){report.failure={code:e.code??'ACCEPTANCE_FAILED',message:e.code??'Inspect original request receipts and current owned page'};process.exitCode=1;}
finally{await save();console.log(JSON.stringify({completed:report.completed,accountEmailObserved:report.accountEmailObserved,existingDevicesObserved:report.existingDevicesObserved,failure:report.failure,receiptCount:report.requests.length,ownerProofDisclosed:false}));}
