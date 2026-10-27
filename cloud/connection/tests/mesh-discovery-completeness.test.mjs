import test from 'node:test';
import assert from 'node:assert/strict';
import {MeshRpcTransport,createMeshRpcService} from '../src/mesh-recovery-rpc.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const groupId='mesh//'+'B'.repeat(64);
const nodes=['A','C','D'].map(x=>'node//'+x.repeat(64));
function fixture(outcomes) {
 const transport=new MeshRpcTransport({origin:'https://fixture.invalid',username:'fixture',password:'fixture-only'});
 transport.listNodes=async()=>nodes.map(nodeId=>({nodeId,online:true}));
 transport.probeNode=async nodeId=>{const value=outcomes[nodes.indexOf(nodeId)];if(value==='error')throw Object.assign(Error('fixture'),{code:'MESH_LOCATE_UNAVAILABLE'});return value;};
 let effects=0;
 transport.call=async()=>{effects++;return {version:1,deviceId,requestId:'mesh-completeness-fixture',effectOutcome:'completed',result:{ok:true}};};
 const service=createMeshRpcService({config:{origin:'https://fixture.invalid',groupId,devices:{}},transport,master:'f'.repeat(64)});
 return {service,effects:()=>effects};
}
const request={deviceId,requestId:'mesh-completeness-fixture',principal:'1'.repeat(64),tool:'system.info',args:{}};
test('one valid identity plus an inconclusive online candidate cannot authorize dispatch',async()=>{
 for(const outcomes of [[true,'error',false],['error',false,true],[false,true,'error']]){
  const f=fixture(outcomes);
  await assert.rejects(f.service.call(request),{code:'MESH_DISCOVERY_UNAVAILABLE'});
  assert.equal(f.effects(),0);
 }
});
test('complete unique discovery still dispatches once',async()=>{
 const f=fixture([false,true,false]);assert.equal((await f.service.call(request)).effectOutcome,'completed');assert.equal(f.effects(),1);
});
test('duplicate authenticated identities take precedence over availability and never dispatch',async()=>{
 const f=fixture([true,true,'error']);await assert.rejects(f.service.call(request),{code:'MESH_DEVICE_AMBIGUOUS'});assert.equal(f.effects(),0);
});
