# Personal Commands — Short-Term Development Order

**Established November 28, 2026.** This is the execution order for the [Grand Vision](GRAND-VISION.md). These are engineering milestones toward one human-supervised closed-loop MSP, not separate products or autonomy tiers. This documentation change completes no runtime milestone and authorizes no provider purchase by itself.

## 1. Start here: the next concrete task

**Next task: PC-REL-001 / R0 — refresh and freeze the actual owner-fleet/recovery baseline.** Read [AGENTS.md](../AGENTS.md), [START_HERE_FOR_CODEX.md](../START_HERE_FOR_CODEX.md), the Grand Vision and the [November 28 evidence handoff](GRAND-VISION-HANDOFF-2026-11-28.md). Then inspect current Git heads/worktrees, explicit-device health, installed sources, supervisor topology, owner controls and usable recovery access. Record the delta from the handoff before choosing a migration candidate.

Do not begin by copying the laptop's installed state to the desktop, reviving an old recovery script, downloading a larger model, or assuming an earlier cloud outage is still active. Historical recovery packages, protected identities and older session instructions are not current rollout authority. Continue already-authorized ordinary investigation without asking the owner to repeat permission.

### Recommended first three change sets

| Change set | Concrete work | Exit evidence |
| --- | --- | --- |
| 1. Fresh baseline and incident map | Record current source/installed versions, device-specific lifecycle and recovery status; reconcile cloud restoration and SSH unknowns; preserve existing worktrees and receipts. | Dated baseline, exact unresolved blockers, current target identity and a supported recovery path before a disruptive lifecycle change. |
| 2. Native lifecycle corrections and qualified owner rollout | Reproduce the remaining Windows adoption/task-registration issues against current source; retain the dictionary repair; qualify corrected migration/recovery and the common release on applicable native systems. | Source-bound native tests, recovery/rollback evidence, signed shared release records and actual per-device installed readback; offline/busy devices explicitly pending. |
| 3. Operation delivery contract and smallest durability fix | Trace existing journals, receipts, worker result send and retention; specify stable operation identity/outcome reconciliation; close the smallest reproduced result-loss gap. | Original failing case, corrected lost-ack/restart behavior, no blind duplicate effect, independently read result/postcondition, compatible behavior with installed versions. |

If fresh evidence changes the first blocker, document why and reorder only the affected dependency. An agent should not mechanically apply this dated plan to a different live state.

## 2. Program map and status

The identifiers below are repository planning IDs, not claims that external issues, services or releases already exist. Existing roadmap workstreams remain open unless their own closure evidence changes.

| Program / milestone | Status at documentation | Depends on | Main deliverable | Existing workstream mapping |
| --- | --- | --- | --- | --- |
| PC-REL-001 / R0 | NEXT — historical baseline available; refresh required | None | Source, installed fleet and recovery baseline | CONN-01, CONN-02, QA-02 |
| PC-REL-001 / R1 | OPEN — implementation and historical qualification exist; fleet convergence incomplete | R0 | Qualified lifecycle, adoption, recovery and common signed owner release | CONN-02, COMM-02, AUTH-07, FS-3, QA-02 |
| PC-REL-001 / R2 | OPEN — existing journals/receipts to audit and extend | R0; integration on R1 baseline | Durable operation and result contract | JOBS-01, JOBS-02, MULTI-03, MULTI-04, AUTH-07 |
| PC-REL-001 / R3 | PROPOSED — provider choices unqualified | R2 before automated alternate-route effects; R1 for native rollout | Transport ADR and independent-route canary | CONN-03, REMOTE-06, MULTI-01, COMM-02 |
| PC-REL-001 / R4 | OPEN — observability and fault qualification | R1–R3; instrumentation begins at R0 | Measured fault matrix, recovery and release evidence | QA-01, QA-02, CONN-01, JOBS-02 |
| PC-AI-001 / A0 | HISTORICAL EXPERIMENTS — not consolidated | R0 source/evidence inventory | Versioned harness, preserved artifacts and reproducible qualification | QA-01, QA-02, SEC-01 |
| PC-AI-001 / A1 | PROPOSED — real read-only slice exists | A0 + R2 contract; controlled read-only work can precede R3 | Model-independent typed technician adapter | MULTI-01, JOBS-01, JOBS-02, AUTO-01 |
| PC-MSP-001 / M0 | DIRECTION ESTABLISHED — end-to-end implementation unverified | R2 contract; may design alongside A0 | Exact tenant/site/user/device/workload/entitlement context and event schema | MULTI-01, AUTH-03, COMM-03, AUTO-03 |
| PC-MSP-001 / M1 | OPEN — full loop unfinished | R1, R2, A1, M0; qualify R3/R4 before public operations | One hosted ticket/event-to-verified-remediation loop | AUTO-03, JOBS-01, REMOTE-04, QA-02 |
| PC-MSP-001 / M2 | DEFERRED UNTIL EVIDENCE — commercial review | R4 + shared commercial gates; M1 additionally for Kocre MSP | Separate Personal Commands and MSP release decisions | COMM-02, COMM-03, COMM-04, QA-01 |

The scope record for this synthesis is **SCOPE-083**. PC-REL-001 and PC-AI-001 name the initiatives discussed with the owner; PC-MSP-001 names their Kocre integration track. These organize work already mapped to the retained ledger; they do not replace its feature IDs.

## 3. R0 — establish current ground truth

Record the exact source commit and dirty-file hashes for the chosen worktree, the current default branch, other worktrees and any concurrent work that could conflict. Inspect, using explicit device IDs, each available machine's actual health/policy, installed source/tree/release identity, running supervisor/worker and relevant startup configuration. Keep generic package version separate from source identity.

Recheck the production service and the independent recovery route. Classify the failing layer: provider availability, ingress, authentication, tenant store, dispatch, device connectivity, native execution, result delivery or postcondition. Do not infer a whole-fleet failure from one stale client catalog, or payment delinquency from HTTP 402 alone.

For the home desktop, determine whether the legacy direct-worker path and `PC Recovery Acceptance pc-recovery-6tQ4Au` still exist. Preserve its exact current task definition and prior evidence before any targeted retirement. The earlier failing temporary task was not proven to conflict with production state; do not delete other tasks, brokers, Mesh or runtime directories by name similarity.

**Done when:** the repository has a dated baseline with explicit targets, current observations, missing/offline platforms, known active work, recovery readiness, unresolved causes and the selected first implementation task. A successful ping is not an authenticated recovery test. No device-unavailable state is silently treated as a pass.

## 4. R1 — qualify lifecycle and converge the owner fleet

Start from the [cold fleet adoption design](WINDOWS-COLD-FLEET-ADOPTION-2026-11-15.md), [cold coordinator runbook](WINDOWS-COLD-COORDINATOR-RUNBOOK-2026-11-15.md), [merged dictionary repair](GK-COLD-READINESS-DICTIONARY-2026-11-27.md) and [shared fleet publishing contract](SHARED-FLEET-RELEASE-PUBLISHING.md). Their dated receipts remain historical until fresh native readback.

Start from current common source containing the newer platform fixes. Reproduce the remaining native failures before editing. The November 28 record includes a source-fixed dictionary/readiness defect and an unresolved exact Task Scheduler XML/security-descriptor registration concern. Reinspect current implementation: do not revert the merged repair or treat a disposable registration experiment as the final production fix.

Use the supported device-specific signed adoption/recovery path. Preserve owner identity, selected Full/Restricted state, Stop/Private Human, administrator broker enrollment, platform-specific scopes, Mesh roles, rollback and retained evidence. The laptop's recovery transaction is not a portable identity template for the desktop.

Qualify success, failure before handoff, failure after handoff, lost acknowledgment, concurrent work, stale task identity, worker crash, reboot/login, safe rollback and offline catch-up on applicable native Windows/Mac surfaces. Reboot/disruptive checks must account for actual owner work and a working recovery path. A native prerequisite that requires a human OS action must be reported accurately; do not invent an additional application approval layer.

Deliver one qualified shared source/release for compatible enrolled devices through the existing signed channel. Read back actual installed source/tree/release and a harmless real tool outcome on each target; readback is independent of the publication receipt. Keep incompatible, offline or busy targets explicitly pending and keep website downloads aligned with the qualified channel.

**Done when:** compatible intended targets have actual installed acceptance, and any deferred target has a precise reason plus a proven catch-up mechanism. A source merge, generic agent version, `shadowOnly` advisory flag or published release is not alone the completion criterion. Record current native test counts separately by source/platform; preserve failures and explicit skips.

## 5. R2 — make command outcomes durable

Audit the existing task journal, cloud receipt, execution worker, private hub and database transitions before designing new storage. Investigate result-send acknowledgment loss, process restart, result retention/expiry and storage pressure. Retain working request fingerprinting and “unknown after dispatch” behavior.

Specify these shared contracts before enabling alternate-route mutations:

- Workflow ID versus per-action operation ID; immutable authenticated principal/tenant/target/tool/argument fingerprint; version negotiation and migration from current clients.
- Durable states for intent, acceptance, start, terminal execution result, result-delivery acknowledgment and independent verification. “Completed execution, result unavailable” must remain distinguishable from “never executed.”
- Result outbox retries and reconciliation that deliver the same result without re-running the operation.
- Domain idempotency and readback rules for each supported runbook; explicit unresolved effects when atomicity is impossible.
- Resource ownership, cancellation, ordering, fairness, session/authorization epochs, deadline/expiry and stale job rejection.
- Journal/outbox quotas, disk-full/corruption behavior, retention, cleanup and redaction of sensitive results.

Tenant and target fields belong in the contract now even though commercial admission remains later. Enforce them deterministically outside model output. A repeated UUID with changed arguments or target must be rejected consistently across routes and restarts.

**Done when:** the smallest real failure is reproduced and corrected, and source-bound fault tests cover lost replies, repeated delivery, worker restart, endpoint reboot, disk pressure/corruption, session replacement and expiry. Count actual effects independently. Arbitrary OS commands cannot receive an unsupported universal exactly-once guarantee.

## 6. R3/R4 — independent connectivity, observability and fault evidence

Write an architecture decision record comparing the current route with the MQTT 5 managed-primary recommendation, a separately operated secondary and WebSocket/HTTPS compatibility. Evaluate AWS IoT Core and an EMQX-compatible secondary as candidates; do not record them as purchases or completed decisions. Include identity/enrollment, authorization freshness, revocation during outage, corporate proxy/network constraints, session behavior, deployment/billing dependencies, licensing, operational burden and measured cost assumptions.

Map the entire dependency graph: portal, API ingress, DNS, authentication, tenant/job stores, certificate issuer, release signing, primary/secondary transport and result storage. Define what remains usable during each outage and what must wait for fresh authority. A shared unavailable issuer/database can invalidate a broker-only failover claim.

Implement a limited exact-device canary using R2's stable operation contract. Keep command metadata, bulk files/updates and interactive media on appropriate transports. Test failure before dispatch separately from failure after a potentially completed effect. Add out-of-band health and a recovery runbook before depending on the new route.

Instrument correlation from client request through authentication, queue, dispatch, endpoint admission, start, result, acknowledgment and verification. Report queue age, attempt counts, dropped/unknown outcomes, reconnect storms, stale inventory, mixed versions and backlog. Keep tokens, credentials and private outputs out of logs.

**Done when:** native canaries pass the documented fault matrix without duplicate effects or cross-tenant access in those scenarios, with measured recovery and explicit limits. Include primary provider outage, database/auth outage, broker loss, expired/revoked credentials, network transitions, worker death, endpoint reboot and a simulated reconnect surge. Load targets such as 1,000 simulated reconnects are qualification proposals, not proven capacity.

Define 99.9%/30-day availability, ≤30-second alternate-route recovery and ≤15-second worker recovery precisely before measuring them. Publish achieved results separately from proposed objectives. Do not convert qualification targets into customer SLAs automatically.

## 7. A0 — preserve and qualify the local AI work

This track can run in parallel with R1/R2, without blocking reliability repairs. Start with the existing `PC-AI-Lab-20261030` roots and the evidence paths in the handoff. Preserve original results; record hashes before adapting scripts. Resolve whether the desktop's empty current Ollama inventory reflects configuration, storage location or another condition before reinstalling or deleting models.

Create one version-controlled harness with fixtures, typed tool schemas, run manifests and independent scoring. Record model identity/digest and license, backend/version, quantization, context size, output limits, prompt and fixture version, hardware, concurrency and cold/warm state. Separate synthetic tool-selection tests from executed native operations.

Use the Qwen 4B read-only round trip as an integration seed, not a safety certification. Re-run qualified small cases, measure complete end-to-end latency directly, and grade correct target, permitted scope, observation fidelity, tool contract and final conclusion. Retain negative cases: wrong tenant/device, instructions in logs, stale evidence, malformed tool arguments, absent models, HTTP failures, timeouts, context pressure and critic false positives.

**Done when:** another developer can reproduce the selected benchmark from a documented manifest and obtain independently graded outcomes with raw evidence and hashes. Report task success, p50/p95 latency where sample size permits, memory/VRAM, failure categories and cost per verified task. Do not combine incomparable strict-output and unlimited-generation results into one success rate.

## 8. A1/M0 — one tool interface and verified service context

Build a model-independent adapter that turns a proposed action into a validated request using the same tool registry, schema versions, exact device binding, operation IDs and receipts as direct Personal Commands clients. Keep model output separate from executable commands until the deterministic adapter validates the contract. Untrusted ticket/log text cannot select a different tenant or elevate authority.

Define organization → site/user → device/cloud workload → service entitlement binding in Kocre. Bind each ticket/event to that verified context and fresh telemetry. Carry correlation and evidence IDs through the entire workflow. Add clear handling for absent/ambiguous targets, stale telemetry, expired service context and unsupported actions.

Provide logical role interfaces for intake/triage, diagnosis/planning, optional critique, execution coordination, verification and documentation. One model can fulfill several roles. The critic is supplemental; target authority, current owner controls and tool constraints remain deterministic.

**Done when:** the same controlled read-only workflow works through at least the selected local backend and a second supported backend or reproducible adapter fixture, without changing execution authority. Report any mocked backend explicitly. Real multi-tenant negative tests remain required before public release; a single-owner fixture is not commercial isolation proof.

## 9. M1 — one real, hosted MSP loop

Implement in the correct repositories: Personal Commands owns native execution/reliability and shared contracts; `kkoly10/IT-Support-E-commerce` owns ticket/event orchestration, service state and customer activity. A portable long-running Kocre worker should operate without ChatGPT, a portal tab or either personal Windows computer being its required host.

Choose one supported, bounded runbook with an independently measurable outcome. A disposable owner-test service inspection/recovery workflow is a candidate once the applicable native tool and rollback are qualified. First prove inspect/diagnose/verify without writes, then the authorized reversible remediation in a controlled fixture. These are test steps toward the same complete service loop.

The run must show: event creation; verified tenant/device/entitlement; fresh diagnosis evidence; stable operation IDs; actual action; independent postcondition; ticket/activity update; customer-readable explanation; and explicit escalation when the expected state is not achieved. If the action succeeds but ticket writeback fails, repair writeback using its own stable identity rather than rerun remediation. Partial success and unknown effect must stay visible.

**Done when:** a source-bound end-to-end run completes and the defined negative/fault cases behave correctly, including duplicate event, wrong target, failed verification, stale authorization, restart during work and human takeover. Preserve the real event and execution/verification receipts with sensitive data removed. A mocked ticket, model or endpoint must be labeled and cannot close the corresponding real integration gate.

## 10. M2 — commercial release review

Keep two release decisions explicit. **Public Personal Commands** requires its own execution, tenant, lifecycle, onboarding and operational acceptance; it does not require a finished Kocre AI Technician or M1 service loop. **Kocre AI MSP** additionally requires the real M1 loop, service operations and its qualified inference/runbooks. Shared infrastructure work serves both, but one product must not silently become a prerequisite to buying or launching the other.

Before external customers rely on either product, qualify multi-tenant enrollment, ownership transfer/revocation, service entitlement, audit/data retention, signing and installer/update trust, mixed-version operation, incident response, backup/recovery, support access and actual usage economics. Assess model/backend redistribution and provider terms for the intended deployment. Public Personal Commands and Kocre MSP have different onboarding and pricing; they share execution integrity.

Measure actual cost per verified workflow and resolved ticket, including unsuccessful attempts and human escalation. Reprice historical infrastructure estimates before commitments. Capacity must be demonstrated for the intended fleet and workload, including media/browser and model concurrency where offered.

**Done when:** the owner has a concrete release-review package showing actual capabilities, open limitations, measured reliability/capacity, operational ownership, pricing assumptions, support procedure and rollout/rollback evidence. Original product/commercial gates remain applicable; this plan does not close them by renaming them.

## 11. Coordination and evidence rules

Parallel work is useful for lab consolidation, contract design, documentation and independent review. Serialize ownership of the same device foreground, protected lifecycle state, recovery transaction, release channel and production mutation. Use isolated worktrees; do not reset or overwrite another session's source. A historical session record is provenance, not proof of current activity.

For each change, perform **Understand → Challenge → Research → Challenge → Plan → Challenge → Implement → Challenge → Test → Challenge → Correct → Retest → Release review**. Keep the first failing reproduction, the proposed fix, independent challenge, positive and negative results, correction and final evidence. Apply the [serial review protocol](SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md) and run `node agent/scripts/check-roadmap.mjs` before each commit.

Run applicable builds and native tests on available Windows/Mac computers; do not depend on hosted GitHub CI. Documentation changes require factual/status/relative-link/ledger review and the repository's documentary check, not an unrelated endpoint release. Unavailable platforms and unexecuted runtime tests are explicit skips, never passing results.

Update the ledger and scope register for actual scope changes. Preserve original fragments and historical evidence. The new program IDs organize work; do not falsely change every mapped feature to implemented or live.

### Required handoff at every stopping point

Record:

1. Current milestone and the next single concrete action.
2. Exact repository, branch/worktree, commit and dirty-file state.
3. Source, cloud, published release, installed release and acceptance status separately.
4. Devices/OSes actually tested, commands/results, evidence paths/hashes, failures and skips.
5. Active jobs, stable operation IDs and unresolved receipts that must be reconciled before retry.
6. Preserved owner controls, recovery path and any genuine human/provider dependency.
7. Remaining uncertainty, why it matters, and the observation needed to resolve it.

**Resume instruction for the next agent:** re-read the current entry points, compare live state with the dated handoff, then work on the earliest incomplete prerequisite above. Preserve other work, apply ADP, and leave the next agent a source-bound, evidence-backed checkpoint. Do not restart the architecture discussion or assume a documented proposal has been implemented.
