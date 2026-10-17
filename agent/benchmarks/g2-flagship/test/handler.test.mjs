import test from 'node:test';import assert from 'node:assert/strict';import {Readable} from 'node:stream';
import {createHandler,verifiedConnection,poolOptions} from '../api/tasks.mjs';
import {X509Certificate} from 'node:crypto';
async function invoke(handler,method,body){let value;const req=Readable.from(body===undefined?[]:[typeof body==='string'?body:JSON.stringify(body)]);req.method=method;const res={statusCode:0,setHeader(){},end(text){value=JSON.parse(text);}};await handler(req,res);return {status:res.statusCode,value};}
test('wrong project connection refuses before contacting PostgreSQL',()=>{assert.throws(()=>verifiedConnection('postgresql://qa:fake@wrong.invalid:6543/postgres'),/TARGET_MISMATCH/);});
test('connection URL cannot override the explicit verified TLS policy',()=>{
 const base='postgresql://pc_g2_qa_20261017.gotyqamdmjxadntkvhkk:fake@aws-1-us-east-1.pooler.supabase.com:6543/postgres';
 assert.equal(verifiedConnection(base),base);
 for(const suffix of ['?sslmode=no-verify','?sslmode=disable','?ssl=false','?sslrootcert=/tmp/untrusted','#ignored'])assert.throws(()=>verifiedConnection(base+suffix),/TARGET_MISMATCH/);
 const opts=poolOptions(base);assert.equal(opts.ssl.rejectUnauthorized,true);assert.equal(opts.ssl.checkServerIdentity,undefined);
 const ca=new X509Certificate(opts.ssl.ca);assert.equal(ca.ca,true);
 assert.equal(ca.fingerprint256,'80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA');
 assert.ok(new Date(ca.validTo)>new Date('2026-10-17'));assert.equal(opts.query_timeout,10000);
});
test('invalid task and malformed JSON never touch the database',async()=>{let calls=0;const h=createHandler({db:()=>{calls++;throw Error('unexpected')}});assert.equal((await invoke(h,'POST',{title:' ',operationKey:'test-case-01'})).status,422);assert.equal((await invoke(h,'POST','bad JSON')).status,400);assert.equal(calls,0);});
test('SQL stays in the QA schema and user text remains a bound parameter',async()=>{let seen;const h=createHandler({db:()=>({query:async(sql,args)=>{seen={sql,args};return {rows:[{id:'qa',title:args[0],done:false}]};}})});const title="'; drop schema public cascade; --";assert.equal((await invoke(h,'POST',{title,operationKey:'test-case-02'})).status,201);assert.ok(seen.sql.includes('pc_g2_qa_20261017.tasks'));assert.ok(!seen.sql.includes(title));assert.equal(seen.args[0],title);});
test('idempotent replay verifies the original payload and refuses mismatches',async()=>{const h=createHandler({db:()=>({query:async sql=>({rows:sql.startsWith('insert')?[]:[{id:'qa',title:'original',done:false}]})})});assert.equal((await invoke(h,'POST',{title:'original',operationKey:'test-case-03'})).status,200);assert.equal((await invoke(h,'POST',{title:'changed',operationKey:'test-case-03'})).status,409);});
test('database errors never expose connection or driver data',async()=>{const h=createHandler({db:()=>{throw Error('private driver detail')}});const r=await invoke(h,'GET');assert.equal(r.status,503);assert.deepEqual(r.value,{error:'QA_DATABASE_UNAVAILABLE'});});
test('null and non-object JSON payloads return validation errors without database access',async()=>{
 let calls=0;const h=createHandler({db:()=>{calls++;throw Error('unexpected')}});
 for(const method of ['POST','PATCH'])for(const value of ['null','[]','true','42','"text"']){
  const r=await invoke(h,method,value);assert.equal(r.status,422);
  assert.equal(r.value.error,method==='POST'?'INVALID_TASK':'INVALID_UPDATE');
 }
 assert.equal(calls,0);
});
test('UUID validation requires canonical groups before database access',async()=>{
 let calls=0;const h=createHandler({db:()=>{calls++;throw Error('unexpected')}});
 for(const id of ['------------------------------------','a'.repeat(36),'00000000-0000-0000-0000-00000000000z',['00000000-0000-4000-8000-000000000001'],{toString:null},42,true])
  assert.equal((await invoke(h,'PATCH',{id,done:true})).status,422);
 assert.equal(calls,0);
});
test('unsupported methods return 405 before parsing an invalid request body',async()=>{
 const h=createHandler({db:()=>{throw Error('unexpected')}});
 for(const method of ['DELETE','PUT','HEAD'])assert.equal((await invoke(h,method,'bad JSON')).status,405);
});
test('streamed and platform-preparsed oversized payloads are bounded consistently',async()=>{
 const h=createHandler({db:()=>{throw Error('unexpected')}});
 assert.equal((await invoke(h,'POST',JSON.stringify({title:'x'.repeat(9000),operationKey:'oversized-01'}))).status,413);
 let status,payload;const req=Readable.from([]);req.method='POST';req.body={title:'x'.repeat(9000),operationKey:'oversized-02'};
 await h(req,{set statusCode(v){status=v},setHeader(){},end(v){payload=JSON.parse(v)}});
 assert.equal(status,413);assert.deepEqual(payload,{error:'BODY_TOO_LARGE'});
});
test('UTF-8 split across request chunks preserves the exact Unicode task',async()=>{
 const title='Cotonou 🌍 — QA';const bytes=Buffer.from(JSON.stringify({title,operationKey:'split-utf8-case'}));const split=bytes.indexOf(Buffer.from('🌍'))+1;
 const req=Readable.from([bytes.subarray(0,split),bytes.subarray(split,split+1),bytes.subarray(split+1)]);req.method='POST';let result;
 const h=createHandler({db:()=>({query:async(sql,args)=>({rows:[{id:'qa',title:args[0],done:false}]})})});
 await h(req,{setHeader(){},end(text){result=JSON.parse(text)}});assert.equal(result.title,title);
});
test('platform body getter errors preserve 400/413 without exposing parser data',async()=>{
 let calls=0;const h=createHandler({db:()=>{calls++;throw Error('unexpected')}});
 for(const statusCode of [400,413]){
  const req=Readable.from([]);req.method='POST';Object.defineProperty(req,'body',{get(){throw Object.assign(Error('untrusted parser detail'),{statusCode})}});
  let status,value;await h(req,{set statusCode(v){status=v},setHeader(){},end(v){value=JSON.parse(v)}});
  assert.equal(status,statusCode);assert.deepEqual(value,{error:statusCode===400?'INVALID_JSON':'BODY_TOO_LARGE'});
 }
 assert.equal(calls,0);
});
test('a database error with a 400 status is still a generic backend failure',async()=>{
 const h=createHandler({db:()=>{throw Object.assign(Error('private database detail'),{statusCode:400})}});
 const r=await invoke(h,'GET');assert.equal(r.status,503);assert.deepEqual(r.value,{error:'QA_DATABASE_UNAVAILABLE'});
});
