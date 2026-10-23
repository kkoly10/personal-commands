import test from 'node:test';import assert from 'node:assert/strict';import {publicOutput} from '../src/output-boundary.mjs';
test('native password-control flags keep their boolean type across the public output boundary',()=>{
 const r=publicOutput({elements:[{name:'plain',password:false},{name:'[password control]',password:true}]});assert.equal(r.elements[0].password,false);assert.equal(r.elements[1].password,true);
});
test('preserving a UI flag never exposes password values, numeric tokens or nested secret containers',()=>{
 for(const password of ['owned-secret-password',123456789,['owned-secret-password'],{value:'owned-secret-password'},null])assert.equal(publicOutput({password}).password,'[REDACTED]');
 const r=publicOutput({token:123456789,secret:true,authorization:false,PASSWORD:true});assert.deepEqual(r,{token:'[REDACTED]',secret:'[REDACTED]',authorization:'[REDACTED]',PASSWORD:'[REDACTED]'});
});
