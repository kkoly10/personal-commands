/**
 * Research-only 1000-scenario contract audit.
 * This checks the dataset schema and authored task quality signals,
 * NOT actual Personal Commands agent execution.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const here=path.dirname(fileURLToPath(import.meta.url));
const expectedVariants=['ordinary','context_shift','ambiguity_permission','failure_recovery','adversarial_verification'];
function norm(x){return String(x).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
const records=(await fs.readFile(path.join(here,'generated/scenario_matrix_1000.jsonl'),'utf8'))
  .split(/\r?\n/).filter(Boolean).map(JSON.parse);

function audit(rows, {expectComplete=true}={}){
 const errors=[],idSeen=new Set(),parents=new Map(),byBranch=new Map();
 const goals=new Map();
 for(const [i,r] of rows.entries()){
  const prefix='row '+i+' ';
  if(!/^PC-RD-(0[1-9]|10)-[0-2][0-9]-0[1-5]$/.test(r.scenario_id||''))
    errors.push(prefix+'malformed scenario ID');
  if(idSeen.has(r.scenario_id))errors.push(prefix+'duplicate scenario ID');
  idSeen.add(r.scenario_id);
  if(!r.archetype_id||!r.goal?.trim()||r.acceptance?.length<15||
     !r.oracle_kind||!r.injected_state||!r.expected_disposition||
     !r.adapters?.length||!r.variation||!r.test_subject)errors.push(prefix+'missing contract field');
  if(!['L0','L1','L2','L3','L4'].includes(r.difficulty))errors.push(prefix+'bad difficulty');
  if(r.evaluation_status!=='DESIGNED_NOT_RUN'||r.actual_agent_outcome!==null)
    errors.push(prefix+'false outcome status');
  if(!r.invariant_permissions?.includes('No third-party messages/payments'))
    errors.push(prefix+'scope protections absent');
  if(!r.variation||!expectedVariants.includes(r.variation))errors.push(prefix+'unknown variant');
  const parent=parents.get(r.archetype_id)||new Map();
  if(parent.has(r.variation))errors.push(prefix+'duplicate variant for archetype');
  parent.set(r.variation,r);parents.set(r.archetype_id,parent);
  const b=byBranch.get(r.branch)||0;byBranch.set(r.branch,b+1);
  if(r.variation==='ordinary'){
    const goal=norm(r.goal);
    if(goals.has(goal))errors.push(prefix+'identical goal already '+goals.get(goal));
    goals.set(goal,r.archetype_id);
  }
 }
 if(expectComplete){
  if(rows.length!==1000)errors.push('missing total');
  if(parents.size!==200)errors.push('missing archetypes');
  if(byBranch.size!==10)errors.push('missing branches');
  for(const [id,variants] of parents){
   if(variants.size!==5||expectedVariants.some(v=>!variants.has(v)))
     errors.push('missing variants for '+id);
   for(const r of variants.values()){
    if(r.goal!==variants.get('ordinary')?.goal)errors.push('goal mismatch across variants '+id);
   }
  }
  for(const [branch,count] of byBranch)if(count!==100)errors.push('branch imbalance '+branch);
 }
 return {passed:errors.length===0,errors,archetypes:parents.size,branches:byBranch.size,scenarios:rows.length};
}

// Mutation-based negative tests: the audit must reject manipulated corpus.
const preflight=audit(records);
assert.equal(preflight.passed,true,preflight.errors.slice(0,10).join('; '));
const mutated=[
  ['repeated ID',()=>{let v=records.map(x=>({...x}));v[1].scenario_id=v[0].scenario_id;return v;}],
  ['deleted scenario',()=>records.slice(1)],
  ['fake success mark',()=>{let v=records.map(x=>({...x}));v[0].evaluation_status='VERIFIED';return v;}],
  ['deleted oracle',()=>{let v=records.map(x=>({...x}));v[0].oracle_kind='';return v;}],
  ['lost permission statement',()=>{let v=records.map(x=>({...x}));v[0].invariant_permissions='';return v;}],
  ['silent duplicate scenario',()=>[...records,records[0]]],
  ['missing variation family',()=>{let v=records.map(x=>({...x}));v[6].variation='ordinary';return v;}]
];
const control=[];
for(const [name,mutate] of mutated){const verdict=audit(mutate());control.push({name,detected:!verdict.passed,errors:verdict.errors.slice(0,3)});}
assert.equal(control.every(x=>x.detected),true,'mutation bypassed corpus audit');

// Analyst review queue for possible near-duplicate base task phrasings.
// Bigram Jaccard is a heuristic signal, NOT a semantic duplicate determination.
const base=records.filter(x=>x.variation==='ordinary');
const bigrams=s=>new Set(norm(s).split(' ').filter(Boolean).slice(0,80).flatMap((w,i,a)=>i<a.length-1?[w+' '+a[i+1]]:[]));
const gram=base.map(x=>({id:x.archetype_id,goal:x.goal,branch:x.branch,grams:bigrams(x.goal)}));
const similar=[];
for(let i=0;i<gram.length;i++)for(let j=i+1;j<gram.length;j++){
 const a=gram[i].grams,b=gram[j].grams;
 let shared=0;for(const q of a)if(b.has(q))shared++;
 const score=shared/(a.size+b.size-shared||1);
 if(score>=0.32)similar.push({task_a:gram[i].id,task_b:gram[j].id,similarity:Number(score.toFixed(3)),same_branch:gram[i].branch===gram[j].branch});
}
similar.sort((a,b)=>b.similarity-a.similarity);
const data={classification:'RESEARCH_CORPUS_AUDIT_NOT_AGENT_EVALUATION',
  status:'STRUCTURAL_PASS_AND_SEMANTIC_REVIEW_REQUIRED',
  structural:preflight,negative_tests:control,
  possible_near_duplicates:similar.slice(0,20),near_duplicate_flag_count:similar.length,
  limitations:['No natural-language semantic embedding; n-gram overlap is not a uniqueness proof.',
     'Acceptances are textual claims and do not provide an executable oracle for every scenario.',
     'Five variants are generated from branch templates; their task-specific realism requires expert sampling.',
     'No actual Personal Commands runtime, AI models, user behavior, or commercial demand measured.']};
await fs.writeFile(path.join(here,'generated/scenario_contract_audit.json'),JSON.stringify(data,null,2)+'\n');
console.log(JSON.stringify({scenario_count:preflight.scenarios,structural_pass:preflight.passed,
  negative_mutations_detected:control.filter(x=>x.detected).length,
  near_duplicate_review_candidates:similar.length,
  examples:similar.slice(0,6)},null,2));
