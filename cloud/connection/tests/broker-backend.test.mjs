import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ConnectionStore} from '../src/store.mjs';
import {connectionBackendOptions} from '../src/backend-config.mjs';
const brokerOrigin='https://broker.example.test';
const brokerToken='t'.repeat(43);
const deviceId='11111111-1111-4111-8111-111111111111';
const requestId='22222222-2222-4222-8222-222222222222';
const sha=x=>createHash('sha256').update(x).digest('hex');

test('broker mode does not require Supabase or silently fall back to it',()=>{
 const options=connectionBackendOptions({PC_CONNECTION_BACKEND:'broker',PC_BROKER_URL:brokerOrigin,PC_BROKER_TOKEN:brokerToken});
 assert.deepEqual(options,{broker:{origin:brokerOrigin,token:brokerToken}});
 assert.equal(Object.hasOwn(options,'transport'),false);
 assert.throws(()=>connectionBackendOptions({PC_CONNECTION_BACKEND:'broken'}),{code:'CONNECTION_BACKEND_INVALID'});
 assert.throws(()=>connectionBackendOptions({PC_CONNECTION_BACKEND:'broker',PC_BROKER_URL:'http://broker.example.test',PC_BROKER_TOKEN:brokerToken}),{code:'CONNECTION_BROKER_URL_INVALID'});
 assert.throws(()=>connectionBackendOptions({PC_CONNECTION_BACKEND:'broker',PC_BROKER_URL:'https://broker.example.test/path',PC_BROKER_TOKEN:brokerToken}),{code:'CONNECTION_BROKER_URL_INVALID'});
 assert.throws(()=>connectionBackendOptions({PC_CONNECTION_BACKEND:'broker',PC_BROKER_URL:brokerOrigin,PC_BROKER_TOKEN:'short'}),{code:'CONNECTION_NOT_CONFIGURED'});
});

test('legacy Supabase configuration remains the default',()=>{
 const options=connectionBackendOptions({PC_SUPABASE_URL:'https://db.example.test',PC_SUPABASE_KEY:'synthetic-key',PC_DB_TRANSPORT:'synthetic-transport'});
 assert.deepEqual(options,{url:'https://db.example.test',key:'synthetic-key',transport:'synthetic-transport'});
});

test('broker calls use only its dedicated server credential and unchanged action payload',async()=>{
 const calls=[];
 const s=new ConnectionStore({broker:{origin:brokerOrigin,token:brokerToken},fetchImpl:async(url,opts)=>{
  calls.push({url,opts});return {ok:true,json:async()=>[{id:deviceId}]};
 }});
 assert.deepEqual(await s.list(),[{id:deviceId}]);
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,brokerOrigin+'/v1/dispatch');
 assert.equal(calls[0].opts.headers.authorization,'Bearer '+brokerToken);
 assert.deepEqual(JSON.parse(calls[0].opts.body),{action:'list',body:{}});
 assert.equal('apikey' in calls[0].opts.headers,false);
 assert.equal(calls[0].opts.body.includes(brokerToken),false);
});

test('broker errors preserve refusals but never leak arbitrary server details',async()=>{
 const s=new ConnectionStore({broker:{origin:brokerOrigin,token:brokerToken},fetchImpl:async()=>({ok:false,json:async()=>({error:{code:'DEVICE_UNKNOWN_OR_REVOKED',message:'confidential detail'}})})});
 await assert.rejects(s.list(),{code:'DEVICE_UNKNOWN_OR_REVOKED'});
 const bad=new ConnectionStore({broker:{origin:brokerOrigin,token:brokerToken},fetchImpl:async()=>({ok:false,json:async()=>({error:{message:'private error'}})})});
 await assert.rejects(bad.list(),e=>e.code==='CONNECTION_BROKER_UNAVAILABLE'&&!e.message.includes('private error'));
});

test('ambiguous broker submissions are not retried and keep their exact receipt identity',async()=>{
 let attempts=0;
 const s=new ConnectionStore({broker:{origin:brokerOrigin,token:brokerToken},fetchImpl:async()=>{attempts++;throw new DOMException('confidential timeout','TimeoutError');}});
 await assert.rejects(s.call({deviceId,requestId,tool:'system.info',args:{},principal:'c'.repeat(64)}),e=>e.code==='CONNECTION_BROKER_TIMEOUT'&&e.requestId===requestId&&e.deviceId===deviceId&&e.effectOutcome==='unknown');
 assert.equal(attempts,1);
});

test('broker wait holds one HTTP request instead of repeated SQL polling and hashes the device token',async()=>{
 const calls=[];
 const s=new ConnectionStore({broker:{origin:brokerOrigin,token:brokerToken},fetchImpl:async(url,opts)=>{
  calls.push({url,opts});return {ok:true,json:async()=>({job:{id:requestId,tool:'system.info'}})};
 }});
 assert.equal((await s.poll(deviceId,'fixture-token','session-A')).id,requestId);
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,brokerOrigin+'/v1/wait');
 assert.deepEqual(JSON.parse(calls[0].opts.body),{deviceId,tokenHash:sha('fixture-token'),session:'session-A'});
 assert.equal(calls[0].opts.body.includes('fixture-token'),false);
});

test('broker wait rejects invalid responses and never retries automatically',async()=>{
 let count=0;
 const s=new ConnectionStore({broker:{origin:brokerOrigin,token:brokerToken},fetchImpl:async()=>{count++;return {ok:true,json:async()=>({})};}});
 await assert.rejects(s.poll(deviceId,'fixture-token','session-A'),{code:'CONNECTION_BROKER_INVALID_RESPONSE'});
 assert.equal(count,1);
 const controller=new AbortController();controller.abort();
 assert.equal(await s.poll(deviceId,'fixture-token','session-A',{signal:controller.signal}),null);
 assert.equal(count,1);
});
