import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMeshRecoveryConfig,overrideMeshRecoveryNode} from '../src/mesh-recovery.mjs';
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
