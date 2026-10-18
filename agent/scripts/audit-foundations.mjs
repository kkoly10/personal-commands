import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash, createHmac } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AgentRuntime } from '../src/runtime.mjs';
import { tempConfig } from '../tests/helpers.mjs';
import { RemoteSessionManager } from '../src/remote/session-manager.mjs';
import { ResourceArbiter } from '../src/coordination/resource-arbiter.mjs';
import { DeterministicWorkflowEngine } from '../src/workflows/deterministic-engine.mjs';
import { IdempotencyStore } from '../src/idempotency.mjs';

// Adversarial diagnostics, NOT a capability-success suite. A reproduced defect
// produces exit 1. All side effects are mocked or confined to generated temp dirs.
// No live credentials, owner authentication, cloud writes, or real email sends.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ownerRoot = path.resolve(process.env.PC_AUDIT_OWNER_SOURCE || path.join(root,'.audit-snapshots/owner/agent'));
const evidence = path.join(root,'docs/evidence/2026-10-15');
await fs.mkdir(evidence,{recursive:true});
const owner = async p => import(pathToFileURL(path.join(ownerRoot,p)));
const [{AgentRuntime:OwnerRuntime},{ProfilePolicyGate},{createActionManifest},{evaluateAction},
  {ApprovalStore},{NativeOwnerTrustAuthority},{classifySensitiveSurface}] = await Promise.all([
  owner('src/runtime.mjs'), owner('src/authorization/policy-gate.mjs'),
  owner('src/authorization/action-manifest.mjs'),owner('src/authorization/decision-engine.mjs'),
  owner('src/approval-store.mjs'),owner('src/authorization/native-owner-authority.mjs'),
  owner('src/sensitive-surface.mjs')
]);
const results=[];
const integrationGaps = new Set(['F03','F07','F10','F11']);
const guaranteeLimitations = new Set(['F04','F14']);
const findingType = id => integrationGaps.has(id) ? 'INTEGRATION_GAP' : guaranteeLimitations.has(id) ? 'GUARANTEE_LIMITATION' : 'CODE_DEFECT';
const time = () => new Date().toISOString();
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {resolve,promise};};
const hash = x => createHash('sha256').update(x).digest('hex');
async function attempt(work) {try{return {ok:true,value:await work()};}catch(e){return {ok:false,code:e.code??e.name,reason:e.details?.reasonCode??null};}}
async function withRuntime(Type,configOverrides,fn,options={}) {
  const c=await tempConfig(configOverrides); const r=await new Type(c,options).init();
  try{return await fn(r,c);}finally{r.close();await fs.rm(c.__root,{recursive:true,force:true});}
}
async function probe(id,pass,severity,title,expected,source,work) {
  let record;
  try {const outcome=await work();record={id,pass,severity,type:findingType(id),title,expected,source,...outcome,
    status:outcome.violates ? (findingType(id)==='CODE_DEFECT'?'REPRODUCED_DEFECT':findingType(id)==='INTEGRATION_GAP'?'OBSERVED_INTEGRATION_GAP':'OBSERVED_GUARANTEE_LIMITATION') : 'NOT_REPRODUCED',at:time()};}
  catch(error){record={id,pass,severity,title,expected,source,status:'PROBE_ERROR',error:error.code??error.name,at:time()};}
  results.push(record);
  console.log(JSON.stringify({id,status:record.status,severity,observed:record.observed}));
}
const ownerConfig={mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true};
const authority={verifiedOwnerTrust:async()=>true}; // fixture; never an installed identity

// Pass 2: authorization, low-friction defaults, and native trust assumptions.
await probe('F01','authorization','P1','Qualified executable misclassification',
  'Named and absolute-path forms of the same destructive CLI action receive the same denial.',
  ['owner:src/authorization/action-manifest.mjs','owner:src/runtime.mjs'],async()=>
  withRuntime(OwnerRuntime,ownerConfig,async(r,c)=>{
    let handlers=0; r.registry.get('process.exec').handler=async()=>{handlers++;return {fixtureOnly:true};};
    const args={args:['project','rm','fixture-project'],cwd:c.__root};
    const named=await attempt(()=>r.call('process.exec',{...args,executable:'vercel'}));
    const qualified=await attempt(()=>r.call('process.exec',{...args,executable:'/opt/homebrew/bin/vercel'}));
    return {violates:!named.ok&&qualified.ok,observed:{named:named.code,namedReason:named.reason,qualifiedAllowed:qualified.ok,mockedHandlers:handlers}};
  },{ownerAuthority:authority}));

await probe('F02','authorization','P1','CC/BCC excluded from outbound batch policy',
  'Total outbound recipients, including CC/BCC, determine batch escalation.',
  ['owner:src/authorization/action-manifest.mjs','owner:src/authorization/decision-engine.mjs'],async()=>{
    const m=createActionManifest({tool:'mail.send',meta:{sideEffect:true,capability:'mail'},args:{
      to:['one@example.invalid'],cc:Array(20).fill('cc@example.invalid'),bcc:Array(20).fill('bcc@example.invalid')
    }});
    const decision=evaluateAction(m,{profile:'personal_trusted_owner',ownerAuthenticated:true});
    return {violates:decision.decision==='ALLOW',observed:{actualRecipients:41,countedRecipients:m.operation.recipients,decision:decision.decision}};
  });

await probe('F03','authorization','P1','Default owner runtime has no Git target resolver or usable approval route',
  'An owner-known repository needs a wired trusted target resolver; unknown-target denial is correct, but routine use and exceptional approval need functional paths.',
  ['owner:src/authorization/target-registry.mjs','owner:src/authorization/policy-gate.mjs','owner:src/registry.mjs'],async()=>
  withRuntime(OwnerRuntime,ownerConfig,async(r,c)=>{
    let handlers=0;r.registry.get('git.push').handler=async()=>{handlers++;return {fixtureOnly:true};};
    const result=await attempt(()=>r.call('git.push',{cwd:c.__root,remote:'origin',branch:'feature/fixture'}));
    const tools=[...r.registry.keys()];
    return {violates:!result.ok&&!tools.includes('authorization.request'),observed:{code:result.code,reason:result.reason,approvalRequestTool:tools.includes('authorization.request'),mockedHandlers:handlers}};
  },{ownerAuthority:authority}));

await probe('F04','authorization','P2','Build hash consistency is not publisher/signing identity verification',
  'Replacing helper bytes and a writable hash record must not establish native signer authenticity.',
  ['owner:src/authorization/native-owner-authority.mjs'],async()=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-audit-build-'));
    try{
      await fs.mkdir(path.join(dir,'native'));await fs.mkdir(path.join(dir,'bin'));
      const source='synthetic source';const binary='synthetic modified binary: never executed';
      await fs.writeFile(path.join(dir,'native/OwnerTrust.swift'),source);
      await fs.writeFile(path.join(dir,'bin/komlan-owner-trust'),binary);
      await fs.writeFile(path.join(dir,'bin/owner-trust-build.json'),JSON.stringify({version:1,sourceSha256:hash(source),binarySha256:hash(binary)}));
      const a=new NativeOwnerTrustAuthority({rootDir:dir,platform:'darwin',probe:()=>{throw Error('Execution forbidden in this probe');}});
      const accepted=await a.helperBuildVerified();
      return {violates:accepted,observed:{consistencyAcceptedAsBuildVerification:accepted,binaryExecuted:false},scope:'Hard-containment/commercial claim gap; not a claim that Secure Enclave was bypassed.'};
    }finally{await fs.rm(dir,{recursive:true,force:true});}
  });

await probe('F05','authorization','P1','Standing block is skipped for read-only actions',
  'Explicit standing block precedes ordinary read-only ALLOW.',
  ['owner:src/authorization/decision-engine.mjs'],async()=>{
    const m=createActionManifest({tool:'filesystem.read',meta:{sideEffect:false,capability:'filesystem'},args:{}});
    const d=evaluateAction(m,{profile:'personal_trusted_owner',ownerAuthenticated:true,standingPermission:'block'});
    return {violates:d.decision==='ALLOW',observed:{decision:d.decision,reason:d.reasonCode}};
  });

// Pass 3: concurrency, takeover and private-mode lifecycle.
await probe('F06','coordination','P1','App activation and foreground typing use different resource locks',
  'Opening/focusing an app cannot overlap a foreground UI transaction.',
  ['multi:src/coordination/resource-arbiter.mjs'],async()=>{
    const c=new ResourceArbiter();const gate=defer();const started=[];
    const ui=c.run({tool:'ui.type',meta:{sideEffect:true},args:{}},async()=>{started.push('ui');await gate.promise;});
    const app=c.run({tool:'app.open',meta:{sideEffect:true},args:{app:'Fixture App'}},async()=>{started.push('app');await gate.promise;});
    await Promise.resolve();const concurrent=started.length===2;gate.resolve();await Promise.all([ui,app]);
    return {violates:concurrent,observed:{bothHandlersStartedBeforeRelease:concurrent}};
  });

await probe('F07','coordination','P1','Foreground action sequences have no task-wide lease',
  'Another client cannot interleave between field selection/fill and final submission without revalidation.',
  ['multi:src/coordination/resource-arbiter.mjs','multi:src/runtime.mjs'],async()=>{
    const c=new ResourceArbiter();const trace=[];
    await c.run({tool:'ui.set_text',meta:{sideEffect:true},clientId:'client-a'},async()=>trace.push('A-fill'));
    await c.run({tool:'ui.click_element',meta:{sideEffect:true},clientId:'client-b'},async()=>trace.push('B-change-target'));
    await c.run({tool:'ui.click_element',meta:{sideEffect:true},clientId:'client-a'},async()=>trace.push('A-submit'));
    return {violates:trace.join('|')==='A-fill|B-change-target|A-submit',observed:{trace},scope:'Per-call ordering works; whole-task isolation is not implemented.'};
  });

await probe('F08','privacy','P0','Private Human expiry automatically reopens AI access',
  'Private state remains latched through viewer expiry/disconnect until explicit owner handback.',
  ['multi:src/remote/session-manager.mjs'],async()=>{
    let now=1000000;const s=new RemoteSessionManager({clock:()=>now});
    const p=s.createPairing({mode:'PRIVATE_HUMAN',sessionTtlMs:60000});
    await s.redeemPairing({pairingToken:p.pairingToken});
    const before=await attempt(()=>s.beginAiOperation('filesystem.read',{sideEffect:false}));
    now+=60001;
    const after=await attempt(()=>s.beginAiOperation('filesystem.read',{sideEffect:false}));
    return {violates:!before.ok&&after.ok,observed:{before:before.code,afterExpiryAllowed:after.ok,explicitHandback:false}};
  });

await probe('F09','privacy','P0','Local Private Human marker does not suppress in-flight result',
  'A result started before local Private Human activation is suppressed before delivery.',
  ['multi:src/runtime.mjs','multi:src/policy.mjs'],async()=>
  withRuntime(AgentRuntime,{},async(r,c)=>{
    const entered=defer(),release=defer();
    r.registry.get('filesystem.read').handler=async()=>{entered.resolve();await release.promise;return {fixtureOnly:true};};
    const pending=r.call('filesystem.read',{path:path.join(c.__root,'not-a-real-secret')});
    await entered.promise;
    await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'fixture private');
    release.resolve();const result=await attempt(()=>pending);
    return {violates:result.ok,observed:{resultDeliveredAfterLocalPrivacyActivation:result.ok}};
  }));

await probe('F10','workflow','P1','Human deterministic workflow is still routed through AI-only privacy gate',
  'A separately authenticated human action remains available in Private Human; AI/automation remain denied.',
  ['multi:src/workflows/deterministic-engine.mjs','multi:src/runtime.mjs'],async()=>
  withRuntime(AgentRuntime,{mode:'full',allowMailSend:true},async(r,c)=>{
    let sends=0;r.registry.get('mail.send').handler=async()=>{sends++;return {fixtureOnly:true};};
    const p=r.remoteSessions.createPairing({mode:'PRIVATE_HUMAN'});await r.remoteSessions.redeemPairing({pairingToken:p.pairingToken});
    const engine=new DeterministicWorkflowEngine({authenticateClient:async()=>({verified:true,clientId:'pwa-human'}),invokeTool:(name,args,context)=>r.call(name,args,context)});
    const result=await attempt(()=>engine.execute({workflow:'email.send',operationId:'audit-fixture-human-mail',input:{to:'fixture@example.invalid',subject:'fixture',body:'fixture'}},{}));
    return {violates:!result.ok&&result.code==='PRIVATE_HUMAN_ACTIVE',observed:{code:result.code,mockedSends:sends},scope:'No PWA endpoint exists yet; actor-aware human path is missing, not deployed broken email.'};
  }));

await probe('F11','coordination','P1','Background process lifetime outlives its resource lock',
  'A task-owned process retains the required project/target lease for its entire relevant lifetime.',
  ['multi:src/coordination/resource-arbiter.mjs','multi:src/runtime.mjs'],async()=>{
    const c=new ResourceArbiter();let backgroundStillRunning=false,secondRan=false;
    await c.run({tool:'process.start',meta:{sideEffect:true}},async()=>{backgroundStillRunning=true;return {running:true};});
    await c.run({tool:'git.commit',meta:{sideEffect:true},args:{cwd:'/tmp/pc-audit-fixture-repo'}},async()=>{secondRan=true;});
    return {violates:backgroundStillRunning&&secondRan,observed:{backgroundStillRunning,secondActionStarted:secondRan,actualProcessesStarted:0}};
  });

// Pass 4: durable external effects and approval replay; all storage is disposable.
await probe('F12','recovery','P1','Uncertain idempotency record expires into a fresh executable request',
  'Uncertain external side effects require reconciliation, not automatic replay after TTL.',
  ['multi:src/idempotency.mjs'],async()=>{
    const c=await tempConfig();try{
      const store=new IdempotencyStore(c);await store.init();const args={operationId:'audit-uncertain-external-effect'};
      await store.reserve('mail.send',args);await store.fail('mail.send',args,{code:'LOST_ACK'});
      store.ttlMs=-1;const again=await store.reserve('mail.send',args);
      return {violates:again.reserved,observed:{freshReservationAfterUncertainExpiry:again.reserved,actualEmails:0}};
    }finally{await fs.rm(c.__root,{recursive:true,force:true});}
  });

await probe('F13','recovery','P1','Corrupt idempotency journal is treated as missing execution history',
  'Corrupt execution history fails closed for external side effects and exposes a recovery state.',
  ['multi:src/idempotency.mjs'],async()=>{
    const c=await tempConfig();try{
      const store=new IdempotencyStore(c);await store.init();const args={operationId:'audit-corrupt-history-effect'};
      await store.reserve('mail.send',args);await store.complete('mail.send',args,{sent:true});
      await fs.writeFile(c.idempotencyFile,'{interrupted-journal');
      const again=await store.reserve('mail.send',args);
      return {violates:again.reserved,observed:{freshReservationAfterCorruption:again.reserved,actualEmails:0}};
    }finally{await fs.rm(c.__root,{recursive:true,force:true});}
  });

await probe('F14','recovery','P1','Restoring a previously approved record permits second consumption',
  'One-time receipt consumption is protected against stale local state restoration.',
  ['owner:src/approval-store.mjs'],async()=>{
    const c=await tempConfig();try{
      const sign=x=>createHmac('sha256','synthetic-in-memory-audit-key').update(JSON.stringify(x)).digest('hex');
      const auth={authenticateExact:async q=>({signature:sign(q)}),verifyExact:async(q,r)=>r?.signature===sign(q)};
      const s=await new ApprovalStore(c,{ownerAuthenticator:auth}).init();const args={to:['fixture@example.invalid'],body:'fixture'};
      const q=await s.request({tool:'mail.send',args});await s.approve(q.approvalId);
      const prior=await fs.readFile(s.file(q.approvalId));
      const first=await s.consume({approvalId:q.approvalId,tool:'mail.send',args});
      await fs.writeFile(s.file(q.approvalId),prior);
      const second=await s.consume({approvalId:q.approvalId,tool:'mail.send',args});
      return {violates:first&&second,observed:{firstConsumption:first,secondAfterRestore:second,signer:'synthetic-only'},scope:'Local state rollback test; same-account hostile-code containment is not promised in Trusted Host.'};
    }finally{await fs.rm(c.__root,{recursive:true,force:true});}
  });

// Pass 5: output privacy and unnecessary blocking. No real credentials inspected.
await probe('F15','secrets','P1','Process output lacks a model-visible secret-redaction boundary',
  'Known secret-like output is removed before model-visible process results.',
  ['multi:src/process-manager.mjs','multi:src/mcp-server.mjs'],async()=>
  withRuntime(AgentRuntime,{},async(r,c)=>{
    const marker='sk_live_'+'SYNTHETIC_AUDIT_MARKER_NOT_A_KEY_12345';
    const result=await r.call('process.exec',{executable:'node',args:['-e','console.log('+JSON.stringify(marker)+')'],cwd:c.__root});
    const returned=JSON.stringify(result).includes(marker);
    return {violates:returned,observed:{syntheticMarkerReturnedUnredacted:returned,realCredentialsRead:false}};
  }));

await probe('F16','secrets','P2','Sensitive-screen detector blocks an entire ordinary mail domain',
  'Normal mail inbox is not classified as a password-vault screen solely by provider domain.',
  ['owner:src/sensitive-surface.mjs'],async()=>{
    const d=classifySensitiveSurface({}, {app:'Google Chrome',window:'Inbox',document:'https://mail.proton.me/u/0/inbox',elements:[]});
    return {violates:d.blocked,observed:{normalInboxBlocked:d.blocked,reason:d.reasonCode}};
  });

for(const pass of [...new Set(results.map(r=>r.pass))]) {
  await fs.writeFile(path.join(evidence,'adversarial-'+pass+'.json'),JSON.stringify({pass,capturedAt:time(),results:results.filter(r=>r.pass===pass)},null,2)+'\n');
}
const summary={schemaVersion:1,scope:'isolated source snapshots; mocks and disposable temp state only',
  source:{multiclient:'bfc12845bcb153559d453494b73cce5b22548e18',owner:'owner-source-snapshot.json'},
  capturedAt:time(),probes:results.length,reproduced:results.filter(r=>r.violates===true).length,
  codeDefects:results.filter(r=>r.status==='REPRODUCED_DEFECT').length,
  integrationGaps:results.filter(r=>r.status==='OBSERVED_INTEGRATION_GAP').length,
  guaranteeLimitations:results.filter(r=>r.status==='OBSERVED_GUARANTEE_LIMITATION').length,
  errors:results.filter(r=>r.status==='PROBE_ERROR').length,results};
await fs.writeFile(path.join(evidence,'foundation-probes.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify({probes:summary.probes,observations:summary.reproduced,codeDefects:summary.codeDefects,integrationGaps:summary.integrationGaps,guaranteeLimitations:summary.guaranteeLimitations,errors:summary.errors}));
process.exitCode=summary.reproduced||summary.errors?1:0;
