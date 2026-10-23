import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
import {replaceExactlyOnce} from '../src/installation/source-overlay.mjs';
test('updater inserts literal code containing replacement metacharacters without corrupting schemas',()=>{
 const source='const definitions=[\n];\n';
 const added="{pattern:'^[a-f0-9]{64}$',literal:\"$& $` $' $$\"},";
 const generated=replaceExactlyOnce(source,'const definitions=[','const definitions=[\n'+added);
 assert.equal(generated,'const definitions=[\n'+added+'\n];\n');
 const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:generated,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
});
test('changed, duplicated or empty updater anchors fail before a candidate is changed',()=>{
 for(const [source,needle] of [['no anchor','ANCHOR'],['ANCHOR ANCHOR','ANCHOR'],['anything','']])assert.throws(()=>replaceExactlyOnce(source,needle,'replacement','EXPECTED_OVERLAY_CHANGED'),{code:'EXPECTED_OVERLAY_CHANGED'});
});
