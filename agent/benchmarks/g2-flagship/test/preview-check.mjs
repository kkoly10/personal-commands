import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
import {previewTarget as t} from './preview-guards.mjs';
if(process.argv[2]!=='--exercise-owned-preview')throw Error('EXPLICIT_PREVIEW_CHECK_REQUIRED');
const root=path.join(os.homedir(),'Documents/PC-QA-Preview-20261017-c1'),staging=path.join(os.homedir(),'Documents/PC-G2-Preview-20261017-b2');
const state=JSON.parse(await fs.readFile(path.join(root,'preview-lifecycle.json'),'utf8')),d=state.deployments[0];
if(!d||d.target!=='preview'||!d.url.startsWith('qc-preview-')||state.createdSchema!==true)throw Error('QA_PREVIEW_NOT_OWNED');
const base='https://'+d.url,checks=[];const outcomes=[];
async function request(route,method='GET',body){
 const args=['curl',route,'--deployment',base,'--scope',t.scope,'--','--silent','--show-error','--max-time','20','--request',method,'--write-out','\n%{http_code}'];
 if(body!==undefined)args.push('--header','Content-Type: application/json','--data-binary','@-');
 const r=await new Promise((resolve,reject)=>{const p=spawn('vercel',args,{cwd:staging,stdio:['pipe','pipe','pipe']});let stdout='',stderr='';p.stdout.on('data',b=>stdout+=b);p.stderr.on('data',b=>stderr+=b);p.on('error',reject);p.on('exit',code=>resolve({code,stdout}));p.stdin.end(body===undefined?'':typeof body==='string'?body:JSON.stringify(body));});
 if(r.code!==0)throw Error('QA_AUTHENTICATED_HTTP_CLIENT_FAILED');const split=r.stdout.lastIndexOf('\n');const status=Number(r.stdout.slice(split+1));let value;
 try{value=JSON.parse(r.stdout.slice(0,split));}catch{value=null;}
 outcomes.push({route,method,status});return {status,value};
}
let failed=null;
try{
 const anonymous=await fetch(base+'/api/tasks',{redirect:'manual',signal:AbortSignal.timeout(15000)});
 assert.ok([401,403,302,307].includes(anonymous.status));checks.push('anonymous request refused by existing deployment protection');
 const initial=await request('/api/tasks');assert.equal(initial.status,200);assert.equal(initial.value.project,t.databaseProject);assert.equal(initial.value.schema,t.schema);assert.equal(initial.value.canarySha256,state.expectedCanarySha256);checks.push('authenticated server runtime contains exact generated canary digest and correct database target');
 assert.equal((await request('/api/tasks','POST','null')).status,422);assert.equal((await request('/api/tasks','PATCH',{id:['00000000-0000-4000-8000-000000000001'],done:true})).status,422);checks.push('invalid types refused');
 assert.equal((await request('/api/tasks','POST','not JSON')).status,400);assert.equal((await request('/api/tasks','POST',{title:'x'.repeat(9000),operationKey:'qa-preview-c1-large'})).status,413);checks.push('malformed and oversized body contract');
 assert.equal((await request('/api/tasks','DELETE')).status,405);checks.push('unsupported method refused');
 const body={title:'QA preview HTTP Unicode 🌍',operationKey:'qa-preview-c1-replay'},created=await request('/api/tasks','POST',body);assert.equal(created.status,201);assert.equal(created.value.title,body.title);
 const replay=await request('/api/tasks','POST',body);assert.equal(replay.status,200);assert.equal(replay.value.id,created.value.id);assert.equal((await request('/api/tasks','POST',{...body,title:'changed payload'})).status,409);checks.push('deployed idempotent replay and mismatched payload conflict');
 const pair=await Promise.all([1,2].map(()=>request('/api/tasks','POST',{title:'QA preview HTTP concurrent',operationKey:'qa-preview-c1-concurrent'})));
 assert.equal(pair.filter(r=>r.status===201).length,1);assert.equal(pair.filter(r=>r.status===200).length,1);assert.equal(pair[0].value.id,pair[1].value.id);checks.push('two actual concurrent authenticated requests create one result');
 const updated=await request('/api/tasks','PATCH',{id:created.value.id,done:true});assert.equal(updated.status,200);assert.equal(updated.value.done,true);checks.push('deployed update persisted');
 assert.equal((await request('/.env.local')).status,404);assert.equal((await request('/.git/config')).status,404);checks.push('private local configuration paths not served');
 const after=await request('/api/tasks');assert.equal(after.value.canarySha256,state.expectedCanarySha256);assert.equal(after.value.tasks.filter(x=>x.title.startsWith('QA preview HTTP')).length,2);checks.push('final authenticated database/runtime readback');
}catch(e){failed=e.code??e.name;process.exitCode=1;}
const result={at:new Date().toISOString(),ok:failed===null,failure:failed,deploymentId:d.id,url:base,checks,outcomes,independentSqlVerificationRequired:true,credentialsReturned:false};
await fs.writeFile(path.join(root,'preview-http-acceptance.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result));
