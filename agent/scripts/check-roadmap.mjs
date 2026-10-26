import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const defaultRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const digest=x=>createHash('sha256').update(x).digest('hex');
const exists=async p=>Boolean(await fs.stat(p).catch(()=>null));
const relativeSafe=p=>typeof p==='string' && p!=='' && !path.isAbsolute(p) && !p.split(/[\\/]/).includes('..');
const requiredIds=['BASE-01','GOV-01','PRIV-01','PRIV-02','AUTH-01','AUTH-03','AUTH-04','SEC-01','MULTI-01','MULTI-03','MULTI-04','AUTO-01','AUTO-02','AUTO-03','AUTO-04','JOBS-01','JOBS-02','REMOTE-01','REMOTE-02','REMOTE-03','REMOTE-05','PERSONAL-02','PERSONAL-06','QA-01','COMM-01','COMM-03','COMM-04','EXP-01','EXP-02',...Array.from({length:10},(_,i)=>'FS-'+i)];
const implementationStates=new Set(['IMPLEMENTED','PARTIAL','UNBUILT','SCAFFOLD']);
const verificationStates=new Set(['AUDIT_PENDING','BASELINE_TESTED','HISTORICAL_LIVE','NOT_LIVE_REVERIFIED','NOT_VERIFIED','LIVE_PARTIAL','PROBE_FAILED','INTEGRATION_GAP','GUARANTEE_LIMITATION']);
function sourceFragments(text){let section='(preamble)',fenced=false;const out=[];
 for(const [index,line]of text.split('\n').entries()){
  if(/^\s*```/.test(line)){fenced=!fenced;continue;}if(fenced)continue;
  if(/^#{1,6} /.test(line)){section=line;continue;}
  if(/^\s*(?:[-*]\s+|\d+\.\s+)/.test(line))out.push({sourceLine:index+1,section,text:line.trim()});
 }return out;
}
export async function validateRoadmap({root=defaultRoot,overrides={}}={}) {
 const errors=[];
 const read=async key=>JSON.parse(await fs.readFile(path.join(root,key),'utf8'));
 const ledger=overrides.ledger??await read('docs/ROADMAP-STATUS.json');
 const trace=overrides.trace??await read('docs/ROADMAP-TRACEABILITY.json');
 const scope=overrides.scope??await read('docs/SCOPE-CHANGE-REGISTER.json');
 const review=overrides.findings??await read('docs/FOUNDATION-FINDINGS.json');
 const snapshot=await read('docs/evidence/2026-10-15/owner-source-snapshot.json');
 const base=await read('docs/evidence/2026-10-15/baseline-summary.json');
 const checkpoint=await read('docs/evidence/2026-10-15/owner-checkpoint-verification.json');
 const ids=new Set(),gateIds=new Set();
 const err=(code,detail)=>errors.push({code,detail});
 for(const doc of [ledger,trace,scope,review])if(doc.schemaVersion!==1)err('SCHEMA_VERSION','Expected supported schemaVersion 1');
 for(const gate of ledger.gates??[]){if(gateIds.has(gate.id))err('DUPLICATE_GATE',gate.id);gateIds.add(gate.id);if(!gate.exit)err('GATE_EXIT_MISSING',gate.id);}
 for(const item of ledger.features??[]){
  if(ids.has(item.id))err('DUPLICATE_WORKSTREAM',item.id);ids.add(item.id);
  if(!gateIds.has(item.gate))err('UNKNOWN_GATE',item.id);
  if(!implementationStates.has(item.implementation))err('IMPLEMENTATION_STATE',item.id);
  if(!verificationStates.has(item.verification))err('VERIFICATION_STATE',item.id);
  if(!item.acceptance?.trim())err('ACCEPTANCE_MISSING',item.id);
  if(item.releaseState!=='OPEN'){
   if(!item.closureEvidence?.length||!item.liveAcceptanceEvidence?.length)err('UNSUPPORTED_DONE_CLAIM',item.id);
  }
  if(item.newIntegratedDeployment!=='NOT_INSTALLED'&&!item.liveAcceptanceEvidence?.length)err('UNSUPPORTED_LIVE_CLAIM',item.id);
  for(const file of [...(item.evidence??[]),...(item.closureEvidence??[]),...(item.liveAcceptanceEvidence??[])])if(!relativeSafe(file)||!await exists(path.join(root,file)))err('MISSING_EVIDENCE',item.id+':'+file);
  for(const ref of item.code??[]){
   const colon=ref.indexOf(':');const source=ref.slice(0,colon),file=ref.slice(colon+1);
   if(!relativeSafe(file)){err('INVALID_SOURCE_PATH',ref);continue;}
   if(source==='owner'){
    if(!snapshot.files.some(x=>x.path===file))err('MISSING_OWNER_SOURCE',ref);
   }else if(['multi','review'].includes(source)){
    if(!await exists(path.join(root,file)))err('MISSING_SOURCE',ref);
   }else err('UNKNOWN_SOURCE_KIND',ref);
  }
 }
 for(const id of requiredIds)if(!ids.has(id))err('ORIGINAL_WORKSTREAM_LOST',id);
 for(const key of ['personalFirst','commercialDeferred','persistentOwnerNoMandatoryTimeout','aiOptional','noRoutineCommercialApprovalMatrix','privateHumanAndKillOverride','untrustedContentCannotGrantAuthority','testCountsAreNotLiveCapabilities','independentBaselinesNotCombined']){
  if(ledger.invariants?.[key]!==true)err('PRODUCT_INVARIANT_CHANGED',key);
 }
 const capabilities=overrides.capabilities??await read('docs/CAPABILITY-REGISTRY.json');
 const registrySource=await fs.readFile(path.join(root,'agent/src/registry.mjs'),'utf8');
 const browserSource=await fs.readFile(path.join(root,'agent/src/browser/tools.mjs'),'utf8');
 const mcpSource=await fs.readFile(path.join(root,'agent/src/mcp-server.mjs'),'utf8')+'\n'+await fs.readFile(path.join(root,'agent/src/devices/mcp.mjs'),'utf8')+'\n'+await fs.readFile(path.join(root,'cloud/connection/src/mcp.mjs'),'utf8')+'\n'+await fs.readFile(path.join(root,'cloud/connection/src/browser-mcp.mjs'),'utf8')+'\n'+await fs.readFile(path.join(root,'cloud/connection/src/remote-desktop-mcp.mjs'),'utf8');
 const workflowSource=await fs.readFile(path.join(root,'agent/src/workflows/deterministic-engine.mjs'),'utf8');
 const actualTools=[...registrySource.matchAll(/\bdef\('([^']+)'/g)].map(x=>x[1]);
 for(const match of browserSource.matchAll(/\bregister\('(browser\.[^']+)'/g))actualTools.push(match[1]);
 for(const match of mcpSource.matchAll(/server\.registerTool\(\s*'([^']+)'/g))if(!actualTools.includes(match[1]))actualTools.push(match[1]);
 for(const match of mcpSource.matchAll(/registerAppTool\(server,\s*'([^']+)'/g))if(!actualTools.includes(match[1]))actualTools.push(match[1]);
 const actualWorkflows=[...workflowSource.matchAll(/'([^']+)':\s*Object\.freeze\(/g)].map(x=>x[1]);
 for(const [label,actual,documented]of [['mcp',actualTools,capabilities.mcpTools],['workflow',actualWorkflows,capabilities.deterministicWorkflows]]){
  const names=(documented??[]).map(x=>x.name);
  if(JSON.stringify([...actual].sort())!==JSON.stringify([...names].sort()))err('CAPABILITY_REGISTRY_DRIFT',label);
  if(new Set(names).size!==names.length)err('DUPLICATE_CAPABILITY',label);
  for(const entry of documented??[])if(!entry.workstreams?.length||entry.workstreams.some(x=>!ids.has(x)))err('UNDOCUMENTED_CAPABILITY',entry.name);
 }
 const architecture=overrides.architecture??await read('docs/ARCHITECTURE-ROADMAP-FIT.json');
 const contracts=new Set((architecture.contracts??[]).map(x=>x.id));
 if(contracts.size!==(architecture.contracts??[]).length)err('DUPLICATE_ARCHITECTURE_CONTRACT','Architecture contracts');
 const mapped=new Set();
 for(const item of architecture.dependencies??[]){
  if(mapped.has(item.id))err('DUPLICATE_ARCHITECTURE_MAPPING',item.id);mapped.add(item.id);
  if(!ids.has(item.id))err('STALE_ARCHITECTURE_MAPPING',item.id);
  if(!item.contracts?.length||item.contracts.some(x=>!contracts.has(x)))err('UNKNOWN_ARCHITECTURE_CONTRACT',item.id);
  const feature=ledger.features.find(x=>x.id===item.id);
  if(feature&&JSON.stringify([...(feature.architectureContracts??[])].sort())!==JSON.stringify([...item.contracts].sort()))err('ARCHITECTURE_MAPPING_DRIFT',item.id);
 }
 for(const id of ids)if(!mapped.has(id))err('MISSING_ARCHITECTURE_MAPPING',id);
 const fragmentKeys=new Set();let expectedFragments=0;
 for(const source of trace.sources??[]){
  if(!relativeSafe(source.archive)||!await exists(path.join(root,source.archive))){err('ARCHIVE_MISSING',source.source);continue;}
  const text=await fs.readFile(path.join(root,source.archive),'utf8');
  if(digest(text)!==source.sha256)err('ARCHIVE_HASH_MISMATCH',source.source);
  const originals=sourceFragments(text);expectedFragments+=originals.length;
  const mapped=(trace.fragments??[]).filter(x=>x.source===source.source);
  if(originals.length!==mapped.length)err('FRAGMENT_COVERAGE',source.source);
  for(const original of originals){
   const matches=mapped.filter(x=>x.sourceLine===original.sourceLine);
   if(matches.length!==1){err('FRAGMENT_MAPPING_COUNT',source.source+':'+original.sourceLine);continue;}
   const f=matches[0];const key=source.source+':'+f.sourceLine;
   if(fragmentKeys.has(key))err('DUPLICATE_FRAGMENT',key);fragmentKeys.add(key);
   if(f.text!==original.text||f.section!==original.section||f.sha256!==digest(original.text))err('FRAGMENT_CHANGED',key);
   if(f.disposition!=='PRESERVED')err('UNAUTHORIZED_REQUIREMENT_REMOVAL',f.id);
   if(!f.workstreams?.length||f.workstreams.some(x=>!ids.has(x)))err('UNMAPPED_REQUIREMENT',f.id);
  }
 }
 if(expectedFragments!==(trace.fragments??[]).length)err('EXTRA_OR_MISSING_FRAGMENTS','Original exact list fragment count differs');
 for(const record of scope.changes??[]){
  if(!record.reason||!record.acceptance||!record.workstreams?.length)err('SCOPE_RECORD_INCOMPLETE',record.id);
  for(const id of record.workstreams??[])if(!ids.has(id))err('SCOPE_UNKNOWN_WORKSTREAM',record.id+':'+id);
  if((record.displaces??[]).length&&!record.explicitOwnerDecisionEvidence)err('SILENT_SCOPE_DISPLACEMENT',record.id);
 }
 for(const item of ledger.features??[])if(item.origin!=='original'&&!(scope.changes??[]).some(x=>x.workstreams?.includes(item.id)))err('NEW_SCOPE_UNREGISTERED',item.id);
 const findingIds=new Set((review.findings??[]).map(x=>x.id));
 for(const f of review.findings??[]){
  if(!['CODE_DEFECT','INTEGRATION_GAP','GUARANTEE_LIMITATION'].includes(f.type))err('FINDING_CLASSIFICATION',f.id);
  if(!f.observed||!f.expected||!f.remediation||!f.acceptance)err('FINDING_EVIDENCE_INCOMPLETE',f.id);
  if(!(ledger.features??[]).some(x=>x.findings?.includes(f.id)))err('UNOWNED_FINDING',f.id);
  if(f.closure!=='OPEN'&&!f.closureEvidence)err('FINDING_FALSE_CLOSURE',f.id);
 }
 for(const item of ledger.features??[])for(const id of item.findings??[])if(!findingIds.has(id))err('UNKNOWN_FINDING',item.id+':'+id);
 for(const run of base.runs??[]){
  const c=run.counters??{};
  if(c.tests!==c.pass+c.fail+c.cancelled+c.skipped)err('TEST_COUNT_INCONSISTENT',run.name);
  if(run.exitCode!==0||run.timedOut)err('BASELINE_NOT_GREEN',run.name);
 }
 if(!relativeSafe(checkpoint.patch)||digest(await fs.readFile(path.join(root,checkpoint.patch)))!==checkpoint.patchSha256)err('CHECKPOINT_PATCH_CHANGED',checkpoint.patch);
 if(checkpoint.sourceFilesVerified!==snapshot.files.length)err('CHECKPOINT_INCOMPLETE','Owner snapshot file count differs');
 const documents=[...trace.sources.map(x=>x.source),'docs/ROADMAP-REALIGNMENT-2026-10-15.md','docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md','docs/SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md'];
 let linksChecked=0;
 for(const file of documents){
  const text=await fs.readFile(path.join(root,file),'utf8');
  for(const match of text.matchAll(/\]\(([^)]+)\)/g)){
   const target=match[1].split('#')[0].split('?')[0];
   if(!target||/^[a-z]+:/i.test(target))continue;
   linksChecked++;
   const resolved=path.resolve(root,path.dirname(file),target);
   if(!resolved.startsWith(root+path.sep)||!await exists(resolved))err('BROKEN_DOCUMENT_LINK',file+' -> '+target);
  }
 }
 return {ok:errors.length===0,errors,counts:{workstreams:ids.size,gates:gateIds.size,sourceDocuments:trace.sources.length,
   preservedFragments:expectedFragments,findings:findingIds.size,linksChecked,ownerSourceFiles:snapshot.files.length,mcpTools:actualTools.length,workflowTemplates:actualWorkflows.length},
   notes:['Documentary integrity only; does not mark open product defects fixed or validate installed capability.',
     'Traceability is source-fragment-to-workstream grouping; it preserves intent but is not an implementation proof.']};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const result=await validateRoadmap();console.log(JSON.stringify(result,null,2));process.exitCode=result.ok?0:1;
}
