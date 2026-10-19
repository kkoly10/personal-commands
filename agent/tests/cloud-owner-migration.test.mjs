import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {cloudClientId} from '../src/devices/runtime-worker.mjs';
test('explicit Mac owner migration preserves legacy task and routine ownership without creating a human actor',()=>{
 const owner={token:'synthetic-owner',legacyClientId:'legacy-mcp'},principal=createHash('sha256').update(owner.token).digest('hex');
 assert.equal(cloudClientId(owner,principal),'legacy-mcp');
 assert.equal(cloudClientId({token:owner.token},principal),'hub-'+principal);
 assert.equal(cloudClientId(owner,'a'.repeat(64)),'hub-'+'a'.repeat(64));
});
