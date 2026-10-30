import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMeshRecoveryConfig,overrideMeshRecoveryNode} from '../src/mesh-recovery.mjs';
import {reconciledRemoteControlConfig,parseRemoteControlConfig,remoteControlStatus,verifiedRemoteFrameUrl} from '../src/remote-control.mjs';
const a='168acccf-016e-492c-8543-26b8b33c7049',b='cdd440c8-12f0-4ef0-9dfe-f021f012c8cf';
const groupId='mesh//'+'G'.repeat(64),nodeA='node//'+'A'.repeat(64),nodeB='node//'+'B'.repeat(64),nodeC='node//'+'C'.repeat(64);
const source=()=>parseMeshRecoveryConfig(JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,
 devices:{[a]:{nodeId:nodeA,stateDir:'C:\\Users\\Komlan\\.personal-commands-device\\runtime',expectedUser:'DESKTOP-MROET3A\\Komlan'},[b]:{nodeId:nodeB}},disabledDevices:[b]}));
const override={version:1,groupId,deviceId:a,nodeId:nodeC};
test('exact one-device owner-configured node move preserves all pins, local state metadata, disabled list',()=>{
 const initial=source(),updated=overrideMeshRecoveryNode(initial,JSON.stringify(override));
 assert.notEqual(updated,initial);assert.equal(updated.devices[a].nodeId,nodeC);assert.deepEqual(updated.devices[b],initial.devices[b]);
 assert.deepEqual(updated.disabledDevices,[b]);assert.equal(updated.devices[a].expectedUser,initial.devices[a].expectedUser);
 assert.equal(updated.origin,initial.origin);assert.equal(updated.groupId,groupId);
 assert.deepEqual(overrideMeshRecoveryNode(initial,undefined),initial);
 assert.deepEqual(overrideMeshRecoveryNode(updated,JSON.stringify(override)),updated);
});
test('override rejects tampered group, target, node reuse, extra flags, disabled removal or noncanonical identity',()=>{
 const candidates=[{...override,groupId:'mesh//'+'Z'.repeat(64)},
 {...override,deviceId:'00000000-0000-0000-0000-000000000000'},
 {...override,deviceId:b},
 {...override,nodeId:nodeB},
 {...override,nodeId:'node//short'},
 {...override,origin:'https://attacker.test'},
 {...override,disabledDevices:[]},
 {...override,version:2},
 {...override,nodeId:'node//'+'C'.repeat(63)+'?'},[],null,'corrupted',{}];
 for(const value of candidates)assert.throws(()=>overrideMeshRecoveryNode(source(),JSON.stringify(value)),{code:'MESH_CONFIG_INVALID'});
 assert.throws(()=>overrideMeshRecoveryNode(null,JSON.stringify(override)),{code:'MESH_CONFIG_INVALID'});
});
test('validated one-device Mesh move updates only the matching PWA portal node and frame target',()=>{
 const remote=JSON.stringify({provider:'meshcentral',origin:'https://remote.example',devices:{[a]:Buffer.from('A'.repeat(64),'base64').toString('hex'),[b]:nodeB},embed:true});
 const aligned=reconciledRemoteControlConfig(remote,JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,
  devices:{[a]:{nodeId:nodeA},[b]:{nodeId:nodeB}}}),JSON.stringify(override));
 const parsed=parseRemoteControlConfig(aligned);
 assert.equal(parsed.devices[a],nodeC);
 assert.equal(parsed.devices[b],nodeB);
 assert.equal(parsed.embed,true);
 const handoff=remoteControlStatus({id:a,status:'offline'},parsed);
 assert.equal(new URL(handoff.url).searchParams.get('gotonode'),nodeC.slice(6));
 const now=1_000_000;
 const newFrame=`https://remote.example/?gotonode=${nodeC.slice(6)}&viewmode=11&hide=31&login=Abcdefgh12345678safe`;
 const oldFrame=newFrame.replace(nodeC.slice(6),nodeA.slice(6));
 assert.equal(verifiedRemoteFrameUrl({id:a},parsed,{url:newFrame,expiresAt:now+10_000},now),newFrame);
 assert.throws(()=>verifiedRemoteFrameUrl({id:a},parsed,{url:oldFrame,expiresAt:now+10_000},now),/REMOTE_FRAME_UNAVAILABLE/);
});
test('PWA mapping keeps its original handoff on different origin, old node, absent pin or new-node collision',()=>{
 const mesh=JSON.stringify({provider:'meshcentral',origin:'https://remote.example',groupId,devices:{[a]:{nodeId:nodeA},[b]:{nodeId:nodeB}}});
 const moved=JSON.stringify(override);
 const changed=(origin,devices)=>JSON.stringify({provider:'meshcentral',origin,devices});
 for(const remote of [changed('https://other.example',{[a]:nodeA}),changed('https://remote.example',{[a]:nodeB}),
  changed('https://remote.example',{[b]:nodeB}),changed('https://remote.example',{[a]:nodeA,[b]:nodeC})])
  assert.equal(reconciledRemoteControlConfig(remote,mesh,moved),remote);
 const original=changed('https://remote.example',{[a]:nodeA});
 assert.equal(reconciledRemoteControlConfig(original,mesh,undefined),original);
 assert.equal(reconciledRemoteControlConfig(original,undefined,moved),original);
 assert.equal(reconciledRemoteControlConfig(original,mesh,JSON.stringify({...override,deviceId:'00000000-0000-0000-0000-000000000000'})),original);
 assert.equal(reconciledRemoteControlConfig(original,'{broken',moved),original);
 assert.equal(reconciledRemoteControlConfig(original,mesh,'{broken'),original);
});
