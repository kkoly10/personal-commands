import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {ConnectionStore} from '../src/store.mjs';

async function fixture(t,list){
 const env={PC_DB_TRANSPORT:'synthetic-transport',PC_OWNER_TOKEN:'synthetic-owner',PC_SUPABASE_URL:'https://fixture.invalid',PC_SUPABASE_KEY:'synthetic-key'};
 const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>{for(const [k,v]of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 let reads=0;t.mock.method(ConnectionStore.prototype,'list',async()=>{reads++;return list();});
 const {default:handler}=await import('../api/index.mjs?fixture='+randomUUID());
 const server=http.createServer((req,res)=>handler(req,res));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const get=async(path,auth=true)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+path,{headers:auth?{authorization:'Bearer synthetic-owner'}:{}});return {status:r.status,body:await r.json(),cache:r.headers.get('cache-control')};};
 return {get,reads:()=>reads};
}

test('public health explicitly reports liveness only and performs no database query',async t=>{
 const f=await fixture(t,()=>{throw Error('MUST_NOT_QUERY');}),r=await f.get('/health',false);
 assert.equal(r.status,200);assert.equal(r.body.liveness,'alive');assert.equal(r.body.readiness,'not_checked');assert.equal(f.reads(),0);
});
test('authenticated readiness checks the database without returning device metadata',async t=>{
 const f=await fixture(t,()=>[{id:randomUUID(),token:'PRIVATE_DEVICE_METADATA'}]),r=await f.get('/ready');
 assert.equal(r.status,200);assert.equal(r.body.ready,true);assert.equal(r.body.database,'available');assert.equal(f.reads(),1);assert.equal(r.cache,'no-store');assert(!JSON.stringify(r.body).includes('PRIVATE_DEVICE_METADATA'));
});
test('database outage is unavailable readiness, never healthy or raw exception data',async t=>{
 const f=await fixture(t,()=>{throw Object.assign(Error('PRIVATE_BACKEND_DETAIL'),{code:'CONNECTION_DATABASE_TIMEOUT'});}),r=await f.get('/ready');
 assert.equal(r.status,503);assert.equal(r.body.ready,false);assert.equal(r.body.database,'unavailable');assert.equal(r.body.error.code,'CONNECTION_DATABASE_TIMEOUT');assert.equal(f.reads(),1);assert(!JSON.stringify(r.body).includes('PRIVATE_BACKEND_DETAIL'));
});
test('readiness uses existing owner authentication and unauthenticated calls perform zero queries',async t=>{
 const f=await fixture(t,()=>[]),r=await f.get('/ready',false);assert.equal(r.status,401);assert.equal(f.reads(),0);
});

test('malformed successful data cannot falsely certify database readiness',async t=>{
 const f=await fixture(t,()=>({selfReported:'healthy'})),r=await f.get('/ready');assert.equal(r.status,503);assert.equal(r.body.ready,false);
});
test('persistence readiness makes no device reachability claim, including an empty device set',async t=>{
 const f=await fixture(t,()=>[]),r=await f.get('/ready');assert.equal(r.status,200);assert.equal(r.body.deviceReachability,'not_probed');
});
