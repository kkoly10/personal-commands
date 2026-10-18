# Foundational quality review — October 15, 2026

## Decision

**Keep the architecture, but do not release the combined prototype or enable the new owner profile on the strength of existing unit counts.** The design is suitable for personal-first development: one computer runtime, typed capabilities, separate authorization/session concerns and optional AI clients. The current implementation is not yet a proven safe, durable, low-friction full-stack personal agent.

This review found **10 reproducible code defects, 4 unfinished integrations and 2 limits on security guarantees**. Two code defects, F08/F09, violate the intended Private Human lifecycle and block rollout of the new combined behavior. All product findings remain OPEN. This change set repairs roadmap/readiness ambiguity and preserves evidence; it does not claim runtime remediation. The probes were selected after source inspection; their finding count is not an estimate of the failure rate on ordinary user tasks.

## What was actually examined

| Surface | Exact source | Verification |
| --- | --- | --- |
| Committed multi-client runtime | bfc12845bcb153559d453494b73cce5b22548e18 | Full local baseline: 127 tests; 126 pass, one native-helper skip; zero fails/cancellations |
| Owner-authentication WIP | a84f0ad9e70873919e21c5408e9422739127bb08 plus 107 captured text-source hashes | Full local baseline: 159 tests pass; zero fails/skips/cancellations; existing native-build artifacts copied only for isolated checks |
| Live Mac service | Fresh health at start, Developer mode, stop inactive | Read-only health; no install, Full activation, cloud mutation or two-client live test |
| New adversarial cases | scripts/audit-foundations.mjs against these isolated inputs | 16 targeted observations, zero probe errors; all mock or disposable/synthetic effects |

The two baseline counts must not be added together and advertised as a combined release. The native owner suite tests consistency and mock authority behavior; it does not demonstrate real owner enrollment, seamless noninteractive status checks, restart/reboot persistence, lost-device recovery or a finished approval UI.

The multi-client tunnel tests passed with pinned dependencies and isolated state in this review. The previous missing-dependency/test-hang observation is retained as history, not as a current reproducible tunnel defect. Neither result proves upstream transport availability or actual reboot recovery.

## Strengths worth preserving

The tool/runtime separation supports a single policy and orchestration path. Existing tests cover meaningful local filesystem/Git/idempotency/native-target behavior. The multi-client work correctly attempts independent resource concurrency rather than serializing all activity. The deterministic dispatcher requires a trusted adapter and registered templates rather than arbitrary executable steps. The owner WIP distinguishes a claimed profile string from a native trust probe. Existing human takeover and remote privacy epochs are useful components. None of these should be discarded in a rewrite.

## Readiness by foundation

| Foundation | Assessment |
| --- | --- |
| Product architecture | Coherent and extensible; personal priority remains clear once stale roadmap instructions are removed |
| Local code/test/Git engine | Strong historical demonstrations and reproducible local suites |
| Installed Trusted Owner | Partial separate WIP; activation/revocation/target wiring not proven as an installed product |
| Privacy lifecycle | FAIL in new synthetic expiry/in-flight cases; repair before rollout |
| Multi-client orchestration | Per-call prototype; whole-task/process lifetime, distinct principal and actual provider integration remain incomplete |
| No-AI workflows | Validated template dispatcher; no shipped PWA/trigger runner/durable job system; human path under privacy is missing |
| Secret handling | Audit input redaction and some surface protection exist; model-visible output boundary and false-positive controls incomplete |
| Recovery | Local process/tunnel tests exist; journal corruption/uncertain TTL and live restart/reboot still unresolved |
| Commercial hard guarantees | Deferred, not established by current host execution or writable hash manifests |

A numeric overall score would conceal these unequal risks. There is no evidence-based all-cloud PASS or >=95% real-task claim yet.

## Serial passes performed

1. **Source/roadmap authority:** inspected all worktrees; froze WIP; captured prior roadmap documents; found contradictory viewer-first, Developer-only and email-first instructions.
2. **Baseline verification:** ran all test files independently on each source; included tunnel tests; recorded raw counts/exclusions, source identifiers, timestamps and build artifact hashes.
3. **Authorization adversary:** exercised qualified CLI identity, total recipients, missing target/approval wiring, standing-rule precedence and native build-consistency limitations.
4. **Concurrency/privacy adversary:** exercised app-focus collisions, multi-step interleaving, process lifetime, private expiry, in-flight local privacy and human-vs-AI workflow routing.
5. **Recovery/secrets adversary:** advanced TTL, corrupted disposable journal, restored a synthetic signed approval, tested fake secret-like process output, and checked a normal inbox as a benign control.
6. **Review of the review:** corrected classification so known missing integrations and personal-vs-commercial threat-model limitations are not inflated into newly discovered implementation bugs. Repeated the diagnostic run after this correction.
7. **Roadmap implementation and re-review:** retained complete originals, mapped 1,169 list fragments into 59 workstreams, added scope records with no displaced original work, corrected existing handoffs and added automated traceability/status validation. Final validation evidence is recorded separately when run.

This follows recommend -> adversarial pass -> implement -> adversarial pass again -> fix -> verify for the roadmap/evidence deliverable. For runtime bugs, implementation/fix/re-test remains the next engineering slice; do not falsely check it off because this report exists.

## Finding register

| ID | Priority | Type | Finding | Workstream | Closure |
| --- | --- | --- | --- | --- | --- |
| F01 | P1 | CODE_DEFECT | Qualified executable misclassification | AUTH-02, FS-4 | OPEN |
| F02 | P1 | CODE_DEFECT | CC/BCC excluded from outbound batch policy | AUTH-05, PERSONAL-03 | OPEN |
| F03 | P1 | INTEGRATION_GAP | Default owner runtime has no Git target resolver or usable approval route | AUTH-04, FS-3 | OPEN |
| F04 | P2 | GUARANTEE_LIMITATION | Build hash consistency is not publisher/signing identity verification | AUTH-07, COMM-01 | OPEN |
| F05 | P1 | CODE_DEFECT | Standing block is skipped for read-only actions | AUTH-03 | OPEN |
| F06 | P1 | CODE_DEFECT | App activation and foreground typing use different resource locks | MULTI-02 | OPEN |
| F07 | P1 | INTEGRATION_GAP | Foreground action sequences have no task-wide lease | MULTI-03 | OPEN |
| F08 | P0 | CODE_DEFECT | Private Human expiry automatically reopens AI access | PRIV-01, REMOTE-03, REMOTE-04 | OPEN |
| F09 | P0 | CODE_DEFECT | Local Private Human marker does not suppress in-flight result | PRIV-02, REMOTE-04 | OPEN |
| F10 | P1 | INTEGRATION_GAP | Human deterministic workflow is still routed through AI-only privacy gate | AUTO-02, REMOTE-04, PERSONAL-03 | OPEN |
| F11 | P1 | INTEGRATION_GAP | Background process lifetime outlives its resource lock | MULTI-04 | OPEN |
| F12 | P1 | CODE_DEFECT | Uncertain idempotency record expires into a fresh executable request | JOBS-02, PERSONAL-03 | OPEN |
| F13 | P1 | CODE_DEFECT | Corrupt idempotency journal is treated as missing execution history | JOBS-02 | OPEN |
| F14 | P1 | GUARANTEE_LIMITATION | Restoring a previously approved record permits second consumption | AUTH-06, COMM-01 | OPEN |
| F15 | P1 | CODE_DEFECT | Process output lacks a model-visible secret-redaction boundary | SEC-01, FS-6 | OPEN |
| F16 | P2 | CODE_DEFECT | Sensitive-screen detector blocks an entire ordinary mail domain | SEC-02 | OPEN |

### F01 — Qualified executable misclassification

**P1; CODE_DEFECT; OPEN.** Workstream: AUTH-02, FS-4.

Expected: Named and absolute-path forms of the same destructive CLI action receive the same denial.

Observed in isolated source test: `{"named":"AUTHORIZATION_REQUIRED","namedReason":"CLOUD_DESTRUCTIVE_ACTION","qualifiedAllowed":true,"mockedHandlers":1}`.

Relevant source: `owner:src/authorization/action-manifest.mjs`, `owner:src/runtime.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Normalize executable identity once before both policy layers and before dispatch. Resolve the same provider/target for bare and qualified executable paths; add representative alias and argument-form regressions.

Closure test: Named and qualified destructive fixture actions produce equivalent denial; no real cloud mutation.

### F02 — CC/BCC excluded from outbound batch policy

**P1; CODE_DEFECT; OPEN.** Workstream: AUTH-05, PERSONAL-03.

Expected: Total outbound recipients, including CC/BCC, determine batch escalation.

Observed in isolated source test: `{"actualRecipients":41,"countedRecipients":1,"decision":"ALLOW"}`.

Relevant source: `owner:src/authorization/action-manifest.mjs`, `owner:src/authorization/decision-engine.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Count TO, CC and BCC consistently, preserve account/attachment bindings and support owner-approved task budgets rather than creating repeated per-message prompts.

Closure test: 41 fixture recipients cannot be evaluated as one; ordinary single messages remain automatic under valid standing owner permission.

### F03 — Default owner runtime has no Git target resolver or usable approval route

**P1; INTEGRATION_GAP; OPEN.** Workstream: AUTH-04, FS-3.

Expected: An owner-known repository needs a wired trusted target resolver; unknown-target denial is correct, but routine use and exceptional approval need functional paths.

Observed in isolated source test: `{"code":"AUTHORIZATION_REQUIRED","reason":"EXTERNAL_TARGET_UNVERIFIED","approvalRequestTool":false,"mockedHandlers":0}`.

Relevant source: `owner:src/authorization/target-registry.mjs`, `owner:src/authorization/policy-gate.mjs`, `owner:src/registry.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Wire trusted repository/cloud target resolution in the runtime factory and implement a usable exceptional-approval route. Retain fail-closed unknown targets; do not downgrade policy to hide missing integration.

Closure test: Known registered test repo ordinary push can proceed automatically, unknown repo is explained, exceptional action can obtain and consume legitimate approval.

### F04 — Build hash consistency is not publisher/signing identity verification

**P2; GUARANTEE_LIMITATION; OPEN.** Workstream: AUTH-07, COMM-01.

Expected: Replacing helper bytes and a writable hash record must not establish native signer authenticity.

Observed in isolated source test: `{"consistencyAcceptedAsBuildVerification":true,"binaryExecuted":false}`. Hard-containment/commercial claim gap; not a claim that Secure Enclave was bypassed.

Relevant source: `owner:src/authorization/native-owner-authority.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Name the existing check build consistency, not trusted publisher verification. Add anchored code identity and isolated signer before commercial containment claims. Keep this distinct from the personal Trusted Host threat model.

Closure test: Tamper tests distinguish changed bytes, changed manifest, changed publisher and inaccessible signer. No claim that synthetic metadata bypassed Secure Enclave.

### F05 — Standing block is skipped for read-only actions

**P1; CODE_DEFECT; OPEN.** Workstream: AUTH-03.

Expected: Explicit standing block precedes ordinary read-only ALLOW.

Observed in isolated source test: `{"decision":"ALLOW","reason":"READ_ONLY"}`.

Relevant source: `owner:src/authorization/decision-engine.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Apply explicit standing hard blocks before the read-only ALLOW path, with defined precedence for narrowly exempt recovery health. Wire the persistent standing-rule manager separately.

Closure test: Blocked read remains denied; allowed ordinary reads work without repeated approval.

### F06 — App activation and foreground typing use different resource locks

**P1; CODE_DEFECT; OPEN.** Workstream: MULTI-02.

Expected: Opening/focusing an app cannot overlap a foreground UI transaction.

Observed in isolated source test: `{"bothHandlersStartedBeforeRelease":true}`.

Relevant source: `multi:src/coordination/resource-arbiter.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Unify resource classification for app activation/focus/quit and foreground typing/credential/UI operations. Keep headless downloads and unrelated repo work concurrent.

Closure test: An app-open fixture cannot overlap active typing; unrelated download remains parallel.

### F07 — Foreground action sequences have no task-wide lease

**P1; INTEGRATION_GAP; OPEN.** Workstream: MULTI-03.

Expected: Another client cannot interleave between field selection/fill and final submission without revalidation.

Observed in isolated source test: `{"trace":["A-fill","B-change-target","A-submit"]}`. Per-call ordering works; whole-task isolation is not implemented.

Relevant source: `multi:src/coordination/resource-arbiter.mjs`, `multi:src/runtime.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Add task-level resource leases or transactional tool bundles with revalidation of app/window/origin/account and submission context. Single-call FIFO alone is insufficient.

Closure test: No client can change the target between another task's fill and submit; no unnecessary prompts or global lock for unrelated work.

### F08 — Private Human expiry automatically reopens AI access

**P0; CODE_DEFECT; OPEN.** Workstream: PRIV-01, REMOTE-03, REMOTE-04.

Expected: Private state remains latched through viewer expiry/disconnect until explicit owner handback.

Observed in isolated source test: `{"before":"PRIVATE_HUMAN_ACTIVE","afterExpiryAllowed":true,"explicitHandback":false}`.

Relevant source: `multi:src/remote/session-manager.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Separate persistent private-state latch from expiring viewer credentials. Make explicit authenticated handback the only route back to AI access, including after expiry, revoke, reconnect and restart.

Closure test: Before and after viewer expiry the AI remains denied; only an authenticated owner handback clears privacy.

### F09 — Local Private Human marker does not suppress in-flight result

**P0; CODE_DEFECT; OPEN.** Workstream: PRIV-02, REMOTE-04.

Expected: A result started before local Private Human activation is suppressed before delivery.

Observed in isolated source test: `{"resultDeliveredAfterLocalPrivacyActivation":true}`.

Relevant source: `multi:src/runtime.mjs`, `multi:src/policy.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Unify local marker and remote mode state in an authoritative privacy generation. Recheck at result delivery, and mediate irreversible side effects at commit time. Observe brief on/off transitions, not only the final marker value.

Closure test: Pending result is suppressed after local privacy activation; tests also cover rapid transitions, error paths, cached results and multiple adapters.

### F10 — Human deterministic workflow is still routed through AI-only privacy gate

**P1; INTEGRATION_GAP; OPEN.** Workstream: AUTO-02, REMOTE-04, PERSONAL-03.

Expected: A separately authenticated human action remains available in Private Human; AI/automation remain denied.

Observed in isolated source test: `{"code":"PRIVATE_HUMAN_ACTIVE","mockedSends":0}`. No PWA endpoint exists yet; actor-aware human path is missing, not deployed broken email.

Relevant source: `multi:src/workflows/deterministic-engine.mjs`, `multi:src/runtime.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Introduce an authenticated actor-aware human command path beside AI/automation requests. A PWA client label is metadata, not proof of human authority.

Closure test: Verified human can execute a permitted no-AI fixture in Private Human; AI and unattended automation remain blocked.

### F11 — Background process lifetime outlives its resource lock

**P1; INTEGRATION_GAP; OPEN.** Workstream: MULTI-04.

Expected: A task-owned process retains the required project/target lease for its entire relevant lifetime.

Observed in isolated source test: `{"backgroundStillRunning":true,"secondActionStarted":true,"actualProcessesStarted":0}`.

Relevant source: `multi:src/coordination/resource-arbiter.mjs`, `multi:src/runtime.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Bind leases to task/process/job lifetime, and release only after relevant descendants, download publication and uncertainty are reconciled. Use isolated worktrees for independent editing.

Closure test: Returning from process.start does not release an ongoing protected task; cancellation/restart cannot silently orphan authority.

### F12 — Uncertain idempotency record expires into a fresh executable request

**P1; CODE_DEFECT; OPEN.** Workstream: JOBS-02, PERSONAL-03.

Expected: Uncertain external side effects require reconciliation, not automatic replay after TTL.

Observed in isolated source test: `{"freshReservationAfterUncertainExpiry":true,"actualEmails":0}`.

Relevant source: `multi:src/idempotency.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Retain uncertain-effect tombstones and a reconciliation state independently of ordinary result-cache TTL. External state verification, not a new operationId, resolves lost acknowledgments.

Closure test: Same uncertain operation remains non-executable after time advance until explicit verified resolution.

### F13 — Corrupt idempotency journal is treated as missing execution history

**P1; CODE_DEFECT; OPEN.** Workstream: JOBS-02.

Expected: Corrupt execution history fails closed for external side effects and exposes a recovery state.

Observed in isolated source test: `{"freshReservationAfterCorruption":true,"actualEmails":0}`.

Relevant source: `multi:src/idempotency.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Detect malformed/incomplete journal state and enter a recoverable fail-closed mode instead of silently discarding execution history. Add crash-safe append/checkpoint handling.

Closure test: Corrupted history cannot result in a duplicate fixture send; unaffected recovered records remain inspectable through safe diagnostics.

### F14 — Restoring a previously approved record permits second consumption

**P1; GUARANTEE_LIMITATION; OPEN.** Workstream: AUTH-06, COMM-01.

Expected: One-time receipt consumption is protected against stale local state restoration.

Observed in isolated source test: `{"firstConsumption":true,"secondAfterRestore":true,"signer":"synthetic-only"}`. Local state rollback test; same-account hostile-code containment is not promised in Trusted Host.

Relevant source: `owner:src/approval-store.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Design consumption lifecycle against stale backups/restores and signer/session/key revocation; document anti-rollback limits in personal mode and enforce stronger authority for guarded commercial mode.

Closure test: Restoring an approved record cannot be claimed one-time safe without independent consumption state; old receipt replay has a regression and a clearly scoped guarantee.

### F15 — Process output lacks a model-visible secret-redaction boundary

**P1; CODE_DEFECT; OPEN.** Workstream: SEC-01, FS-6.

Expected: Known secret-like output is removed before model-visible process results.

Observed in isolated source test: `{"syntheticMarkerReturnedUnredacted":true,"realCredentialsRead":false}`.

Relevant source: `multi:src/process-manager.mjs`, `multi:src/mcp-server.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Add output-boundary enforcement and secret-aware brokers for process output, files, errors and screenshots. Keep synthetic leak tests. Pattern redaction alone is not an absolute guarantee against arbitrary owner-authorized code.

Closure test: Known synthetic secret markers do not reach model-facing stdout/stderr/results; legitimate build logs remain useful. No real secrets needed for the test.

### F16 — Sensitive-screen detector blocks an entire ordinary mail domain

**P2; CODE_DEFECT; OPEN.** Workstream: SEC-02.

Expected: Normal mail inbox is not classified as a password-vault screen solely by provider domain.

Observed in isolated source test: `{"normalInboxBlocked":true,"reason":"SECRET_BROWSER_DESTINATION"}`.

Relevant source: `owner:src/sensitive-surface.mjs`. `owner:` references the frozen WIP hashes and portable source patch; `multi:` references bfc1284.

Remediation: Classify the actual password/vault origin or secret-bearing view rather than the whole provider domain. Include benign inbox/dev-console controls in the suite.

Closure test: Ordinary mail inbox passes classification; vault/secret pages remain blocked without leaking their content.


## Source-inspected acceptance gaps not counted as new reproduced bugs

Foreground-only snapshot checks do not cover every other visible window or the interval before a desktop screenshot. The native signer still needs real enrollment/revocation/persistence and policy-version-transition acceptance. No independently authenticated PWA/human endpoint or distinct ChatGPT/Claude credential path is deployed. Shared Git metadata between separate worktrees, task-scoped operation identity and real process descendant ownership need additional tests. The private/stop semantics must be unified across all adapters, including metadata and cached response routes. These stay on the ledger instead of being silently assumed complete.

## Adversarial assessment of the proposed remediation

Do not answer every failure by adding a prompt. Canonical identities, task leases, a privacy latch and durable receipts should reduce mistakes without repeated owner interruptions. A global queue would prevent useful parallelism, so isolate only conflicting resources. Conversely, a UI lock around each click cannot justify multi-step safety; hold or verify the transaction context.

Do not treat regex filters, hash consistency or local file permissions as a hard sandbox against arbitrary code running as the owner. For personal Trusted Host use, document residual authority honestly and broker high-risk surfaces. Commercial Guarded execution needs a separate enforceable boundary later, not an enterprise-sized prerequisite to testing personal utility.

Do not silently pass unknown targets or auto-retry uncertain effects in pursuit of a 100% score. Correctly resolve account/project/environment or reconcile the external result. Record blocked/unexecuted cases separately.

## Portable preservation and reproduction

Evidence is under docs/evidence/2026-10-15/. The owner WIP is preserved as a source-only patch against a84f0ad; checkpoint verification applied that patch to a disposable base and matched all 107 captured hashes. It includes no real .env, credentials or compiled binaries. The ignored snapshot is a convenient local audit input; the committed patch and manifest prevent dependency on an uncommitted worktree.

From the audit worktree, run `node agent/scripts/check-roadmap.mjs` for documentary integrity. Run `node agent/scripts/audit-baselines.mjs` when both declared source inputs and dependencies are available. Run `node agent/scripts/audit-foundations.mjs` to reproduce open findings: **nonzero exit is expected while defects/gaps remain**; it must not be reported as a passing safety suite. Native checks require the exact build dependencies/artifacts described in the manifests.

Raw evidence: [baseline summary](evidence/2026-10-15/baseline-summary.json), [foundational probes](evidence/2026-10-15/foundation-probes.json), [finding records](FOUNDATION-FINDINGS.json), [owner source manifest](evidence/2026-10-15/owner-source-snapshot.json), [owner preservation proof](evidence/2026-10-15/owner-checkpoint-verification.json).

## Next slice

Repair F08/F09 with targeted regressions first; then canonical policy/targets, complete recipient and standing rules, secret-output and uncertain-history handling, plus minimum task safety before concurrent use. Reconcile the owner and multi-client source into one candidate. Only then run legitimate native owner activation and resume original disposable cloud FS cases. No viewer polish, marketing, billing or enterprise roles should displace this work.

**No live service, Full-mode, cloud, real-email, push or deployment changes were made by this review.**

## Final review verification

After building the existing Accessibility helper only inside the isolated review worktree, the complete review suite passed **138/138** with zero failures, skips or cancellations. This includes the 11 new adversarial roadmap-integrity tests; all tunnel test files were included. Syntax/dependency-pin/native-build checks, filesystem/process self-test and roadmap integrity also passed. See [final verification evidence](evidence/2026-10-15/review-validation.json). These checks validate the review branch and old tests; the 10 newly reproduced runtime defects remain OPEN and were not included as passing acceptance claims. The separately captured owner suite remains 159/159, not a combined installed release.

## Scope clarification: architecture fit

This defect/evidence review was not a complete future-platform sign-off. See the [architecture fit supplement](ARCHITECTURE-ROADMAP-FIT-2026-10-15.md) for all-workstream dependency mapping, shared-boundary changes and three additional mocked compatibility observations. AF observations remain separate from F01–F16 and do not mark existing findings fixed.

## Latest foundation repair checkpoint

[The repair checkpoint](FOUNDATION-REPAIR-CHECKPOINT-2026-10-15.md) records the integrated local batch: 240/240 tests plus eight repeated privacy/coordination runs, with Windows platform logic tested on Mac only. Earlier findings remain preserved; targeted local repair progress does not assert installed completion. Windows native automation, owner activation, real multi-client cloud workflows and commercial containment remain outstanding.
