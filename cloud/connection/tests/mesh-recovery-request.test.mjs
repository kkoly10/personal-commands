import test from 'node:test';
import assert from 'node:assert/strict';
import {meshRecoveryBootstrapSession} from '../src/mesh-recovery-key.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const base=`/devices/${deviceId}/recovery-key`;
const pathParam=`path=${deviceId}%2Frecovery-key`;
const call=(method,query='',body=undefined)=>meshRecoveryBootstrapSession({method,url:base+query,deviceId,body});

test('POST gets a device session from one strict JSON body without a URL query requirement',()=>{
 assert.equal(call('POST','',{session:'valid_session_123'}),'valid_session_123');
 assert.equal(call('POST',`?${pathParam}`,{session:'valid_session_123'}),'valid_session_123');
});
test('legacy GET accepts exactly one session and a matched Vercel routing capture',()=>{
 assert.equal(call('GET','?session=valid_session_123'),'valid_session_123');
 assert.equal(call('GET',`?${pathParam}&session=valid_session_123`),'valid_session_123');
 assert.equal(call('GET',`?session=valid_session_123&${pathParam}`),'valid_session_123');
});
test('bootstrap rejects unknown or substituted routing data before accessing credential store',()=>{
 const values=[
  ['POST','?extra=1',{session:'valid_session_123'}],
  ['POST',`?${pathParam}&${pathParam}`,{session:'valid_session_123'}],
  ['POST','?path=other%2Frecovery-key',{session:'valid_session_123'}],
  ['POST','?session=valid_session_123',{session:'valid_session_123'}],
  ['GET','?session=valid_session_123&bad=1'],
  ['GET','?session=valid_session_123&session=other'],
  ['GET',`?${pathParam}`],
  ['GET','?path=other%2Frecovery-key&session=valid_session_123']
 ];
 for(const [method,query,body] of values)assert.throws(()=>call(method,query,body),{code:'MESH_RECOVERY_KEY_REQUEST_INVALID'});
});
test('POST body must be a single-object session, not an array or envelope with additional claims',()=>{
 const values=[null,{},[],{session:'good',deviceId},{session:'good',token:'forged'},'valid_session_123',{session:12},{session:null}];
 for(const body of values)assert.throws(()=>call('POST','',body),{code:'MESH_RECOVERY_KEY_REQUEST_INVALID'});
});
test('other HTTP methods and invalid expected device IDs are rejected',()=>{
 assert.throws(()=>call('PUT','',{session:'valid_session_123'}),{code:'MESH_RECOVERY_KEY_REQUEST_INVALID'});
 assert.throws(()=>meshRecoveryBootstrapSession({method:'POST',url:base,deviceId:'wrong',body:{session:'valid_session_123'}}),{code:'MESH_RECOVERY_KEY_REQUEST_INVALID'});
});
