import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {validateRoadmap} from '../scripts/check-roadmap.mjs';
const load=async()=>JSON.parse(await fs.readFile(new URL('../../docs/ARCHITECTURE-ROADMAP-FIT.json',import.meta.url),'utf8'));
test('all roadmap workstreams have architectural dependency coverage',async()=>{
 const result=await validateRoadmap();assert.equal(result.ok,true,JSON.stringify(result.errors));
 const map=await load();assert.equal(map.dependencies.length,result.counts.workstreams);
});
test('missing architectural ownership cannot silently pass roadmap validation',async()=>{
 const architecture=await load();architecture.dependencies.pop();
 const r=await validateRoadmap({overrides:{architecture}});
 assert.ok(r.errors.some(e=>e.code==='MISSING_ARCHITECTURE_MAPPING'));
});
test('unimplemented or misspelled contract identities cannot enter the map unnoticed',async()=>{
 const architecture=await load();architecture.dependencies[0].contracts.push('C-not-defined');
 const r=await validateRoadmap({overrides:{architecture}});
 assert.ok(r.errors.some(e=>e.code==='UNKNOWN_ARCHITECTURE_CONTRACT'));
});
