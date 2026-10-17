import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {buildTasks,taskProgram} from '../benchmarks/g2-task-catalog.mjs';

test('G2 catalog counts distinct task requests rather than tool calls or substeps',()=>{
 const tasks=buildTasks('/tmp/pc-catalog-only',{repo:'/tmp/pc-candidate'});
 assert.equal(tasks.length,100);
 assert.equal(new Set(tasks.map(t=>t.id)).size,100);
 assert.equal(new Set(tasks.map(t=>t.prompt)).size,100);
 assert.equal(tasks.filter(t=>t.category==='browser-workflow').length,8);
 for(const t of tasks){assert.match(t.root,/^\/tmp\/pc-catalog-only\/G2-\d{3}$/);assert.ok(t.prompt.length>35);assert.notEqual(t.expected,undefined);}
});
test('every task program is syntactically runnable before any live benchmark operation',()=>{
 for(const t of buildTasks('/tmp/pc-catalog-only',{repo:'/tmp/pc-candidate'}).filter(t=>t.body)){
  assert.doesNotThrow(()=>execFileSync(process.execPath,['--check','--input-type=module'],{input:taskProgram(t),stdio:['pipe','pipe','pipe']}),t.id);
 }
});
test('catalog creation performs no live operation and does not depend on owner state paths',()=>{
 const tasks=buildTasks('/tmp/disposable-benchmark',{repo:'/tmp/disposable-source'});
 for(const t of tasks){const source=t.body??t.expression;assert.ok(!source.includes('.komlan-agent'));assert.ok(!source.includes('KILL_SWITCH'));}
});
