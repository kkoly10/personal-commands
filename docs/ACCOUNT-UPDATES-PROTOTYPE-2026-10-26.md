# Account-wide updates without interrupting work — development prototype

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
