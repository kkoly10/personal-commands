import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const json=async p=>JSON.parse(await fs.readFile(path.join(root,p),'utf8'));
const ledger=await json('docs/ROADMAP-STATUS.json');
const evidence=await json('docs/evidence/2026-10-15/architecture-fit-observations.json');
const contracts=[
 {id:'C1',name:'Validated actor-aware action boundary',state:'REFACTOR_EXISTING_BOUNDARY',when:'Before additional human/PWA/scheduler adapters',
  reuse:'AgentRuntime.call, registry schemas, MCP adapter and deterministic input templates',
  gap:'The runtime does not share registry schema validation with non-MCP callers; clientId is diagnostics metadata rather than a verified actor context.',
  minimum:'Core validates capability schema. Trusted adapters attach actor kind, verified owner/device/client identity, task/request/operation IDs and cancellation. Authentication is never inferred from caller-supplied tool fields.',
  prove:'Same invalid request rejected via MCP, direct authenticated human and deterministic adapter; human access in Private Human is distinct from AI/automation.'},
 {id:'C2',name:'One authoritative device runtime and lifecycle supervisor',state:'REFACTOR_RUNTIME_OWNERSHIP',when:'Before multiple production entrypoints run concurrently',
  reuse:'Current local HTTP service, factory and resource arbiter',
  gap:'The factory singleton is per Node process. HTTP and stdio entrypoints can own different runtime objects; resource locks are not shared across them.',
  minimum:'One daemon owns device state, policy and job/resource managers. Other transports proxy to it over authenticated local IPC/HTTP. A second owner instance cannot silently act on the same device.',
  prove:'Two actual adapters contend for the same foreground lease; one service restart/revoke does not lose privacy or permit duplicate background effects.'},
 {id:'C3',name:'Unified policy, owner authority and privacy state',state:'CONSOLIDATE_PARTIAL_IMPLEMENTATIONS',when:'Before new Trusted Owner activation',
  reuse:'Existing policy checks, owner ActionManifest/ProfilePolicyGate and RemoteSessionManager',
  gap:'Separate owner/multi-client runtimes, duplicate command classification, local and remote privacy paths and unconnected exceptional approvals.',
  minimum:'One canonical target/action interpretation; one privacy generation independent of transport TTL; standing personal permission and exceptional approval evaluated against verified local owner authority.',
  prove:'Fix original F01/F02/F03/F05/F08/F09 and rerun positive no-prompt owner cases. No commercial approval matrix imposed on personal operation.'},
 {id:'C4',name:'Durable tasks, resource leases, effect receipts and events',state:'EXTEND_AND_CONSOLIDATE_STATE',when:'Minimum lease safety before concurrency; durable layer before autonomous resumable jobs',
  reuse:'ResourceArbiter, ProcessManager, persisted download records, IdempotencyStore, audit history, deterministic templates',
  gap:'Per-call locks, in-memory process ownership, specialized storage and TTL-based idempotency do not form a durable task engine.',
  minimum:'Task/step state, verified action snapshots, task/process-lifetime lease ownership, stable idempotency scopes, external-effect receipts and uncertainty reconciliation. Persist privacy/revocation; require migrations and safe recovery.',
  prove:'Crash during an external action yields completed, failed-before-effect or uncertain, never an automatic duplicate. Form-fill/submit cannot interleave another target change. Events support PWA progress without retaining secret payloads.'},
 {id:'C5',name:'Capability providers and effect/secret execution boundary',state:'INTRODUCE_REPLACEABLE_EXECUTION_INTERFACES',when:'Small interface now; Guarded implementation only in commercial phase',
  reuse:'Existing tool factories, semantic native bridge, process/download primitives and owner target registry',
  gap:'Several tools directly spawn native/host processes; replacing ProcessManager alone would not contain every effect. Provider target and secret output handling is incomplete.',
  minimum:'Small provider contracts for host commands, native UI/input, cloud changes and credential brokerage. Personal backend retains broad owner-authorized access. Later guarded backend mediates protected effects and egress.',
  prove:'Canonical target matches the executed project/account; known secret-bearing paths are brokered. A backend contract test demonstrates substitutability without pretending unrestricted host code is sandboxed.'},
 {id:'C6',name:'Versioned client protocol plus separate command and media paths',state:'BUILD_MISSING_ADAPTERS_NOT_A_CORE_REWRITE',when:'Before viewer/PWA/native client depends on public payloads',
  reuse:'MCP wrapper, draft shared input/session schemas, Swift display/single-frame prototype',
  gap:'No viewer/cloud application code; internal session shape does not directly match shared wire schema. No continuous media or native remote-input service exists.',
  minimum:'Explicit serialize/validate protocol adapters, capability discovery/version negotiation, authorized task events, reconnect/resume. Continuous FrameSource and frame transport are separate from low-volume commands and input leases.',
  prove:'Session model maps through a versioned serializer; unknown versions reject cleanly. Slow media consumers cannot block stop/input. No default frame storage or AI requirement.'},
 {id:'C7',name:'Platform, installation, update and recovery contracts',state:'EXTEND_PLATFORM_AND_RELEASE_BOUNDARIES',when:'Safe local release/rollback before rollout; Windows implementation later',
  reuse:'Mac tool factories, Accessibility helper, build records, health and LaunchAgent installation',
  gap:'OS-specific commands sit in concrete implementations; copying a tree in place is not an atomic versioned release/rollback system; data migration/compatibility contracts are absent.',
  minimum:'Keep current Mac implementations behind meaningful capability/provider boundaries, report unsupported features explicitly. Version runtime/helper/protocol/state and install to staged releases with health-gated switch and tested rollback.',
  prove:'Failed update restores a working release without discarding privacy, approvals or uncertain jobs. Windows later supplies OS-specific providers; it is new platform work, not automatic portability.'},
 {id:'C8',name:'Evidence qualification and conditional commercial control plane',state:'PRESERVE_GATES_AND_ADD_LATER',when:'Personal benchmark now; commercial organization/billing only after utility',
  reuse:'Test fixtures, source evidence, roadmap tracking and intended thin-cloud separation',
  gap:'Passing unit suites are not real client/recovery qualification. Commercial cloud/device/organization data and enforceable isolation are not implemented.',
  minimum:'Tie claims to a candidate SHA and live benchmark. Preserve stable owner/device identities and authenticated resource ownership in local contracts; later add device enrollment, cloud presence/signaling, organization policy and commercial services outside the Mac executor.',
  prove:'At least 100 supported real tasks, explicit handoff/false-block/error reporting, restart/reboot and no-AI cases. External review and containment acceptance before commercial security claims.'}
];
function needs(id){
 if(id==='BASE-01')return ['C1','C2','C3','C7'];
 if(id==='GOV-01'||id==='QA-01')return ['C8'];
 if(id.startsWith('CONN-'))return ['C2','C4','C6','C7'];
 if(id==='AUTH-06')return ['C1','C3','C4'];
 if(id==='AUTH-07')return ['C3','C5','C7'];
 if(id.startsWith('AUTH-')||id.startsWith('PRIV-'))return ['C1','C2','C3'];
 if(id.startsWith('SEC-'))return ['C3','C5','C6'];
 if(id==='FS-0')return ['C2','C6','C7'];
 if(['FS-1','FS-2','FS-3','FS-8'].includes(id))return ['C1','C3','C4','C5'];
 if(['FS-4','FS-5','FS-6','FS-7','FS-9'].includes(id))return ['C1','C3','C4','C5','C8'];
 if(id==='MULTI-01')return ['C1','C2','C3'];
 if(id.startsWith('MULTI-'))return ['C1','C2','C3','C4'];
 if(id.startsWith('JOBS-'))return ['C3','C4','C7'];
 if(id==='AUTO-02')return ['C1','C2','C3'];
 if(id.startsWith('AUTO-'))return ['C1','C4','C5','C6'];
 if(id==='REMOTE-06')return ['C1','C2','C6','C8'];
 if(id.startsWith('REMOTE-'))return ['C1','C2','C3','C5','C6','C7'];
 if(id==='PERSONAL-02')return ['C1','C3','C6','C7'];
 if(id==='PERSONAL-04'||id==='PERSONAL-06')return ['C1','C3','C5','C7'];
 if(id.startsWith('PERSONAL-'))return ['C1','C3','C4','C5'];
 if(id==='DIAG-01')return ['C2','C3','C4','C7'];
 if(id==='COMM-01')return ['C1','C3','C5','C8'];
 if(id==='COMM-02')return ['C1','C3','C7','C8'];
 if(id.startsWith('COMM-'))return ['C1','C3','C6','C8'];
 if(id.startsWith('EXP-'))return ['C1','C5','C6','C7'];
 throw Error('Unmapped workstream '+id);
}
const dependencies=ledger.features.map(f=>({id:f.id,title:f.title,currentImplementation:f.implementation,contracts:needs(f.id),
 assessment:'Architectural dependency mapping; not an implementation or live pass.'}));
const fit={schemaVersion:1,asOf:'2026-10-15',sourceCommit:evidence.sourceCommit,
 priorReviewScope:'Roadmap preservation, source status, independent baseline tests and selected safety/recovery probes; not an exhaustive full-roadmap architectural sign-off.',
 verdict:'Reusable core and a viable evolutionary path; substantial shared foundation work remains. No blanket claim that current code already supports the entire roadmap or guarantees no future refactoring.',
 contracts,dependencies,observations:evidence.findings,
 verification:{workstreams:dependencies.length,unmapped:[],sourceInspection:true,mockedCompatibilityProbes:3,liveRuntimeOrSettingsChanged:false}};
for(const row of dependencies)for(const id of row.contracts)if(!contracts.some(c=>c.id===id))throw Error('Unknown architecture contract');
await fs.writeFile(path.join(root,'docs/ARCHITECTURE-ROADMAP-FIT.json'),JSON.stringify(fit,null,2)+'\n');
const md=`# Architecture-to-roadmap fit — October 15, 2026

## Scope correction

The prior audit at a9c597c did inspect actual runtime code, reconcile requirements and reproduce selected failures. It was **not** a complete sign-off that every foundation necessary for every future roadmap feature was already present. This supplement addresses the separate question: can the existing codebase support the roadmap, what should be reused, what needs structural work, and what is genuinely new functionality?

This is an architectural coverage review across all ${dependencies.length} recorded workstreams, based on actual source and three additional mocked compatibility probes. It is not a line-by-line review of every implementation or proof of future commercial scale, native usability or complete security. Owner code remains the separately frozen WIP from the previous review.

## Verdict

**Keep the useful core. Consolidate its shared foundations before stacking on more features. Build missing products as new modules, not as a rewrite of working Mac tools.**

The current foundation is credible for a personal Mac agent, but it is not yet a finished platform for durable multi-agent jobs, human PWA control, continuous remote desktop and commercially guarded execution. Those require specific shared contracts and new implementation. There is no basis for promising that all future work can be done with configuration changes or zero major refactoring.

The target is one modular local service, not a fleet of microservices, and not a privileged daemon per plugin. This preserves personal-first progress. Billing, enterprise roles, marketing and a fully sandboxed commercial runner are not prerequisites for making the personal assistant useful.

## Evidence and reusable structure

The registry already separates named capability descriptions, input schemas and handler factories. That is a useful extension point for files, Git, browser, processes, email and future integrations. The core runtime does not import MCP; the wrapper translates registered tools into MCP calls. That is the right direction for keeping AI optional. These are concrete strengths, not just document headings. Sources: agent/src/registry.mjs:1-40; agent/src/runtime.mjs:1-32; agent/src/mcp-server.mjs:18-43.

However, the runtime directly constructs its managers and registry. Some cleanup logic calls registry handlers directly, and effectful modules may spawn their own native processes. The owner branch separately adds policy/authority. Those dependencies should be made explicit enough to replace storage, platform and guarded execution without editing every caller. Source: agent/src/runtime.mjs:15-48; owner snapshot agent/src/runtime.mjs:18-35; agent/src/tools/mail.mjs:5-35; agent/src/native-ui.mjs:7-15.

## Assessment by roadmap family

| Roadmap family | Reuse | Required structural work or genuinely new code | Assessment |
| --- | --- | --- | --- |
| Local development and ordinary Mac actions | Tool factories, process/Git/filesystem/native implementations | Common request validation, action context, target verification and output/exception handling | Reuse and strengthen; no justified rewrite |
| Trusted Owner and privacy | Owner authority prototype, policy evaluator, session manager | Combine split runtime paths, canonical action classification, stable owner rules and privacy independent of session expiry | Foundation consolidation before activation |
| Multiple AI clients | Per-runtime resource arbiter and queued-call logic | One device authority, separately verified principals, task/process lifetime ownership and cross-adapter integration | Partial foundation, not safe whole-task orchestration yet |
| No-AI routines and long-running jobs | Registered deterministic templates, download status, idempotency/audit components | Durable tasks, retries/reconciliation, trigger runner, human actor route, completion receipts and progress events | Extend existing pieces into a shared job layer |
| PWA and human controls | Intended human/AI separation, schema drafts | Actual application, authenticated command endpoints, protocol serializer, event subscription and reconnect UX | New product surface on the shared core; README is not an implemented scaffold |
| Remote screen/input | Swift display discovery and single-frame capture, session leases | Continuous FrameSource, native input service, command/media separation, bounded transport and disconnect cleanup | Substantial new native/transport code; need not replace files/Git/email engine |
| Cloud project administration | CLI/process/browser building blocks and target resolver WIP | Provider-specific verified target/account and secret/effect brokers; real disposable acceptance | Finish integration, not an enterprise platform dependency |
| Commercial cloud and guarded execution | Local-first design and policy/provider interfaces | Enrollment, signaling/relay, organizational ownership, independently protected authority and actual guarded executor | Later work; not satisfied by a policy profile alone |
| Windows/native-mobile expansion | Capability semantics and reusable core logic | OS provider implementations, versioned wire contracts and platform-specific tests | Defer implementation, avoid spreading Mac assumptions into shared task/policy code |
| Install/update/recovery and qualification | LaunchAgent installer, health, tests and evidence | Versioned staged release, schema migration/rollback, installed-SHA identification, durable recovery and real-task qualification | Personal recovery needed before rollout; commercial polish later |

Source inventory confirms that viewer/ and cloud/ currently contain only README.md. The shared protocol directory has two JSON schemas. The Swift helper is a small display/single-frame program, not a working remote-desktop service. Source: source inventory in architecture-fit-observations.json; mac-helper/Sources/PersonalCommandsMacHelper/main.swift:69-125.

## Concrete architectural compatibility probes

### AF-01 — A per-process singleton is not one authority for the computer

The HTTP and stdio applications both call getRuntime, which creates a module-local singleton. Separately launched processes cannot share that object or its resource locks. Two mocked runtime objects using the same state directory allowed two foreground handlers to overlap. Nothing was clicked on the real Mac.

Recommendation: keep one authoritative per-device daemon. MCP HTTP, a stdio proxy, a human PWA and the trigger runner connect to it; they do not each instantiate an independent privileged runtime. File-based idempotency locking does not replace shared ownership of mouse, keyboard, Git and task resources.

Sources: agent/src/factory.mjs:5-12; agent/apps/mcp-http/src/index.mjs:9-18; agent/apps/mcp-stdio/src/index.mjs:1-6; agent/src/runtime.mjs:15-32.

### AF-02 — Validation must be in the shared service, not only the MCP adapter

A deliberately invalid volume argument was rejected by the registry's JSON schema but reached a mocked handler through a direct runtime call. No actual volume changed. The current MCP adapter uses schema validation; the core does not apply that same contract on every path.

Recommendation: transport-neutral validation at the service boundary, reusing capability definitions. Keep handler-specific safety checks as defense in depth. A future PWA or deterministic action should not receive weaker validation or require a second divergent implementation.

Sources: agent/src/mcp-server.mjs:24-36; agent/src/runtime.mjs:54-105; agent/src/registry.mjs:51.

### AF-03 — Draft protocol schemas are not yet wired contracts

The returned internal session object does not directly validate against the shared session wire schema. Required protocol fields use a different naming/shape contract. This is not a claim that an existing viewer is broken—there is no implemented viewer in this tree. It identifies an adapter that must exist before another client depends on these messages.

Recommendation: an explicit versioned wire serializer/validator plus contract tests, instead of renaming domain objects throughout the codebase or coupling a future PWA to private internals.

Sources: shared/protocol/session.schema.json:6-36; agent/src/remote/session-manager.mjs. Test evidence: docs/evidence/2026-10-15/architecture-fit-observations.json.

## The shared contracts to establish

${contracts.map(c=>`### ${c.id} — ${c.name}

**${c.state}.** Required: ${c.when}.

Reuse: ${c.reuse}.

Current gap: ${c.gap}

Minimum implementation: ${c.minimum}

Acceptance evidence: ${c.prove}
`).join('\n')}

These are boundaries to implement incrementally, not an instruction to build eight subsystems before fixing the present privacy bugs. C1/C2/C3 and the relevant C4 lease/receipt protections support the immediate personal work; actual viewer/media, guarded isolation and commercial cloud arrive at their existing roadmap gates.

## Serial adversarial review of this recommendation

**Attack: are we replacing a useful prototype with excessive abstractions?** Keep existing tool implementations and one deployable personal service. Extract an interface only when it supports a concrete second caller/backend or a demonstrated lifecycle problem. No universal plugin marketplace, distributed event platform, enterprise RBAC or billing now.

**Attack: are we promising commercial safety through interface names?** No. A replaceable ExecutionBackend reduces coupling but provides no containment by itself. Some tools directly spawn host/native processes. Every relevant effect and credential path must actually enter the guarded boundary before making that later claim. Broad personal Trusted Host authority remains explicitly different.

**Attack: will the repairs introduce approval fatigue?** They should not. Actor identity, context validation, task ownership, privacy latching and durable receipts are automatic correctness mechanisms. Routine verified owner work remains allowed. Unknown targets are resolved and remembered through owner-approved policy rather than suppressed errors or permanent ASK defaults.

**Attack: is AI independence actually resilience?** Only against inference unavailability for predefined tasks. Email still needs provider/network access; Mac execution still needs a running agent. A PWA that loads offline is not proof that an external action was completed. Keep durable status and explicit queued/uncertain outcomes.

**Attack: did mapping every workstream prove every feature?** No. The matrix records architectural dependencies and extension points for every workstream. Unbuilt viewer, cloud, native-input, workflow and recovery behavior still requires implementation, load/failure tests and live acceptance. Previous F01–F16 remain open and are not replaced or renumbered by AF-01–AF-03.

## Dependency coverage

Every current roadmap workstream is mapped below. Mapping means the foundation it will use or need; it is not a claim the workstream is built.

| Workstream | Capability | Foundation contracts |
| --- | --- | --- |
${dependencies.map(x=>'| '+x.id+' | '+x.title+' | '+x.contracts.join(', ')+' |').join('\n')}

## Next implementation order

Repair the existing highest-priority privacy failures first. As that work is integrated with Trusted Owner, establish the shared actor-aware validated action boundary and one authoritative runtime; do not route a human PWA through an AI-only privacy gate. Add the task/receipt protections required for safe effects and concurrency, then resume the original full-stack cloud benchmark. Build the complete PWA/remote-media experience after those gates, and commercial enforcement only after real personal value.

**Conclusion:** this is a viable base to evolve, not a foundation already complete for the whole roadmap. Targeted consolidation can preserve the useful code and reduce the risk of a later broad rewrite. The size of future refactoring cannot honestly be guaranteed before the missing native, durable-job and guarded execution paths have been proven.

No live service, owner mode, cloud settings or runtime source changed during this supplement. It records architecture and mocked observations only.
`;
await fs.writeFile(path.join(root,'docs/ARCHITECTURE-ROADMAP-FIT-2026-10-15.md'),md.replace(/[\t ]+$/gm,''));
for(const f of ledger.features){f.architectureContracts=needs(f.id);f.architectureAssessment='docs/ARCHITECTURE-ROADMAP-FIT.json';}
await fs.writeFile(path.join(root,'docs/ROADMAP-STATUS.json'),JSON.stringify(ledger,null,2)+'\n');
const links=[
 ['docs/ROADMAP-REALIGNMENT-2026-10-15.md','\n## Architecture coverage supplement\n\nThe [architecture-to-roadmap assessment](ARCHITECTURE-ROADMAP-FIT-2026-10-15.md) distinguishes reusable code, necessary shared refactoring and genuinely new modules. All current workstreams map to concrete contracts in [the architecture map](ARCHITECTURE-ROADMAP-FIT.json). This corrects the scope of the previous review: preserved requirements and passing existing tests were not a whole-roadmap architectural sign-off. Existing release gates and personal-first priorities are unchanged.\n'],
 ['docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md','\n## Scope clarification: architecture fit\n\nThis defect/evidence review was not a complete future-platform sign-off. See the [architecture fit supplement](ARCHITECTURE-ROADMAP-FIT-2026-10-15.md) for all-workstream dependency mapping, shared-boundary changes and three additional mocked compatibility observations. AF observations remain separate from F01–F16 and do not mark existing findings fixed.\n']
];
for(const [p,extra]of links){const old=await fs.readFile(path.join(root,p),'utf8');if(!old.includes(extra.trim().split('\n')[0]))await fs.appendFile(path.join(root,p),extra);}
console.log(JSON.stringify({contracts:contracts.length,workstreamsMapped:dependencies.length,unmapped:0,observations:evidence.findings.length,report:'docs/ARCHITECTURE-ROADMAP-FIT-2026-10-15.md',runtimeModified:false}));
