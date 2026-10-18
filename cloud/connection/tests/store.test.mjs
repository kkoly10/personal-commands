import test from 'node:test';
import assert from 'node:assert/strict';
import {ConnectionStore} from '../src/store.mjs';

test('database transport failures are returned without automatically resubmitting an effect',async()=>{
 let attempts=0;const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>{attempts++;throw Object.assign(Error('network'),{code:'ECONNRESET'});}});
 await assert.rejects(s.rpc('submit',{id:'fixture'}));assert.equal(attempts,1);
});
test('database error responses do not disclose server details',async()=>{
 const s=new ConnectionStore({url:'https://fixture.invalid',key:'fixture',transport:'synthetic',fetchImpl:async()=>({ok:false,json:async()=>({message:'unexpected server detail fixture'})})});
 await assert.rejects(s.list(),{code:'CONNECTION_DATABASE_UNAVAILABLE'});
});
