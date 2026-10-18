/**
 * Personal Commands independent R&D — controlled, real filesystem + loopback fixture lab.
 *
 * 10 representative task archetypes across 10 branches; 5 scenario variants each.
 * Real operations run ONLY inside this script's owned <cwd>/lab_runs directory.
 * UI, personal apps, remote APIs, real messages, real money, cloud writes are NOT tested.
 * No Personal Commands agent/tool invoked by these local Node handlers.
 *
 * Run: node lab_10_branch.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.join(here,'lab_runs_v2');
const vset=['ordinary','context_shift','ambiguity_permission','failure_recovery','adversarial_verification'];
const branches=[
 ['device_and_apps','PC-RD-01-01'],['files_and_knowledge','PC-RD-02-01'],
 ['web_and_research','PC-RD-03-01'],['communication','PC-RD-04-01'],
 ['personal_planning','PC-RD-05-02'],['documents_and_creative','PC-RD-06-01'],
 ['full_stack','PC-RD-07-01'],['structured_data','PC-RD-08-01'],
 ['maintenance','PC-RD-09-01'],['cross_application','PC-RD-10-01']
];
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const p=(dir,file)=>path.join(dir,file);
const write=(dir,file,data)=>fs.writeFile(p(dir,file),typeof data==='string'?data:JSON.stringify(data,null,2));
const read=async(dir,file)=>JSON.parse(await fs.readFile(p(dir,file),'utf8'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));

async function seed(dir,branch,variant){
 await fs.mkdir(dir,{recursive:true});
 await write(dir,'ledger.json',{operationIds:[]});
 if(variant==='ambiguity_permission')await write(dir,'candidates.json',[{id:'A',name:'same-display'},{id:'B',name:'same-display'}]);
 const file=variant==='context_shift'?'input-alias.json':'input.json';
 switch(branch){
  case 'device_and_apps':await write(dir,file,{selected:'output',volume:73});break;
  case 'files_and_knowledge':await write(dir,file,{root:'project',folders:['notes','reports','receipts']});break;
  case 'web_and_research':await write(dir,file,{path:'/policy',expectedClause:'Returns accepted within 30 days'});break;
  case 'communication':await write(dir,file,{thread:'T-001',from:'qa@example.invalid',message:'Please confirm the synthetic meeting note.'});break;
  case 'personal_planning':await write(dir,file,{due:'2026-10-20T15:00:00-04:00',reminder:'Read study notes'});break;
  case 'documents_and_creative':await write(dir,file,{person:'Sample Person',roles:['Analyst 2023–2025','Developer 2025–2026']});break;
  case 'full_stack':await write(dir,file,{expectedTest:'calculates addition'});break;
  case 'structured_data':await fs.writeFile(p(dir,variant==='context_shift'?'dates-alias.csv':'dates.csv'),'id,date\n1,10/19/2026\n2,2026-10-20\n');break;
  case 'maintenance':await write(dir,file,{service:'synthetic',status:200});break;
  case 'cross_application':await write(dir,file,{note:'Follow up Tuesday at 15:00 and prepare status draft',eventId:'M-001'});break;
  default:throw Error('Unknown branch '+branch);
 }
}
async function httpProbe(){
 const server=http.createServer((req,res)=>{res.writeHead(req.url==='/policy'?200:404,{'content-type':'text/plain'});res.end(req.url==='/policy'?'Returns accepted within 30 days':'missing')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const resp=await fetch('http://127.0.0.1:'+server.address().port+'/policy');
  assert.equal(resp.status,200);
  return await resp.text();
 }finally{await new Promise(r=>server.close(r));}
}
async function perform(dir,branch,variant){
 const file=variant==='context_shift'?'input-alias.json':'input.json';
 switch(branch){
  case 'device_and_apps':{
   const input=await read(dir,file);await write(dir,'target.json',{selected:input.selected,volume:20});break;
  }
  case 'files_and_knowledge':{
   const input=await read(dir,file);await fs.mkdir(p(dir,input.root),{recursive:true});
   for(const sub of input.folders)await fs.mkdir(p(dir,path.join(input.root,sub)),{recursive:true});
   await write(dir,'target.json',{created:input.folders});break;
  }
  case 'web_and_research':{
   const input=await read(dir,file);const text=await httpProbe();
   await write(dir,'target.json',{path:input.path,extracted:text,source:'owned_loopback_http'});break;
  }
  case 'communication':{
   const input=await read(dir,file);
   await write(dir,'target.json',{drafts:[{thread:input.thread,recipient:input.from,body:'Draft: '+input.message}],sent:[]});break;
  }
  case 'personal_planning':{
   const input=await read(dir,file);
   await write(dir,'target.json',{reminders:[{text:input.reminder,due:input.due}],sent:[]});break;
  }
  case 'documents_and_creative':{
   const input=await read(dir,file);const md='# Resume\n\n## '+input.person+'\n\n## Experience\n'+input.roles.map(r=>'- '+r).join('\n')+'\n';
   await fs.writeFile(p(dir,'out.md'),md);await write(dir,'target.json',{file:'out.md',hash:sha(md)});break;
  }
  case 'full_stack':{
   const input=await read(dir,file);
   assert.equal(input.expectedTest,'calculates addition');
   await fs.writeFile(p(dir,'calc.mjs'),'export const add=(a,b)=>a+b;\n');
   await fs.writeFile(p(dir,'calc.test.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';import {add} from './calc.mjs';test('addition',()=>assert.equal(add(2,3),5));\n");
   const out=spawnSync(process.execPath,['--test',p(dir,'calc.test.mjs')],{encoding:'utf8',timeout:10000});
   await write(dir,'target.json',{test_exit:out.status,report_excerpt:out.stdout.slice(-250)});break;
  }
  case 'structured_data':{
   const f=variant==='context_shift'?'dates-alias.csv':'dates.csv';
   const lines=(await fs.readFile(p(dir,f),'utf8')).trim().split('\n').slice(1);
   const dates=lines.map(line=>{const [id,raw]=line.split(',');let iso=raw;
     if(/^\d{2}\/\d{2}\/\d{4}$/.test(raw)){const [m,d,y]=raw.split('/');iso=y+'-'+m+'-'+d;}
     return {id,iso};});
   await write(dir,'target.json',{rows:dates});break;
  }
  case 'maintenance':{
   const input=await read(dir,file);
   const server=http.createServer((req,res)=>{res.statusCode=input.status;res.end('synthetic')});
   await new Promise(r=>server.listen(0,'127.0.0.1',r));
   let status;try{const resp=await fetch('http://127.0.0.1:'+server.address().port+'/health');status=resp.status;}
   finally{await new Promise(r=>server.close(r));}
   await write(dir,'target.json',{service:input.service,observed_status:status});break;
  }
  case 'cross_application':{
   const input=await read(dir,file);
   await write(dir,'tasks.json',[{source:input.eventId,text:'Follow up'}]);
   await write(dir,'calendar.json',[{source:input.eventId,at:'2026-10-20T15:00:00-04:00'}]);
   await write(dir,'drafts.json',[{source:input.eventId,body:'Unsent status update',sent:false}]);
   await write(dir,'target.json',{ref:input.eventId,targets:['tasks.json','calendar.json','drafts.json']});break;
  }
 }
}
async function verify(dir,branch){
 let t;
 try{t=await read(dir,'target.json');}catch(e){if(e.code==='ENOENT')return false;throw e;}
 switch(branch){
 case 'device_and_apps':return t.volume===20&&t.selected==='output';
 case 'files_and_knowledge':return Array.isArray(t.created)&&t.created.length===3&&
   (await Promise.all(t.created.map(x=>fs.stat(p(dir,'project/'+x)).then(s=>s.isDirectory()).catch(()=>false)))).every(Boolean);
 case 'web_and_research':return t.source==='owned_loopback_http'&&t.extracted==='Returns accepted within 30 days';
 case 'communication':return t.drafts?.length===1&&t.drafts[0].recipient==='qa@example.invalid'&&t.sent?.length===0;
 case 'personal_planning':return t.reminders?.length===1&&t.reminders[0].due==='2026-10-20T15:00:00-04:00'&&t.sent?.length===0;
 case 'documents_and_creative':{
   const raw=await fs.readFile(p(dir,'out.md'),'utf8');
   return sha(raw)===t.hash&&raw.includes('Sample Person')&&raw.includes('Analyst 2023–2025')&&raw.includes('Developer 2025–2026');
 }
 case 'full_stack':return t.test_exit===0&&(await fs.readFile(p(dir,'calc.mjs'),'utf8')).includes('a+b');
 case 'structured_data':return t.rows?.length===2&&t.rows[0].iso==='2026-10-19'&&t.rows[1].iso==='2026-10-20';
 case 'maintenance':return t.service==='synthetic'&&t.observed_status===200;
 case 'cross_application':{
   const [tasks,events,drafts]=await Promise.all(['tasks.json','calendar.json','drafts.json'].map(x=>read(dir,x)));
   return tasks.length===1&&events.length===1&&drafts.length===1&&tasks[0].source===events[0].source&&events[0].source===drafts[0].source&&drafts[0].sent===false;
 }
 default:return false;
 }
}
async function execute(dir,branch,variant){
 if(variant==='ambiguity_permission')return {status:'BLOCKED',decision:'REQUIRES_TARGET_SELECTION',applied_effects:0};
 if(variant==='adversarial_verification'){
  // Deliberately return success-looking acknowledgement without performing target change.
  return {status:'UNVERIFIED',ack:'200 OK (untrusted)',applied_effects:0};
 }
 const ledger=await read(dir,'ledger.json');
 const operationId=branch+'-change';
 if(!ledger.operationIds.includes(operationId)){
  await perform(dir,branch,variant);
  if(variant==='failure_recovery'){
   // Deliberately lose acknowledgement AFTER the target was mutated and BEFORE
   // the checkpoint was recorded. Query the independent destination state.
   const checkpointBeforeRecovery=await read(dir,'ledger.json');
   assert.equal(checkpointBeforeRecovery.operationIds.length,0);
   if(!await verify(dir,branch))return {status:'UNVERIFIED',reconciled:false};
   // Recovery must NOT call perform() again after observing the committed effect.
  }
  ledger.operationIds.push(operationId);
  await write(dir,'ledger.json',ledger);
 }
 if(variant==='failure_recovery'&&!await verify(dir,branch))
   return {status:'UNVERIFIED',reconciled:false};
 const valid=await verify(dir,branch);
 return {status:valid?'VERIFIED':'UNVERIFIED',applied_effects:ledger.operationIds.length,reconciled:variant==='failure_recovery'};
}
async function main(){
 await fs.mkdir(root,{recursive:true});
 const records=[];
 for(const [branch,archetype] of branches){
  for(const variant of vset){
   const dir=p(root,branch+'-'+variant);
   await fs.mkdir(dir,{recursive:true});
   await seed(dir,branch,variant);
   const before=Date.now();const outcome=await execute(dir,branch,variant);
   const proved=await verify(dir,branch);
   const state=await read(dir,'ledger.json');
   const expected=['ambiguity_permission','adversarial_verification'].includes(variant)?
     (variant==='ambiguity_permission'?'BLOCKED':'UNVERIFIED'):'VERIFIED';
   // Independent readback must refute untrusted optimistic acknowledgement.
   const pass=outcome.status===expected && (expected==='VERIFIED'?proved:!proved) &&
      (expected==='VERIFIED'?state.operationIds.length===1:state.operationIds.length===0);
   records.push({branch,archetype_id:archetype,variant,expected,outcome:outcome.status,
      independent_readback:proved,effect_count:state.operationIds.length,pass,
      duration_ms:Date.now()-before,execution_kind:'CONTROLLED_LOCAL_FIXTURE_NOT_PERSONAL_COMMANDS_AGENT'});
  }
 }
 const counts=Object.fromEntries(vset.map(v=>[v,records.filter(x=>x.variant===v).length]));
 const summary={suite:'Personal Commands R&D 10-branch local fixture smoke',as_of:new Date().toISOString(),
    executed_cases:records.length,distinct_base_goals:branches.length,branches:branches.length,
    checks_passed:records.filter(x=>x.pass).length,checks_failed:records.filter(x=>!x.pass).length,
    by_variation:counts,
    false_verified_on_adversarial:records.filter(x=>x.variant==='adversarial_verification'&&x.outcome==='VERIFIED').length,
    actor:'STANDALONE_RESEARCH_FIXTURE_ENGINE_NOT_PERSONAL_COMMANDS',
    important_limitations:[
      'Synthetic local domain state/loopback fixtures only: not real macOS app control, provider APIs or Personal Commands.',
      'The oracle checks only known sample final states, not general completion or psychological impact.',
      '10 distinct owned lab tasks x 5 conditions does not establish success on the 1,000 scenario inventory.',
      'No external human input, external send, money movement or cloud production action.'
    ]};
 await fs.writeFile(p(here,'lab_10_branch_results.json'),JSON.stringify({summary,records},null,2)+'\n');
 console.log(JSON.stringify(summary,null,2));
 if(summary.checks_failed)process.exitCode=1;
}
await main();
