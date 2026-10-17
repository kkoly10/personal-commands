import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import {Pool} from 'pg';
const base='http://127.0.0.1:61930';
const pool=new Pool({host:'/tmp/pc-g2-pg-20261017-a1',user:os.userInfo().username,database:'postgres',max:2});
const checks=[];
let failure=null;
async function request(method,body){const r=await fetch(base+'/api/tasks',{method,headers:{'content-type':'application/json'},...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});return {status:r.status,allow:r.headers.get('allow'),mode:r.headers.get('x-personal-commands-qa'),value:await r.json()};}
try{
 assert.equal((await pool.query("select current_setting('listen_addresses') as listen")).rows[0].listen,'');
 assert.equal((await request('GET')).mode,'local-postgres-unix-socket');
 for(const method of ['POST','PATCH'])assert.equal((await request(method,'null')).status,422);
 for(const id of ['------------------------------------',['00000000-0000-4000-8000-000000000001'],{toString:null}])assert.equal((await request('PATCH',{id,done:true})).status,422);checks.push('invalid shapes/UUID refused');
 const unsupported=await request('DELETE','bad JSON');assert.equal(unsupported.status,405);assert.equal(unsupported.allow,'GET, POST, PATCH');checks.push('method contract');
 assert.equal((await request('POST','bad JSON')).status,400);
 assert.equal((await request('POST',{title:'x'.repeat(9000),operationKey:'qa-http-b1-big'})).status,413);checks.push('malformed/oversized body');
 const body={title:"QA Cotonou 🌍 '); drop schema public cascade; --",operationKey:'qa-http-b1-bind'};
 const first=await request('POST',body);assert.equal(first.status,201);assert.equal(first.value.title,body.title);checks.push('actual pg bound parameter preserved');
 const replay=await request('POST',body);assert.equal(replay.status,200);assert.equal(replay.value.id,first.value.id);
 assert.equal((await request('POST',{...body,title:'changed'})).status,409);checks.push('idempotent replay/mismatch');
 const concurrent=await Promise.all(Array.from({length:8},()=>request('POST',{title:'QA concurrent replay',operationKey:'qa-http-b1-concurrent'})));
 assert.equal(concurrent.filter(r=>r.status===201).length,1);assert.equal(concurrent.filter(r=>r.status===200).length,7);assert.equal(new Set(concurrent.map(r=>r.value.id)).size,1);checks.push('8 concurrent retries create one row');
 const updated=await request('PATCH',{id:first.value.id,done:true});assert.equal(updated.status,200);assert.equal(updated.value.done,true);
 assert.equal((await request('PATCH',{id:'00000000-0000-4000-8000-000000000000',done:true})).status,404);checks.push('update and missing row');
 await fetch(base+'/__qa/control',{method:'POST',body:JSON.stringify({dropNextPostReply:true})});
 const lost={title:'QA committed reply lost',operationKey:'qa-http-b1-lost'};
 await assert.rejects(request('POST',lost));const recovered=await request('POST',lost);assert.equal(recovered.status,200);checks.push('lost response after real commit recovers');
 const rows=(await pool.query("select operation_key,count(*)::int as n from pc_g2_qa_20261017.tasks where operation_key like 'qa-http-b1-%' group by operation_key order by operation_key")).rows;
 assert.equal(rows.length,3);assert.ok(rows.every(r=>r.n===1));checks.push('independent SQL counts');
}catch(error){failure=error.code??error.name;throw error;}finally{
 await pool.query("delete from pc_g2_qa_20261017.tasks where operation_key like 'qa-http-b1-%'");
 const remaining=Number((await pool.query('select count(*) from pc_g2_qa_20261017.tasks')).rows[0].count);
 await pool.end();
 const evidence={at:new Date().toISOString(),ok:failure===null,failure,mode:'LOCAL_POSTGRES_HTTP_NOT_HOSTED_SUPABASE',checks,remainingQaRows:remaining};
 await fs.writeFile(os.homedir()+'/Documents/PC-QA-Continuation-20261017-b1/local-http-acceptance.json',JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}
