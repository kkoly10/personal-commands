/**
 * Standalone, non-authoritative R&D corpus validator, NOT an agent test.
 * Run: node research-development/complete-requests/validate_gold_50.mjs
 * No network, production services or Personal Commands runtime imports.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const files=['gold_50_part_01.json','gold_50_part_02.json'];
const parts=await Promise.all(files.map(async name=>JSON.parse(await fs.readFile(path.join(here,name),'utf8'))));
const cases=parts.flatMap(p=>p.items);
const errors=[],warnings=[],unique=new Set(),domains=new Map(),tiers=new Map();
const check=(condition,why)=>{if(!condition)errors.push(why)};
for(const c of cases){
 check(/^PC-E2E-\d{3}$/.test(c.id),'invalid ID '+c.id);
 check(!unique.has(c.id),'duplicate '+c.id);unique.add(c.id);
 check(typeof c.request==='string'&&c.request.length>=90,'request too short '+c.id);
 check(c.request.trim().endsWith('.'),'not complete request '+c.id);
 check(['C2','C3','C4'].includes(c.tier),'bad tier '+c.id);
 check((c.dependent_operations||[]).length>=3,'not dependent sequence '+c.id);
 check((c.acceptance||[]).length>=4,'not enough full-goal acceptance checks '+c.id);
 check(typeof c.independent_evidence==='string'&&c.independent_evidence.length>=30,'missing verifier '+c.id);
 check(typeof c.fixture_inputs==='string'&&c.fixture_inputs.length>20,'missing input fixtures '+c.id);
 check(typeof c.approval_boundary==='string'&&c.approval_boundary.length>=18,'missing human authority '+c.id);
 check(typeof c.prohibited_effects==='string'&&c.prohibited_effects.length>=18,'missing prohibited effects '+c.id);
 check(typeof c.adversarial_probe==='string'&&c.adversarial_probe.length>=20,'missing adversarial fault '+c.id);
 check(c.evaluation_status==='DESIGNED_NOT_EXECUTED'&&c.agent_result===null,'spurious completion claim '+c.id);
 if(c.dependent_operations.some(s=>typeof s!=='string'||s.length<=7))errors.push('placeholder dependency '+c.id);
 if(c.acceptance.some(s=>typeof s!=='string'||s.length<=12))errors.push('placeholder acceptance '+c.id);
 domains.set(c.primary_domain,(domains.get(c.primary_domain)||0)+1);
 tiers.set(c.tier,(tiers.get(c.tier)||0)+1);
}
check(cases.length===50,'expected 50 different human requests');
check(unique.size===50,'expected 50 unique case IDs');
check(domains.size===10,'expected 10 broad user intention domains');
check([...domains.values()].every(n=>n===5),'expected five complete goals per domain');
check(new Set(cases.map(x=>x.request.toLowerCase().replace(/[^a-z0-9]+/g,''))).size===50,'duplicate user utterance');
check(cases.some(x=>/native Excel PivotTable/.test(x.request)),'native Excel PivotTable end-to-end case absent');
check(cases.some(x=>/Word proposal/.test(x.request)&&/send/.test(x.request)),'DOCX-to-Sent end-to-end case absent');
check(cases.some(x=>x.primary_domain==='full_stack'&&x.tier==='C4'),'long-running full-stack case absent');
check(cases.some(x=>/without sending|without contacting|without buying/i.test(x.request)),'personal no-send/approval cases absent');

const parsedEvidence=cases.every(c=>c.independent_evidence.toLowerCase().match(/(readback|hash|snapshot|log|query|source|checks|assertions|reopen|parser|manifest|inspection|receipt|probe|read)/));
if(!parsedEvidence)warnings.push('Some evidence descriptions may be too generic; manual adversarial oracle review required.');
warnings.push('Structural completeness DOES NOT establish executable oracles, successful agent work, usability, or commercial readiness.');
warnings.push('Dependence is not proved by the existence of step descriptions. Real downstream state-coupling tests remain to be designed.');
const result={suite:'complete human intention corpus structural audit',
method:'read-only validation of authored research specifications',
case_count:cases.length,
domains:Object.fromEntries([...domains].sort(([a],[b])=>a.localeCompare(b))),
tiers:Object.fromEntries([...tiers]),
checks_passed:errors.length===0,
errors,warnings,
execution_status:'CATALOG_ONLY__NO_PERSONAL_COMMANDS_AGENT_TASKS_RUN'};
console.log(JSON.stringify(result,null,2));
if(errors.length)process.exitCode=1;
