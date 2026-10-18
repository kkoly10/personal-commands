# Architecture-to-roadmap fit — October 15, 2026

## October 16 functional-priority reconciliation

This original architecture review remains historical. The [command-quality roadmap](COMMAND-QUALITY-MASTER-ROADMAP-2026-10-16.md) audits every branch, adds QA-02 live command coverage and QA-03 Chrome crash/tab recovery, and **defers new approval/owner-signing expansion**. The dependency register now maps 61 workstreams. Existing architecture contracts, older source findings and user features are preserved. Fix real command failures and client tool-discovery gaps before adding another control-plane layer.

## Scope correction

The prior audit at a9c597c did inspect actual runtime code, reconcile requirements and reproduce selected failures. It was **not** a complete sign-off that every foundation necessary for every future roadmap feature was already present. This supplement addresses the separate question: can the existing codebase support the roadmap, what should be reused, what needs structural work, and what is genuinely new functionality?

This is an architectural coverage review across all 59 recorded workstreams, based on actual source and three additional mocked compatibility probes. It is not a line-by-line review of every implementation or proof of future commercial scale, native usability or complete security. Owner code remains the separately frozen WIP from the previous review.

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

### C1 — Validated actor-aware action boundary

**REFACTOR_EXISTING_BOUNDARY.** Required: Before additional human/PWA/scheduler adapters.

Reuse: AgentRuntime.call, registry schemas, MCP adapter and deterministic input templates.

Current gap: The runtime does not share registry schema validation with non-MCP callers; clientId is diagnostics metadata rather than a verified actor context.

Minimum implementation: Core validates capability schema. Trusted adapters attach actor kind, verified owner/device/client identity, task/request/operation IDs and cancellation. Authentication is never inferred from caller-supplied tool fields.

Acceptance evidence: Same invalid request rejected via MCP, direct authenticated human and deterministic adapter; human access in Private Human is distinct from AI/automation.

### C2 — One authoritative device runtime and lifecycle supervisor

**REFACTOR_RUNTIME_OWNERSHIP.** Required: Before multiple production entrypoints run concurrently.

Reuse: Current local HTTP service, factory and resource arbiter.

Current gap: The factory singleton is per Node process. HTTP and stdio entrypoints can own different runtime objects; resource locks are not shared across them.

Minimum implementation: One daemon owns device state, policy and job/resource managers. Other transports proxy to it over authenticated local IPC/HTTP. A second owner instance cannot silently act on the same device.

Acceptance evidence: Two actual adapters contend for the same foreground lease; one service restart/revoke does not lose privacy or permit duplicate background effects.

### C3 — Unified policy, owner authority and privacy state

**CONSOLIDATE_PARTIAL_IMPLEMENTATIONS.** Required: Before new Trusted Owner activation.

Reuse: Existing policy checks, owner ActionManifest/ProfilePolicyGate and RemoteSessionManager.

Current gap: Separate owner/multi-client runtimes, duplicate command classification, local and remote privacy paths and unconnected exceptional approvals.

Minimum implementation: One canonical target/action interpretation; one privacy generation independent of transport TTL; standing personal permission and exceptional approval evaluated against verified local owner authority.

Acceptance evidence: Fix original F01/F02/F03/F05/F08/F09 and rerun positive no-prompt owner cases. No commercial approval matrix imposed on personal operation.

### C4 — Durable tasks, resource leases, effect receipts and events

**EXTEND_AND_CONSOLIDATE_STATE.** Required: Minimum lease safety before concurrency; durable layer before autonomous resumable jobs.

Reuse: ResourceArbiter, ProcessManager, persisted download records, IdempotencyStore, audit history, deterministic templates.

Current gap: Per-call locks, in-memory process ownership, specialized storage and TTL-based idempotency do not form a durable task engine.

Minimum implementation: Task/step state, verified action snapshots, task/process-lifetime lease ownership, stable idempotency scopes, external-effect receipts and uncertainty reconciliation. Persist privacy/revocation; require migrations and safe recovery.

Acceptance evidence: Crash during an external action yields completed, failed-before-effect or uncertain, never an automatic duplicate. Form-fill/submit cannot interleave another target change. Events support PWA progress without retaining secret payloads.

### C5 — Capability providers and effect/secret execution boundary

**INTRODUCE_REPLACEABLE_EXECUTION_INTERFACES.** Required: Small interface now; Guarded implementation only in commercial phase.

Reuse: Existing tool factories, semantic native bridge, process/download primitives and owner target registry.

Current gap: Several tools directly spawn native/host processes; replacing ProcessManager alone would not contain every effect. Provider target and secret output handling is incomplete.

Minimum implementation: Small provider contracts for host commands, native UI/input, cloud changes and credential brokerage. Personal backend retains broad owner-authorized access. Later guarded backend mediates protected effects and egress.

Acceptance evidence: Canonical target matches the executed project/account; known secret-bearing paths are brokered. A backend contract test demonstrates substitutability without pretending unrestricted host code is sandboxed.

### C6 — Versioned client protocol plus separate command and media paths

**BUILD_MISSING_ADAPTERS_NOT_A_CORE_REWRITE.** Required: Before viewer/PWA/native client depends on public payloads.

Reuse: MCP wrapper, draft shared input/session schemas, Swift display/single-frame prototype.

Current gap: No viewer/cloud application code; internal session shape does not directly match shared wire schema. No continuous media or native remote-input service exists.

Minimum implementation: Explicit serialize/validate protocol adapters, capability discovery/version negotiation, authorized task events, reconnect/resume. Continuous FrameSource and frame transport are separate from low-volume commands and input leases.

Acceptance evidence: Session model maps through a versioned serializer; unknown versions reject cleanly. Slow media consumers cannot block stop/input. No default frame storage or AI requirement.

### C7 — Platform, installation, update and recovery contracts

**EXTEND_PLATFORM_AND_RELEASE_BOUNDARIES.** Required: Safe local release/rollback before rollout; Windows implementation later.

Reuse: Mac tool factories, Accessibility helper, build records, health and LaunchAgent installation.

Current gap: OS-specific commands sit in concrete implementations; copying a tree in place is not an atomic versioned release/rollback system; data migration/compatibility contracts are absent.

Minimum implementation: Keep current Mac implementations behind meaningful capability/provider boundaries, report unsupported features explicitly. Version runtime/helper/protocol/state and install to staged releases with health-gated switch and tested rollback.

Acceptance evidence: Failed update restores a working release without discarding privacy, approvals or uncertain jobs. Windows later supplies OS-specific providers; it is new platform work, not automatic portability.

### C8 — Evidence qualification and conditional commercial control plane

**PRESERVE_GATES_AND_ADD_LATER.** Required: Personal benchmark now; commercial organization/billing only after utility.

Reuse: Test fixtures, source evidence, roadmap tracking and intended thin-cloud separation.

Current gap: Passing unit suites are not real client/recovery qualification. Commercial cloud/device/organization data and enforceable isolation are not implemented.

Minimum implementation: Tie claims to a candidate SHA and live benchmark. Preserve stable owner/device identities and authenticated resource ownership in local contracts; later add device enrollment, cloud presence/signaling, organization policy and commercial services outside the Mac executor.

Acceptance evidence: At least 100 supported real tasks, explicit handoff/false-block/error reporting, restart/reboot and no-AI cases. External review and containment acceptance before commercial security claims.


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
| BASE-01 | Unified release-candidate integration | C1, C2, C3, C7 |
| GOV-01 | Roadmap/source/evidence governance | C8 |
| CONN-01 | Connection diagnosis and automatic recovery | C2, C4, C6, C7 |
| CONN-02 | Agent restart, reboot/login, idle and sleep/wake | C2, C4, C6, C7 |
| CONN-03 | Independent transport fallback | C2, C4, C6, C7 |
| AUTH-01 | Persistent low-friction Trusted Owner | C1, C2, C3 |
| AUTH-02 | Canonical action and executable classification | C1, C2, C3 |
| AUTH-03 | Standing permissions and low-friction policy precedence | C1, C2, C3 |
| AUTH-04 | Usable scoped approvals and target wiring | C1, C2, C3 |
| AUTH-05 | Complete outbound impact and data-egress manifest | C1, C2, C3 |
| AUTH-06 | Approval integrity and rollback/replay lifecycle | C1, C3, C4 |
| AUTH-07 | Native trust-root authenticity and update integrity | C3, C5, C7 |
| PRIV-01 | Private Human survives expiry/disconnect until handback | C1, C2, C3 |
| PRIV-02 | Unified local/remote in-flight privacy barriers | C1, C2, C3 |
| PRIV-03 | Emergency stop and human takeover semantics | C1, C2, C3 |
| SEC-01 | Secret-safe model-visible output boundary | C3, C5, C6 |
| SEC-02 | Sensitive surface recognition without routine-app false positives | C3, C5, C6 |
| FS-0 | Connection gate | C2, C6, C7 |
| FS-1 | Coding loop and real-project engineering | C1, C3, C4, C5 |
| FS-2 | Terminal/process development capability | C1, C3, C4, C5 |
| FS-3 | Git/GitHub including disposable remote push | C1, C3, C4, C5 |
| FS-4 | Vercel development-only administration | C1, C3, C4, C5, C8 |
| FS-5 | Supabase account/scope and disposable project | C1, C3, C4, C5, C8 |
| FS-6 | Environment and secrets workflow | C1, C3, C4, C5, C8 |
| FS-7 | Semantic SaaS navigation and target verification | C1, C3, C4, C5, C8 |
| FS-8 | Failure diagnosis and recovery | C1, C3, C4, C5 |
| FS-9 | Flagship multi-service workflow | C1, C3, C4, C5, C8 |
| MULTI-01 | Per-client authenticated principal and revocation | C1, C2, C3 |
| MULTI-02 | Complete foreground resource conflict coverage | C1, C2, C3, C4 |
| MULTI-03 | Task-wide leases and resource snapshots | C1, C2, C3, C4 |
| MULTI-04 | Long-running job/process lifetime ownership | C1, C2, C3, C4 |
| MULTI-05 | Actual two-client concurrent acceptance | C1, C2, C3, C4 |
| JOBS-01 | Durable task journal and resumable work | C3, C4, C7 |
| JOBS-02 | Uncertain effects, journal corruption and safe retries | C3, C4, C7 |
| AUTO-01 | AI-independent deterministic email/download templates | C1, C4, C5, C6 |
| AUTO-02 | Human command path independent of AI-private denial | C1, C2, C3 |
| AUTO-03 | Schedules, events, conditions and saved routines | C1, C4, C5, C6 |
| AUTO-04 | PWA forms, history and no-AI action endpoint | C1, C4, C5, C6 |
| REMOTE-01 | Continuous FrameSource and display discovery | C1, C2, C3, C5, C6, C7 |
| REMOTE-02 | Native input, coordinate mapping and cleanup | C1, C2, C3, C5, C6, C7 |
| REMOTE-03 | Encrypted viewer and one-time pairing | C1, C2, C3, C5, C6, C7 |
| REMOTE-04 | Human/AI collaboration and handback | C1, C2, C3, C5, C6, C7 |
| REMOTE-05 | iPhone cellular, PWA usability and private file transfer | C1, C2, C3, C5, C6, C7 |
| REMOTE-06 | Thin independent cloud control plane | C1, C2, C6, C8 |
| PERSONAL-01 | Password brokerage and legitimate provider auth handoff | C1, C3, C4, C5 |
| PERSONAL-02 | Owner remote phone approval and recovery | C1, C3, C6, C7 |
| PERSONAL-03 | Ordinary email and attachment verification | C1, C3, C4, C5 |
| PERSONAL-04 | File/archive/download/app/Finder/settings utilities | C1, C3, C5, C7 |
| PERSONAL-05 | Remaining integrations: calendar, research, docs and account context | C1, C3, C4, C5 |
| PERSONAL-06 | FaceTime, Messages and media convenience backlog | C1, C3, C5, C7 |
| PERSONAL-07 | Optional local TOTP broker | C1, C3, C4, C5 |
| DIAG-01 | Permission, helper, mode, account and updater diagnostics | C2, C3, C4, C7 |
| QA-01 | 100+ task personal qualification and reliability soak | C8 |
| COMM-01 | Guarded executor and external-effect mediation | C1, C3, C5, C8 |
| COMM-02 | Installer/updater, enrollment and device recovery | C1, C3, C7, C8 |
| COMM-03 | Organization administration, commercial policy and self-hosting | C1, C3, C6, C8 |
| COMM-04 | Billing, marketing, paid pilot and external review | C1, C3, C6, C8 |
| EXP-01 | Windows agent | C1, C5, C6, C7 |
| EXP-02 | Optional native iOS/iPadOS client and local AI | C1, C5, C6, C7 |

## Next implementation order

Repair the existing highest-priority privacy failures first. As that work is integrated with Trusted Owner, establish the shared actor-aware validated action boundary and one authoritative runtime; do not route a human PWA through an AI-only privacy gate. Add the task/receipt protections required for safe effects and concurrency, then resume the original full-stack cloud benchmark. Build the complete PWA/remote-media experience after those gates, and commercial enforcement only after real personal value.

**Conclusion:** this is a viable base to evolve, not a foundation already complete for the whole roadmap. Targeted consolidation can preserve the useful code and reduce the risk of a later broad rewrite. The size of future refactoring cannot honestly be guaranteed before the missing native, durable-job and guarded execution paths have been proven.

No live service, owner mode, cloud settings or runtime source changed during this supplement. It records architecture and mocked observations only.

## Latest foundation repair checkpoint

[The repair checkpoint](FOUNDATION-REPAIR-CHECKPOINT-2026-10-15.md) records the integrated local batch: 240/240 tests plus eight repeated privacy/coordination runs, with Windows platform logic tested on Mac only. Earlier findings remain preserved; targeted local repair progress does not assert installed completion. Windows native automation, owner activation, real multi-client cloud workflows and commercial containment remain outstanding.
