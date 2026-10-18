// Explicit synthetic HTTP acceptance; no credential reads or business tables.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import http from 'node:http';
const base='http://127.0.0.1:61927',prefix='qa-hosted-b2-';
const checks=[];
async function request(method,body){
 const r=await fetch(base+'/api/tasks',{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)}),signal:AbortSignal.timeout(12000)});
 return {status:r.status,allow:r.headers.get('allow'),value:await r.json()};
}
let failure=null;
try{
 const before=await request('GET');assert.equal(before.status,200);assert.equal(before.value.project,'gotyqamdmjxadntkvhkk');assert.equal(before.value.schema,'pc_g2_qa_20261017');
 assert.ok(!before.value.tasks.some(t=>t.title.startsWith('QA hosted HTTP')),'own fixtures must be unused');checks.push('exact hosted app identity');
 for(const method of ['POST','PATCH'])for(const body of ['null','[]','true'])assert.equal((await request(method,body)).status,422);
 for(const id of ['------------------------------------',['00000000-0000-4000-8000-000000000001'],{}])assert.equal((await request('PATCH',{id,done:true})).status,422);checks.push('invalid body and UUID types refused');
 assert.equal((await request('POST','not json')).status,400);assert.equal((await request('POST',{title:'x'.repeat(9000),operationKey:prefix+'big'})).status,413);checks.push('malformed and oversized inputs');
 const unsupported=await request('DELETE','not json');assert.equal(unsupported.status,405);assert.equal(unsupported.allow,'GET, POST, PATCH');checks.push('method contract');
 const body={title:"QA hosted HTTP — Cotonou 🌍 '); drop schema public cascade; --",operationKey:prefix+'bound'};
 const created=await request('POST',body);assert.equal(created.status,201);assert.equal(created.value.title,body.title);
 const replay=await request('POST',body);assert.equal(replay.status,200);assert.equal(replay.value.id,created.value.id);
 assert.equal((await request('POST',{...body,title:'changed payload'})).status,409);checks.push('literal SQL-like title and idempotent replay/conflict');
 const concurrent=await Promise.all(Array.from({length:8},()=>request('POST',{title:'QA hosted HTTP concurrent',operationKey:prefix+'concurrent'})));
 assert.equal(concurrent.filter(r=>r.status===201).length,1);assert.equal(concurrent.filter(r=>r.status===200).length,7);assert.equal(new Set(concurrent.map(r=>r.value.id)).size,1);checks.push('8 concurrent attempts create exactly one logical result');
 assert.equal((await request('PATCH',{id:created.value.id,done:true})).value.done,true);
 assert.equal((await request('PATCH',{id:'00000000-0000-4000-8000-000000000000',done:true})).status,404);checks.push('update and missing row');
 const title='QA hosted HTTP split 🌍 — Cotonou',bytes=Buffer.from(JSON.stringify({title,operationKey:prefix+'utf8'})),split=bytes.indexOf(Buffer.from('🌍'))+1;
 const streamed=await new Promise((resolve,reject)=>{
  const req=http.request(base+'/api/tasks',{method:'POST',headers:{'content-type':'application/json'}},res=>{const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>resolve({status:res.statusCode,value:JSON.parse(Buffer.concat(chunks).toString())}));});
  req.on('error',reject);req.setTimeout(12000,()=>req.destroy(Error('QA_HTTP_TIMEOUT')));
  req.write(bytes.subarray(0,split));setTimeout(()=>req.end(bytes.subarray(split)),30);
 });
 assert.equal(streamed.status,201);assert.equal(streamed.value.title,title);checks.push('split UTF-8 through actual chunked HTTP');
 const after=await request('GET');assert.equal(after.value.tasks.filter(t=>t.title.startsWith('QA hosted HTTP')).length,3);checks.push('HTTP state readback');
}catch(error){failure=error.code??error.name;process.exitCode=1;}
const record={at:new Date().toISOString(),ok:failure===null,failure,base,project:'gotyqamdmjxadntkvhkk',schema:'pc_g2_qa_20261017',checks,independentSqlVerificationRequired:true,cleanupRequired:true};
await fs.writeFile(os.homedir()+'/Documents/PC-QA-Continuation-20261017-b2/hosted-http-acceptance.json',JSON.stringify(record,null,2)+'\n',{mode:0o600});
console.log(JSON.stringify(record));
