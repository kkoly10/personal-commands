# Account updater repair and integration

The owner authorized applying the October29 adversarial review recommendations. This continuation preserves current main `8c4c4f1a9653bb89f429f7ebe743d76a5f13378a`, repairs the reproduced failures and progresses toward the real connection/runtime boundary. The reconciled ledger uses **SCOPE-077**; PR49's historical SCOPE-065 is retained in its original evidence and does not replace current main's distinct scope.

## Core repairs

- A selected worker's exit rejects undispatched work. Dispatched outcomes remain unknown. Explicit recovery reuses verified source, checks the Stop/privacy epoch across asynchronous work and never replays unknown operations.
- Failed candidate retirement remains tracked and prevents another activation until exact owned cleanup is reconciled. Failed initialization also retains its live worker and coordinator authority until shutdown is confirmed.
- Terminal receipts move to content-addressed files and immutable shard catalogs. A bounded checksummed root map stays in the main journal. Files precede journal roots; obsolete files are collected only after publication. Missing/corrupt receipts, catalogs or root entries refuse replay rather than make an operation look new. Unknown/in-flight outcomes are never evicted. Pending admissions are bounded before asynchronous lookup and protected from compaction.
- The demo observes activation rejection before its selection gate, bounds gate waiting, owns resources before bootstrap and attempts cleanup steps independently. Signed digest/URL fields require strings.

Windows lifecycle regressions pass **12/12**, zero skips, including270 actual fixture effects, archive replay/restart, missing metadata/file refusal, concurrent admission bounds, changed authority epochs, failed candidate retirement and failed initialization cleanup. Independent review passed three actual archive process-crash boundaries and final checksum corruption probes. Evidence preserves each tested source hash. The pre-checksum full selection is not relabeled as a final-checksum run.

An exploratory combined Windows selection passed70 tests while source work continued. Final immutable-checkpoint qualification will supersede that run. Native Mac qualification awaits the pushed frozen checkpoint. Process-crash tests do not establish machine/power-loss durability: prototype `atomicPrivateWrite` does not fsync its containing directory after rename.

## Real package and runtime integration

`release-offer.mjs` separates real platform archives from localhost-only MJS fixtures. It verifies a pinned Ed25519 publisher, account/device/channel audience, validity/sequence, protocol/state compatibility, trusted HTTPS origins, archive size/hash, source commit, inventory digest and a fixed child entrypoint. Staging streams bounded bytes without execution or replacement. Tree verification checks actual inventory and rejects `.env`. Expiry is rechecked after asynchronous work. Its17 Windows contract tests pass, including interrupted-stream cleanup and verified retry.

Actual AgentRuntime resource observation, an atomic idle admission fence and a stable DeviceWorker/child bridge are being implemented and independently reviewed. Candidate preflight, resource ownership, lost IPC/upload acknowledgement, original deadlines, privacy epochs, failed activation rollback and owned-child cleanup must qualify before installed bootstrap. Read-only readiness is never an activation permit.

## Delivery status

No installed agent, pairing, owner control or public download changed at this source checkpoint. Stable-supervisor bootstrap, authenticated release publication, installed busy/offline rollout, platform signing/public installers and customer distribution remain open. Their own source-bound qualification/readback is required; a source merge or fixture pass is not installed delivery.

Evidence: `docs/evidence/2026-10-29/account-updates/`.
