import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {cloudMcp,cloudOwner} from 'file:///Users/komlankouhikocrecyolympe/Documents/PC-Browser-Obscured-20261026/agent/scripts/cloud-owner-client.mjs';
const deviceId='944ba56a-aa36-4e55-90d5-e3c143c5f5d5',sessionId='875f0f7a-3f2c-4117-ba5e-a3216d539866',source='3f49c1e6b9c369ae9665df08d564a051ecbcbcb8';
const prefix='https://supabase.com/dashboard/project/bubpvvudboubngfyofhd';
const directory='/Users/komlankouhikocrecyolympe/Documents/PC-Browser-Obscured-Evidence-20261026';
const file=directory+'/installed-supabase-acceptance.json';
const report={version:1,startedAt:new Date().toISOString(),deviceId,sessionId,expectedSource:source,status:'running',calls:[],cycles:[],supabaseMutations:false,websiteActionsReplayed:false};
await fs.writeFile(file,JSON.stringify(report,null,2),{flag:'wx'});
const owner=await cloudOwner();const save=()=>fs.writeFile(file,JSON.stringify(report,null,2));
async function call(tool,args,label){const row={tool,label,requestId:randomUUID(),at:new Date().toISOString()};report.calls.push(row);await save();try{const result=await cloudMcp('devices.call',{deviceId,tool,args,requestId:row.requestId},owner);if(result.pending||result.requestState&&result.requestState!=='completed')throw Error('Pending request requires reconciliation');row.completedAt=new Date().toISOString();row.outcome={delivery:result.delivery,effectOutcome:result.effectOutcome,url:result.url,observationId:result.observationId};await save();return result;}catch(e){row.error={code:e.code??e.name,message:e.message};await save();throw e;}}
async function observe(label){const o=await call('browser.session.observe',{sessionId},label);assert.equal(o.sessionId,sessionId);assert.equal(o.pid,87320);assert.equal(o.pageId,'A3000DC01B6C5022BAC307C27B5AE297');assert.equal(o.controller,'agent');assert(o.url.startsWith(prefix));return o;}
function target(o,name,role){const rows=o.nodes.filter(n=>n.role===role&&(typeof name==='string'?n.name===name:name.test(n.name)));assert.equal(rows.length,1,'Expected unique '+role+' '+name);return rows[0].ref;}
async function click(o,name,role,label){return call('browser.session.act',{sessionId,observationId:o.observationId,operationId:'pc-obscured-live-20261026-'+label,action:{kind:'click',ref:target(o,name,role)}},label);}
async function waitFor(predicate,label){for(let i=0;i<12;i++){const o=await observe(label+'-'+i);if(predicate(o))return o;await delay(150);}throw Error('Page postcondition not observed: '+label);}
try{
 const h=await call('system.health',{},'installed-health');assert.equal(h.release.sourceCommit,source);assert.equal(h.mode,'full');assert.equal(h.killSwitchActive,false);report.installed={source:h.release.sourceCommit,pid:h.processId,mode:h.mode};
 for(let cycle=1;cycle<=3;cycle++){
  let o=await observe('cycle-'+cycle+'-start');assert(o.url.startsWith(prefix+'/editor'));
  if(o.nodes.some(n=>n.role==='option'&&n.name==='pc_web')){await call('browser.session.act',{sessionId,observationId:o.observationId,operationId:'pc-obscured-live-20261026-'+cycle+'-dismiss-menu',action:{kind:'key',key:'Escape'}},'dismiss-existing-menu');o=await observe('menu-dismissed');}
  await click(o,'Authentication','link',cycle+'-authentication-sidebar');
  o=await waitFor(x=>x.url.startsWith(prefix+'/auth/'),cycle+'-auth-page');
  await click(o,'Table Editor','link',cycle+'-table-editor-sidebar');
  o=await waitFor(x=>x.url.startsWith(prefix+'/editor')&&x.nodes.some(n=>n.role==='combobox'&&/^Schema /.test(n.name)),cycle+'-editor-page');
  const pickerName=o.nodes.find(n=>n.role==='combobox'&&/^Schema /.test(n.name)).name;
  await click(o,pickerName,'combobox',cycle+'-schema-picker');
  o=await waitFor(x=>x.nodes.some(n=>n.role==='option'&&n.name==='pc_web'),cycle+'-picker-open');
  await click(o,'pc_web','option',cycle+'-pc-web-view');
  o=await waitFor(x=>x.nodes.some(n=>n.role==='combobox'&&n.name==='Schema pc_web')&&['View hubs','View sessions','View workspaces'].every(label=>x.nodes.some(n=>n.name===label)),cycle+'-schema-list');
  report.cycles.push({cycle,pass:true,sequence:'Authentication sidebar -> Table Editor sidebar -> Schema picker -> pc_web',picker:pickerName,schema:'pc_web',tableNames:['hubs','sessions','workspaces'],observedAt:new Date().toISOString(),browserPid:o.pid,pageId:o.pageId,sessionId:o.sessionId,neutralHeadingWorkaround:false,directNavigationWorkaround:false});await save();
 }
 report.status='passed';
}catch(e){report.status='failed';report.failure={code:e.code??e.name,message:e.message};process.exitCode=1;}
finally{report.finishedAt=new Date().toISOString();await save();console.log(JSON.stringify({status:report.status,installed:report.installed,cycles:report.cycles,failure:report.failure??null,evidence:file}));}
