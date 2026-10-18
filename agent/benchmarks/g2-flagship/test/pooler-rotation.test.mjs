import test from 'node:test';import assert from 'node:assert/strict';
import {connectAfterRotation} from './pooler-rotation.mjs';
test('post-rotation auth failure retries with fresh pools, bounded delay and one unchanged credential',async()=>{
 let created=0,ended=0;const delays=[],attempts=[],credential={opaque:true},seen=[];
 const result=await connectAfterRotation(()=>{seen.push(credential);const n=++created;return {async connect(){if(n<3)throw Object.assign(Error(),{code:'28P01'});return {connected:true}},async end(){ended++}}},{delay:async ms=>delays.push(ms),onAttempt:a=>attempts.push(a)});
 assert.equal(result.client.connected,true);assert.equal(created,3);assert.equal(ended,2);assert.deepEqual(delays,[15000,15000]);assert.ok(seen.every(c=>c===credential));assert.equal(attempts.at(-1).ok,true);
});
test('TLS failures and other errors are never treated as a password cache delay',async()=>{
 for(const code of ['SELF_SIGNED_CERT_IN_CHAIN','ERR_TLS_CERT_ALTNAME_INVALID','ENETUNREACH','42501']){
  let count=0;await assert.rejects(connectAfterRotation(()=>({async connect(){count++;throw Object.assign(Error(),{code})},async end(){}}),{delay:async()=>assert.fail('unexpected retry')}),e=>e.code===code);assert.equal(count,1);
 }
});
test('persistent auth failure stops after exactly three attempts',async()=>{
 let attempts=0,closed=0;await assert.rejects(connectAfterRotation(()=>({async connect(){attempts++;throw Object.assign(Error(),{code:'28P01'})},async end(){closed++}}),{delay:async()=>{}}),e=>e.code==='28P01');assert.equal(attempts,3);assert.equal(closed,3);
});
