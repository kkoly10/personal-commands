# Personal Commands — architecture remediation order

Owner-approved direction, November 30, 2026. Read the original [33-finding audit](ARCHITECTURE-AVAILABILITY-AUDIT-2026-11-29.md). The numbers below are stable row-order identifiers in that audit, not the number of independent code changes. Corroborating probes do not add findings. Some findings overlap; assign each one a primary owner and verify its actual outcome after the underlying cause is corrected.

| Priority | Root cause | Audit IDs |
| --- | --- | --- |
| P0 | Lifecycle depends on graceful shutdown and confuses historic uncertainty, telemetry and live resource custody. | 1, 2, 7, 12, 31 |
| P0 | Core execution, optional reporting/updating, ingress and transport share avoidable failure domains. | 3, 4, 6, 19, 20, 23, 24, 30 |
| P0 | Durable state, commit boundaries and operation integrity lack consistent crash reconciliation. | 5, 8, 9, 10, 11, 15, 18, 26 |
| P1 (P0 where control or correctness is affected) | Live resource lifetime, retained history, locking and capacity are conflated. | 13, 16, 17, 22, 25, 32, 33 |
| P0 | Credential and control lifecycle is not consistently bound to admitted work and results. | 14, 21, 27, 28, 29 |

## Product outcome and design rules

Keep a single verified execution authority. Fresh exclusive native ownership and signed release verification remain mandatory. An interrupted operation's outcome may be unknown; retain its identity and replay fence, reconcile the affected resources, and never manufacture success. Historic uncertainty is not by itself live process ownership. Provide authorized diagnostics and independent work whenever the verified state permits it; do not weaken Stop, Private Human, revocation, native permissions, account/device binding or signature/anti-rollback validation to gain availability.

Do not introduce another provider, scheduler, database or authorization layer without a demonstrated need. Keep the existing local and remote transports as clients of the same execution authority. Optional services must expose their own pending/degraded/unavailable state instead of preventing verified core operation. For pre-login access, separately qualify an OS-supported background management plane; interactive desktop actions remain tied to their real user session and encryption/OS limits. Do not use auto-login as the architecture.

## Order of correction

1. Shared lifecycle and failure isolation: remove optional service failure from core startup, separate transport metadata publication from local execution, implement sound restart/cold reconciliation and truthful executor health. Prove a normal restart and an interrupted operation with an independent new operation on actual installed supported OS families. Keep historical unknowns and native authority intact. Explicitly retire unavailable optional providers from the owner's active path.
2. Durable execution state: use crash-safe exclusion/transactions, distinguish committed, missing and interrupted records, reconcile partial writes and receipts, and keep exact operation identity. Evaluate existing transactional mechanisms before selecting new storage; prove recovery rather than treating every journal failure as a reason to reset state or stop the entire endpoint.
3. Bounded resources and control plane: separate active work from retained history, reserve authenticated control/diagnostic capacity, remove phantom work, bound progress waits, clean completed metadata safely, and isolate independent automation. Verify actual saved artifacts, not just received bytes.
4. Credential/control lifecycle: make enrollment and renewal interruption-safe, ensure cancellation/revocation reaches all applicable admitted work, and keep result publication consistent with current authority. Preserve historical dispositions and avoid reviving revoked clients.
5. Native release and acceptance: qualify the integrated implementation in isolated native fixtures and then installed owner devices. Confirm signed rollback and reboot recovery; perform risk-directed network/endurance and commercial account/fleet tests before public launch. Do not block unrelated product development on speculative extra infrastructure, but do not advertise unqualified availability.

## Acceptance and evidence

The first source slice isolates the optional fleet reporting poller's initialization and gives it a bounded retry on its existing polling interval. Its reporting journal stays unchanged when invalid; it cannot fetch/activate releases until initialization is valid. The verified executor can continue independently. This addresses the reproduction for audit finding 3 only. It does not establish cold reboot recovery, independent local startup during every outage, or resolution of the other update faults. Keep the remaining findings open until corrected outcomes are observed. The owner fleet is not recovered by merging source.

Apply the revised product-first ADP: a small decisive test for each changed failure domain, relevant existing regressions, source-bound native evidence, then installed release verification. Avoid 33 bespoke recovery systems or an arbitrary test-count goal. The public launch gate remains closed.

### First source correction evidence — optional updater reporting

Candidate source b03c2f9a4e943a36f26540d534da1db5cbd41264. The existing host owns one updater; the updater's existing loop initializes/retries reporting independently, with initialization marked successful only after persistence. Invalid journal bytes remain untouched, no offer/feed is fetched until initialization succeeds, and update status is separately visible in host status and the existing connection telemetry. No additional scheduler, provider, permission, release trust or runtime is introduced. A corrupt journal is not automatically reset. The retry uses the normal bounded polling interval, with the existing stop/close owner.

- Corrected-behavior regression in installed-host.test.mjs: corrupt checksum in isolated reporting journal, old verified executor PID retained, actual independent local file write and a cloud-routed file write with controlled relay, update phase blocked/FLEET_JOURNAL_INVALID, no update-feed request, prior release channel and corrupt reporting bytes unchanged, clean fixture retirement.
- Corrected-behavior regression in fleet-updater.test.mjs: injected EIO before initial reporting rename, prior journal bytes preserved, not initialized, zero feed requests until the fault cleared, same updater retried and accepted a valid signed offer in the controlled fixture.
- Related suites: fleet-updater, fleet-updater-adversarial, installed-host, device-worker-concurrency, supervisor-status, supervisor-handoff. Mac 51 passed, 0 failed, 1 Windows-only skip; Windows GK1O0VJ 52 passed, 0 failed, 0 skipped (Node 24.15.0; exported exact candidate with matching locked dependencies, reused matching native QA helpers, verified hashes of three changed runtime modules and two test files). No live fleet restart or publication, no actual external update server or owner command modified.
- Documentary integrity passed. The original audit's row 3 has a tested source correction; it remains pending signed installed acceptance. All other findings remain open. Core release/identity/bootstrap faults are deliberately not treated as optional reporting errors. A corrupt reporting journal still blocks updating until valid state can be read; automatic reconstruction of damaged state and other update-transaction faults are separate remediation work.

Next: isolate cloud catalog publication from the local execution gate and define the shared cold-recovery lifecycle, using actual reboot and interrupted-work product acceptance rather than deleting historical records. Then integrate and sign a fleet release; explicitly track GK offline and any remaining installed acceptance blockers.
