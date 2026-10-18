import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateRoadmap} from '../scripts/check-roadmap.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const load=async p=>JSON.parse(await fs.readFile(path.join(root,p),'utf8'));
const has=(report,code)=>report.errors.some(e=>e.code===code);

test('realigned roadmap preserves all archived requirements, workstreams and evidence',async()=>{
 const r=await validateRoadmap({root});assert.equal(r.ok,true,JSON.stringify(r.errors));
 assert.ok(r.counts.workstreams>=59);assert.ok(r.counts.sourceDocuments>=16);
 assert.ok(r.counts.preservedFragments>=1169);assert.ok(r.counts.findings>=16);
});

test('deleting an original full-stack phase fails the roadmap gate',async()=>{
 const ledger=await load('docs/ROADMAP-STATUS.json');
 ledger.features=ledger.features.filter(x=>x.id!=='FS-5');
 const r=await validateRoadmap({root,overrides:{ledger}});
 assert.equal(r.ok,false);assert.equal(has(r,'ORIGINAL_WORKSTREAM_LOST'),true);
});

test('dropping a retained source requirement fails traceability',async()=>{
 const trace=await load('docs/ROADMAP-TRACEABILITY.json');trace.fragments.splice(0,1);
 const r=await validateRoadmap({root,overrides:{trace}});
 assert.equal(r.ok,false);assert.equal(has(r,'FRAGMENT_COVERAGE'),true);
});

test('unsupported installed or completed claims are rejected',async()=>{
 const ledger=await load('docs/ROADMAP-STATUS.json');
 const f=ledger.features.find(x=>x.id==='AUTH-01');f.releaseState='DONE';f.newIntegratedDeployment='INSTALLED';
 const r=await validateRoadmap({root,overrides:{ledger}});
 assert.equal(has(r,'UNSUPPORTED_DONE_CLAIM'),true);assert.equal(has(r,'UNSUPPORTED_LIVE_CLAIM'),true);
});

test('new functionality cannot bypass the scope-change register',async()=>{
 const scope=await load('docs/SCOPE-CHANGE-REGISTER.json');scope.changes=[];
 const r=await validateRoadmap({root,overrides:{scope}});
 assert.equal(has(r,'NEW_SCOPE_UNREGISTERED'),true);
});

test('a finding cannot be closed merely because a report exists',async()=>{
 const findings=await load('docs/FOUNDATION-FINDINGS.json');findings.findings[0].closure='FIXED';
 const r=await validateRoadmap({root,overrides:{findings}});
 assert.equal(has(r,'FINDING_FALSE_CLOSURE'),true);
});

test('personal low-friction and no-timeout decisions cannot silently change',async()=>{
 const ledger=await load('docs/ROADMAP-STATUS.json');
 ledger.invariants.noRoutineCommercialApprovalMatrix=false;
 ledger.invariants.persistentOwnerNoMandatoryTimeout=false;
 const r=await validateRoadmap({root,overrides:{ledger}});
 assert.equal(r.errors.filter(x=>x.code==='PRODUCT_INVARIANT_CHANGED').length,2);
});

test('displacing older work requires explicit decision evidence',async()=>{
 const scope=await load('docs/SCOPE-CHANGE-REGISTER.json');scope.changes[0].displaces=['FS-5'];
 const r=await validateRoadmap({root,overrides:{scope}});
 assert.equal(has(r,'SILENT_SCOPE_DISPLACEMENT'),true);
});

test('missing evidence cannot substantiate a completed feature',async()=>{
 const ledger=await load('docs/ROADMAP-STATUS.json');ledger.features[0].evidence.push('docs/evidence/nonexistent-proof.json');
 const r=await validateRoadmap({root,overrides:{ledger}});
 assert.equal(has(r,'MISSING_EVIDENCE'),true);
});

test('a tool missing from the documented inventory fails capability tracking',async()=>{
 const capabilities=await load('docs/CAPABILITY-REGISTRY.json');capabilities.mcpTools.pop();
 const r=await validateRoadmap({root,overrides:{capabilities}});
 assert.equal(has(r,'CAPABILITY_REGISTRY_DRIFT'),true);
});

test('a deterministic workflow must have a roadmap owner',async()=>{
 const capabilities=await load('docs/CAPABILITY-REGISTRY.json');capabilities.deterministicWorkflows[0].workstreams=[];
 const r=await validateRoadmap({root,overrides:{capabilities}});
 assert.equal(has(r,'UNDOCUMENTED_CAPABILITY'),true);
});
