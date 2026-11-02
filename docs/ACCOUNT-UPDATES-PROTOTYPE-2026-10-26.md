# Account-wide updates without interrupting work — development prototype

October29 continuation: [adversarial repairs and real runtime integration](ACCOUNT-UPDATES-REPAIR-AND-INTEGRATION-2026-10-29.md), reconciled SCOPE-077. Original SCOPE-065/source acceptance below is historical. Source qualification, installed delivery and public distribution remain distinct.

## Owner clarification and scope

**There are no customers.** Komlan confirmed this on October 26, 2026. Personal Commands is being developed and tested on the owner's computers and cloud development resources. First solve consistent updates for this one enrolled account. Cross-account/publisher-wide distribution is a later phase, not an existing deployment audience or a reason to avoid authorized experiments.

Base: `1047e70e2f6db66cfa79eed2d32ef5af5bfab7c6` (main after PR 45). Worktree: `PC-Account-Updates-20261026`; branch: `prototype/noninterrupting-account-updates-20261026`. Preserve the newer Windows signed-driver, remote-control and connection changes already in that base. This slice does not replace a live agent, change cloud polling, or reconfigure an installed OS service.

The current implementation is an **executable, isolated prototype**, not a deployed fleet updater. It uses real signed fixture metadata, real downloads over loopback HTTP, real versioned child processes, durable files and a persistent TCP client. It is not just a state diagram, but it does not yet integrate production AgentRuntime resource ownership or the deployed cloud API.

## Architecture decision

Receiving an update must never mean restarting the agent. Split the product into three layers:

```
Owner release publisher / account-scoped release channel
                 |
          signed offer + artifact references
                 |
Stable connection supervisor (pairing, heartbeat, queues, update journal)
                 |
       generation/authority admission gate
                 |
Versioned execution worker A ------> versioned worker B
     finishes existing work            preflight first,
     retains owned resources          effects only after promotion
```

The stable supervisor owns the cloud connection and recovery channel. Routine execution-worker updates do not stop it. The prototype proves this shape with a persistent TCP connection: the same connection ID and supervisor PID survive actual old/new worker PID changes. This is a fixture-level continuity result, not a claim that the current installed monolithic service already supports that handoff.

Existing `DeviceWorker` and `AgentRuntime` currently share a lifetime. `startRuntimeCloudWorker()` dispatches into the same runtime, and `windowsCloudRuntime()` constructs the runtime used by that worker. The current source has no complete cross-process effect-ownership and resource-migration protocol. Adding a timer that invokes today's stop/start installers would therefore not satisfy the owner's requirement.

## Publish once; let each enrolled computer activate safely

For the first real-account rollout, a central approved release contains platform/architecture-specific artifacts, the exact source revision, protocol/state compatibility, a monotonic release sequence, expiry, required component/configuration versions and an explicit owner-account/device audience. Agents receive this via the existing authenticated outbound connection, with periodic reconciliation on reconnect. A Git merge is not publication, and an offer is not evidence of installation.

Each device reports desired release, actual running release, staged release, update phase and a structured deferral/failure reason. An offline device catches up when it returns. A busy device stages the release but keeps the old worker running. Neither an arbitrary delay nor a central 'force' flag may kill work to achieve version uniformity.

The prototype's signed envelope deliberately uses `owner-development-prototype`, fixed fixture package kind, pinned ephemeral test public keys, bounded payloads, exact account/device matching, platform/architecture matching, expiry and anti-downgrade/equivocation checks. It only downloads from an explicitly supplied localhost fixture origin and refuses unmarked installation directories. There is no generic remote-code install endpoint, production signing key, or new MCP action.

## Activation protocol and race prevention

1. **Receive/verify.** Reject untrusted, malformed, expired, wrong-account/device/platform, incompatible or downgraded metadata before downloading. Store the highest accepted sequence independently of whether download succeeds.
2. **Stage.** Download into a separate content-hashed package location with exact size/hash checks. The active worker and its work remain untouched. Revalidate the staged bytes before executing a candidate.
3. **Wait for a safe point.** Observe authoritative local resource leases, not merely cloud request count. A finished `process.start` tool request can leave an interactive child alive. Browser/human-control sessions, downloads, document jobs, maintenance, whole tasks and uncertain effects also matter.
4. **Preflight without effect authority.** Launch the candidate in an isolated probe mode. Verify its actual PID, version, protocol, required capabilities and configuration. It must not enroll a second cloud device, acquire live task resources, or execute ordinary commands during preflight.
5. **Close admission atomically.** Recheck activity and take a generation fence without an async gap. Existing work must be finished; newly arriving commands queue with their original IDs. Health and control traffic remain available. Resource acquisition cannot slip between the idle check and switch.
6. **Journal, select, recheck.** Persist transition intent, switch the verified selector, verify candidate health again and recheck Stop/privacy/authority epochs. Missing viewer/media readiness prevents a 'fully ready' result.
7. **Commit the new generation.** Only after verified publication may queued work execute on B. Commands remain bound to exactly one generation; original operation IDs and receipt history survive the switch.
8. **Retire A separately.** A failed graceful retirement must never roll back B after B is available for new effects. Report a retirement problem and retain the old process handle for controlled cleanup. No broad process termination.

The prototype originally had that retirement/rollback boundary defect; the first adversarial run reproduced it. It also exposed a cleanup-harness defect after the deliberately failed stop. Both are corrected and the original failed log is retained.

## Busy does not mean idle merely because no tool call is active

The production integration must collect leases from process/terminal management, browser sessions and human viewer ownership, downloads, documents, maintenance broker, active tasks/routines, idempotency journals and delivery reconciliation. All request entry points—including local MCP and human/web access—must use the same admission boundary. Unknown or unreadable resource state means defer, not assume zero.

The prototype tests these categories as explicit leases. It does **not** claim to migrate real browser CDP state, live shells, OS process jobs or maintenance requests across real installed AgentRuntime generations. Initially defer while such resources exist. Later introduce narrowly qualified resource handoff, but do not run two unrestricted runtimes against the same profile or task journal.

Updates to the supervisor itself, privileged broker, OS drivers, or the operating system require a separate class of maintenance transition. Do not advertise an impossible unconditional same-socket guarantee for machine sleep, network failure, an OS reboot or arbitrary supervisor replacement. The requirement here is that **a routine offered execution-worker update must not cause those disruptions**.

## Recovery and operation truthfulness

The journal records queued, intent, completed, not-started and unknown operation outcomes. Persist intent before IPC dispatch. A lost reply after a file effect is unknown, not automatically re-executed. A crash between selection and verification leaves a recovery checkpoint; startup refuses new work until the actual selected artifact/worker is reconciled. Recovery changes executable selection/state metadata, not the owner's credentials, permissions or previously completed task effects.

Before the new generation is published to ordinary work, candidate failure can restore the still-running A worker. After publication, rollback is not a blanket 'restore old state' action: any effects on B must first be reconciled. The prototype tests real coordinator exits at pre-selection, post-selection and post-effect/pre-receipt checkpoints. These intentionally injected crashes are distinct from normal update-continuity tests.

The prototype reuses `DeviceAuthority` for a kernel-released isolated coordinator mutex and `atomicPrivateWrite` for file publication. It is not a certified power-loss filesystem protocol. Abrupt process-exit tests do not establish correctness under every hardware/filesystem failure.

## Two phases, not a premature customer platform

**Phase 1 — owner's account:** local prototype; native tests on available Mac/Windows; shadow readiness on actual agents; adapt stable connection supervisor and all resource gates; one explicit bootstrap at a safe idle point; then a controlled central release to the owner's enrolled devices. No installed agent may be declared updated without source/configuration/capability readback.

**Phase 2 — later publisher-wide release service:** add independently scoped enrolled-account authorizations, signed release channels, durable publisher key management/rotation, compatible N/N-1 cloud protocol, revocation, staged rollout and pause controls. Release visibility is not permission to execute arbitrary commands on another account. The one-account prototype must not be silently presented as multi-tenant delivery.

## Test strategy and limits

Core scenarios: long operation while a package downloads; unchanged client socket and supervisor PID across worker replacement; seven categories of resource lease; new command at the admission boundary; activity during preflight; failed candidate health after selection; failed old-worker retirement; download corruption/oversize/unavailability; wrong signer/account/device/platform/protocol/state; expiration at activation; concurrent duplicate offer; superseded staging; Stop/privacy changes; required browser-media configuration; operation replay; lost acknowledgement; durable receipt recovery; actual process crashes; duplicate coordinator; invalid roots and journal corruption.

The prototype requires no new dependency or installed privileged service. `agent/src/updates/prototype-*.mjs` is imported only by its tests and opt-in demonstration. No deployed startup or tool registry imports it. Linux uses the same portable JavaScript in a possible later native test, but a managed cloud browser capability alone does not authorize shell execution on its server.

Run from the repository root with the installed supported Node:

```
node --test --test-concurrency=1 agent/tests/account-updates-prototype.test.mjs agent/tests/account-updates-recovery.test.mjs
```

All generated effect files and package copies are under marked fresh `pc-update-fixture-*` directories. Tests remove only those fixtures; they never target the owner's installed agent tree. Passing tests certify these bounded cases, not zero bugs or universal exactly-once execution.

## Primary design references

- The Update Framework, signed roles/metadata, expiry and target hashes: https://theupdateframework.io/docs/metadata/ . The prototype uses a minimal pinned Ed25519 test envelope; it is **not** a full TUF implementation or a substitute for release key rotation.
- Envoy hot restart describes initializing a new process before draining the old one, and explicitly notes limitations including Windows support and connections not being transferred: https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/operations/hot_restart . This design borrows the separation principle; it does not install or depend on Envoy. Our portable prototype keeps its supervisor connection in place instead.

## Verification record

Evidence is in `docs/evidence/2026-10-26/account-updates/`. Source revision, native results, actual scenario metrics, original failures and rollout status are recorded there as work completes. No claim of deployed automatic updates is made by this document.

### Final adversarial boundary review

Two additional red regressions reproduced ordinary operation-ID collisions with inherited JavaScript property names and an overly optimistic status field. Receipt lookup now uses own properties, and status explicitly says live cloud continuity is not verified; only the independent persistent-socket experiment establishes its bounded continuity result. The opt-in demo also refuses an existing output path before creating a new run and removes its claim after successfully saving evidence. Three added boundary cases passed locally; the complete updated selection is being repeated on the native targets.

## Final native prototype acceptance

Tested implementation checkpoint: `3df52e04005a872b9770d84b6f6491eb188c668a`. The concluding evidence/documentation commit does not change its implementation.

| Actual test machine | Prototype cases | Failed | Skipped | Standalone continuity demonstration |
| --- | ---: | ---: | ---: | --- |
| Mac, komlans-MacBook-Air.local, Node 26.7.0 | 39 | 0 | 0 | Passed |
| Windows 11, DESKTOP-GK1O0VJ, Node 24.15.0 | 39 | 0 | 0 | Passed |
| Windows 10, DESKTOP-MROET3A, Node 24.15.0 | 39 | 0 | 0 | Passed |

The final complete Mac agent suite passed **1,044 tests, zero failures, 159 explicit skips** (1,203 total). The separate source/native-build consistency check passed for **459 JavaScript modules**, with pinned dependencies unchanged. The focused selections overlap the full suite and are not a customer-task success rate. No full Windows agent-suite rerun is claimed in this prototype slice.

Each standalone native demonstration retained one actual TCP client connection and supervisor PID while replacing its fixture worker PID. It recorded 13 health observations, zero unexpected connection closures, exactly two unique file effects, an old operation completed on v1, a request queued during activation completed on v2, and replay returned the prior receipt without another write. The package was staged while old work was active; a simulated human-browser resource lease deferred activation even after that work finished. Every final demonstration confirmed its temporary fixture directory absent and zero remaining fixture children.

The central-publication test distributed **one signed offer to three isolated same-account supervisors**, with one busy target and one target catching up after delayed polling. This is deliberately distinguished from the three physical-machine native runs. No release was pushed into the actual installed agent fleet, and the live Vercel/cloud transport was not replaced with this test TCP server.

Eleven prototype/helper file hashes independently matched across the Mac, Windows 11 checkout and Windows 10 test-source copy. Windows 10 had no usable noninteractive private-repository login; that failed fetch was retained as an observation. Only the owner-authorized source files were copied through the already-connected Personal Commands transport to a new Documents test directory. No GitHub token, login, OS permission or credential was installed or exported.

Final health reads still reported the original installed agent processes for this task: Mac PID 53668 on 3f49c1e; Windows 11 PID 1948 on f30ca0a; Windows 10 PID 1812 on d8e6b71. All were connected, Full mode, Stop inactive. Those are installed product versions, not the prototype revision. No installed process was restarted by this work.

### Preserved failures and corrections

- The first prototype run exposed rollback after failed old-worker retirement and a cleanup-harness assertion. Its bounded runner deadline is retained as a failed attempt, not a natural completion. The corrected tests and final demonstrations all completed naturally.
- The final boundary review reproduced operation-ID collisions and a readiness field that implied more evidence than it provided. Both were corrected with regressions. Connection continuity is now established only by the actual test client, not asserted by status metadata.
- The demo refuses an already-existing evidence output before executing a new run. Completed output claims are released without deleting the evidence.
- A combined Mac demo/source-check command exceeded its outer 30-second deadline after the demonstration had saved a passing result. The actual evidence was reconciled; only the read-only source check was rerun under a separate bounded process and passed. No demonstration effect was repeated to recover that response.
- The new worktree initially lacked native build outputs; those were compiled only in the isolated checkout before the full source checks. No installed native helper was replaced.

### Release review and next integration gate

**Prototype accepted; live rollout not enabled.** The next work is not more hypothetical customer infrastructure: bind this mechanism to the owner's real DeviceWorker connection and all actual resource admissions, run a read-only/shadow readiness comparison, then bootstrap the stable supervisor on one explicitly idle owned device and prove the real cloud path stays available across a routine worker update. After that, publish one approved owner-account release and verify every eligible owned agent reaches it without interrupting work. Cross-account distribution remains later.

The hosted Linux browser worker did not expose shell execution through its configured native capabilities and was not updated or given new access. Linux-native updater testing, real browser/process resource handoff, production signing/rotation, supervisor self-update continuity and cloud release-channel integration remain open. OS/network failures are not covered by the same-socket prototype result.

Final machine-readable review: `docs/evidence/2026-10-26/account-updates/verification.json`. Raw native Windows test logs remain at `C:\Users\Komlan\Documents\PC-Account-Update-Evidence-20261026`; the central review includes their exact hashes/counts, copied demo records, source-hash comparisons and fresh tool request identifiers. Mac logs, failed attempts and signed-fixture manifests are retained in the repository evidence folder.

### Concurrent main reconciliation

Main advanced through PRs 47 and 48 during this work. Those Windows administrator-setup and Mesh recovery changes are preserved from e84afcbd021df7e8ed17fc5ad403aba2bcfd5756. Their existing SCOPE-064 is retained; this prototype is now SCOPE-065. All eleven tested prototype/helper hashes remain identical. No new deployed runtime import references the prototype. The combined Mac suite is rerun separately; the native Windows results continue to describe the unchanged prototype/helper bytes, not acceptance of unrelated new Windows features.

### Combined-source final result

After preserving PRs 47/48, the full Mac suite completed naturally with **1,056 passed, zero failed, 161 skipped** (1,217 total). The final source check passed **464 JavaScript modules**, with pinned dependencies. These supersede the earlier pre-reconciliation complete-Mac counts. All eleven prototype/helper hashes remain identical to the native Mac/Windows accepted bytes, and the 39-case results on each platform remain unchanged. Final proof: `docs/evidence/2026-10-26/account-updates/reconciled-verification.json`. PR 49 contains the development-only README clarification, architecture, opt-in implementation and evidence; merging that source does not enable an installed updater.
