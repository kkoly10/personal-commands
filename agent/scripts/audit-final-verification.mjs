import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateRoadmap} from './check-roadmap.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const agent=path.join(root,'agent');
const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-review-final-'));
const env={};for(const k of ['PATH','HOME','TMPDIR','USER','LOGNAME','LANG','LC_ALL','SHELL'])if(process.env[k])env[k]=process.env[k];
Object.assign(env,{AGENT_STATE_DIR:state,AGENT_MODE:'developer',ACCESS_SCOPE:'home',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',LOCAL_MCP_TOKEN:''});
const tests=(await fs.readdir(path.join(agent,'tests'))).filter(x=>x.endsWith('.test.mjs')).sort().map(x=>'tests/'+x);
const jobs=[
 {name:'complete-review-suite',exe:process.execPath,args:['--test',...tests],cwd:agent},
 {name:'syntax-pins-and-native-build-consistency',exe:process.execPath,args:['scripts/check.mjs'],cwd:agent},
 {name:'filesystem-process-self-test',exe:process.execPath,args:['scripts/self-test.mjs'],cwd:agent},
 {name:'roadmap-integrity',exe:process.execPath,args:['scripts/check-roadmap.mjs'],cwd:agent},
 {name:'git-diff-whitespace',exe:'git',args:['diff','--check'],cwd:root}
];
const runs=[];
for(const job of jobs){
 const startedAt=new Date().toISOString();
 const result=await new Promise(resolve=>{
  const c=spawn(job.exe,job.args,{cwd:job.cwd,env,detached:true,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',timedOut=false;
  c.stdout.on('data',x=>{stdout=(stdout+x).slice(-2*1024*1024);});
  c.stderr.on('data',x=>{stderr=(stderr+x).slice(-2*1024*1024);});
  const timer=setTimeout(()=>{timedOut=true;try{process.kill(-c.pid,'SIGKILL');}catch{}},45000);
  c.once('error',error=>{clearTimeout(timer);resolve({exitCode:null,error:error.code,timedOut,stdout,stderr});});
  c.once('close',(exitCode,signal)=>{clearTimeout(timer);resolve({exitCode,signal,timedOut,stdout,stderr});});
 });
 let counters;
 if(job.name==='complete-review-suite'){
  counters={};for(const key of ['tests','pass','fail','cancelled','skipped']){
   const m=result.stdout.match(new RegExp('(?:^|\\n)[^\\n]*?\\b'+key+' (\\d+)(?:\\r?\\n|$)'));counters[key]=m?Number(m[1]):null;
  }
 }
 const row={...job,startedAt,endedAt:new Date().toISOString(),...result,...(counters?{counters}:{}),excludedTestFiles:[]};
 runs.push(row);console.log(JSON.stringify({name:job.name,exitCode:result.exitCode,timedOut:result.timedOut,counters}));
 if(job.name==='filesystem-process-self-test'&&result.exitCode===0){
  try{const data=JSON.parse(result.stdout);const parent=await fs.realpath(os.tmpdir());
   if(path.dirname(data.root)===parent&&path.basename(data.root).startsWith('komlan-agent-self-test-'))await fs.rm(data.root,{recursive:true,force:true});
  }catch{}
 }
}
await fs.rm(state,{recursive:true,force:true});
const docValidation=await validateRoadmap({root});
const report={schemaVersion:1,at:new Date().toISOString(),reviewBase:'bfc12845bcb153559d453494b73cce5b22548e18',
 scope:'bfc1284-derived runtime plus roadmap/evidence tooling; owner WIP remains separately tested, not integrated or installed.',
 coreRuntimeChangedByThisReview:false,liveServiceChanged:false,nodeVersion:process.version,runs,docValidation,
 important:'Existing product test suites can pass while new adversarial probes fail; product findings remain OPEN.'};
await fs.writeFile(path.join(root,'docs/evidence/2026-10-15/review-validation.json'),JSON.stringify(report,null,2)+'\n');
process.exitCode=runs.some(r=>r.exitCode!==0||r.timedOut)||!docValidation.ok?1:0;
