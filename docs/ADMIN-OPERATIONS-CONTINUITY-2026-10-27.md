# Owner-authorized administrative operations and continuity

## Authority and observed boundary
The October 27 owner instruction requests recon, a challenged implementation plan, implementation, and native tests for remotely authorized normal/admin/network/driver/software work without recurring local UAC and without breaking the working connection. Routine operations shall reuse a legitimately enrolled administrator executor. A new privileged helper version still requires a legitimate one-time OS-authorized enrollment/update; ordinary tasks never manufacture elevation or launch consent prompts. UAC, secure desktop, Stop, Private Human, and existing authorization remain intact.

Observed Win10 target: DESKTOP-MROET3A, runtime d8e6b71, ordinary worker not elevated, existing fixed broker ready. Current broker lacks new driver/upgrade diagnostic source capabilities and cannot enable the disabled Intel wireless device. Only TP-Link Wi-Fi is connected, so no destructive network operation may precede a verified alternative. Win11 is a separate canary; Mac is the development host. Existing runtime/policy/configuration and all other worktrees remain unchanged.

## Ordered implementation plan
1. Reconcile origin/main 539c20a with all installed d8e6b71 repairs in an isolated branch, preserving native process ownership, TLS retry, protected lease receipts, and installer rollback. Freeze a baseline test report before feature edits.
2. Extend the existing protected maintenance contract with typed administrative operations. Start with exact-device network enable and read-only capability inspection; include inactive-device disable and exact noncritical service operations only behind observed-state guards. Keep hashes, host/device identity, immutable request fingerprints, owner-bound receipts and live Stop/Private checks at both runtime and privileged boundary. An unknown effect never permits replay.
3. Harden software/driver execution and elevated desktop action paths as individually qualified capabilities, not an unauthenticated generic privileged shell. Existing signed driver install/upgrade evidence source must remain compatible with old enrolled brokers. Active networking, boot-critical drivers, security protection, remote recovery and credential/consent screens need separate exclusions or verified transactions.
4. Install/update continuity: stage immutable candidate while original remains live; verify syntax/tests/dependency lock/native assets before cutover; snapshot existing enrollment/tasks/control state; a detached updater and independent recovery/readback must distinguish connected candidate, restored original and uncertain outcome. Never delete the last working release. An ordinary reboot necessarily interrupts transport; success is reconnection and resumed receipts, not zero outage.
5. Native Windows canary: validate parsers and positive/negative fixture effects, standard-token denial, wrong-target/replay/refusal, actual hub reconnection and update rollback. Run full local regressions. Do not promote source-only prototypes to the owner's only active connection.
6. Release review: explicitly separate implemented/tested/installed states, remaining one-time enrollment requirements and unqualified features. No public installer or production cloud change without a verified deployment step.

## Preimplementation adversarial pass
A1: Shell exit or input delivery does not prove a device/UI effect. Require independent PnP/service/window readback; no success flag when unavailable.
A2: The queue is user-writable. Do not introduce arbitrary elevated executable/script paths. Broader jobs need a protected cloud-signed capability ticket binding device, caller, request, arguments, lifetime and replay nonce. The existing ticket spike is not production qualified and must not be silently enabled.
A3: Disabling the sole live adapter severs remote access even if the command succeeds. Prefer additive enable; refuse connected/default-route/uncertain adapter removal. Broad network changes require make-before-break and independent rollback, not a caller boolean claiming safety.
A4: Service operations can target critical/security/remote components. Match exact identity and signed binary, refuse kernel/boot/security/connectivity dependencies, and never accept arbitrary ImagePath or command text.
A5: Old broker/new source mismatch must fail before dispatch without per-task UAC, while keeping existing plans working.
A6: Window/driver/service identity can change between observation and action. Revalidate immediately before the effect and bind postconditions; never broaden a failed exact match.
A7: Lost ACK, Stop, cancellation or restart after an effect must preserve attempted/unknown receipts rather than replay installation or toggle.
A8: Worker replacement can kill an installer in its own process tree. Preserve detached handoff and separate cutover/recovery journals. Fake-installer tests alone cannot certify owner-device continuity.
A9: Main misses installed Windows repairs. Reconcile both histories; installing latest main without this review is unsafe.
A10: Elevated UI and secure UAC desktop differ. Operate approved elevated application controls through an enrolled interactive worker; never automate security consent.

## Implementation and evidence
In progress. No owner-runtime deployment, privileged helper upgrade, network mutation or new administrative capability has yet been claimed installed.

Initial execution finding: a combined documentation-and-test shell invocation was refused by the existing command classifier. It did not run. Planning text is being written with the narrow filesystem tool; tests run separately. The policy itself is unchanged.

## Completed source increment — release review

Status: SOURCE_IMPLEMENTED; MAC_REGRESSIONS_PASSED; WINDOWS_NATIVE_FIXTURES_PASSED; NOT_INSTALLED_ON_OWNER_AGENTS. This is the first bounded administrative slice, not completion of the owner's entire unrestricted-computing goal.

### Reconciliation
The isolated branch `feat/admin-operations-continuity-20261027` merges main `539c20a` with installed Windows `d8e6b71`. The reconciliation baseline is commit `3e646df`; the initial feature checkpoint is `cbb3821`. Eight merge conflicts were reviewed; no unrelated worktrees or owner runtimes were overwritten. Old Windows process ownership, startup retry, privacy/Stop and installer handling are retained. The roadmap scope is SCOPE-069.

### Implemented
The existing enrolled maintenance contract now accepts a typed `admin_operation` with exact hostname and a canonical, fingerprint-bound operation:
- `network_adapter`: enable an exact signed adapter identified by PnP ID, display name and driver version. Disable is limited to demonstrably inactive non-default-route devices while another link exists; an active or uncertain link is refused.
- `service_control`: start/stop or set startup mode for an exact noncritical service whose display name, signed program and SHA-256 match. Require protected executable ancestors and service configuration, no running dependents, and reject OS/security/remote-connectivity components.
- `driver_package_remove`: remove an unused exact OEM driver package after exporting and hashing its backup. Reject present-device bindings, loaded/boot/system drivers, protected classes and force/uninstall/restart switches. Existing signed driver-install and protected-upgrade-diagnostic source capabilities remain reconciled, not newly installed.

The privileged worker, broker, setup/update asset manifests, readiness inspection and cloud tool catalog are wired together. An old enrolled helper refuses the new plan before dispatch; it never opens a per-task UAC fallback. Every action retains owner-bound receipts, observed readbacks, stable operation IDs and explicit uncertain effects.

### Adversarial corrections actually tested
1. Live permission revocation: the initial plan checked nested network/app-management permission only when starting. Four original regression tests failed. Central authorization now rechecks the exact admin operation on lease renewal, and cancellation occurs without redispatch.
2. A blocking native command could delay cooperative Stop checks. Three native original cases exposed missing independent supervision/trust boundaries. The broker now independently checks Stop, Private Human, cancellation, deadline, lease expiry and original worker identity. It uses only its retained child-process handle and records an unconfirmed effect on forced termination. The actual production watchdog AST block was tested against an owned disposable blocked Windows process.
3. A signed service executable is insufficient when its parent directory or service registry configuration can be replaced. The service guard now verifies those boundaries rather than trusting the final file alone.
4. Forged completion and cross-owner/cross-operation replay: typed postconditions, protected receipt identity and request fingerprints prevent declaring success from a generic exit code or replaying changed arguments.
5. Catalog/build drift: initial regression caught the old packaged contract and missing isolated Mac artifacts; catalog and build were corrected before the complete retest.
6. Test fixture drift: the first Windows installer run accidentally retained the old three-argument process launcher. The exact candidate dependency was added and verified by SHA-256, then all five handoff tests passed. This was a test-bundle error, not grounds for weakening execution policy. Initial failing evidence remains recorded.

### Final test evidence
- Full agent suite: **1,274 tests; 1,075 passed; 199 skipped; zero failed**, exit 0. Skips are platform/dependency qualifications, not passes. See `docs/evidence/admin-operations-20261027/full-agent-final.log`.
- Actual Windows admin parser/guard/standard-token/live-read-only/supervision tests: **11 passed; zero failed; zero skipped**.
- Actual Windows installer handoff suite: **5 passed; zero failed; zero skipped**. In the three process-lifecycle scenarios, both disposable installer and child survived launcher retirement and continued heartbeats; owner Stop, remote Privacy and normal exit cleaned up the owned processes. Repeated operation IDs did not duplicate launch; changed retries retained the receipt. These are fake-installer lifecycle tests, not real product update/rollback proof.
- Fresh Win10 check at 13:41 Eastern: TP-Link remains connected; Intel remains deliberately disabled with Code 22; live native script hash unchanged; all three owned fixture tasks were gone. The existing connection was not replaced.
- Evidence summary, source hashes and actual request/session identifiers: `docs/evidence/admin-operations-20261027/native-observed-results.json`.
- An attempted independent read-only Claude review did not run because its OAuth session was expired. No independent model-review completion is claimed. The adversarial passes and red/green tests above were performed directly.

### Deployment verdict and remaining gates
**NO-GO for replacing the owner's live agent/helper yet.** Source and fixture tests are green, but newly added administrator success paths have not been exercised through an updated protected helper. A real signed/staged agent upgrade, fresh hub reconnection, and deliberate rollback to the original release have not been qualified on a disposable enrolled Windows installation.

Next release gates, in order:
1. Build the complete Windows candidate from the reconciled commit, verifying its entire source/dependency/native manifest; do not assemble a partial mixed-version live package.
2. Perform one legitimate OS-authorized update of the enrolled privileged executor on a suitable canary. The existing older executor cannot authorize its own new unimplemented capabilities. This one-time installation/update requirement is distinct from recurring UAC per maintenance task.
3. Exercise a disposable service and reversible inactive network fixture through the real protected queue; independently verify postconditions, Stop, revocation, stale ACK and replay refusal under genuine administrative execution.
4. Execute real candidate install → verify new release and fresh hub connection → inject a failed candidate → verify original release restored and reconnected. Retain the old working release throughout. A reboot necessarily has a transient connection interruption; permanent-loss prevention requires a qualified independent recovery path.
5. Promote only after these pass. Then use the exact Intel AC3168 enable operation, verify a usable replacement network connection, and only subsequently isolate the TP-Link adapter for the OS upgrade.

Still outside this increment: generic MSI/EXE install/uninstall through the protected helper, elevated interactive desktop input, controlled system restart/reconnect workflows, network migration with automatic rollback, independent Mesh offline recovery, and general signed short-lived administrative job tickets. Secure-desktop consent, third-party tamper protection and provider authentication are not bypassed. UAC and owner controls were not disabled.

## Hosted CI admission finding after draft PR creation
Draft PR #62 was created and verified at source commit 571436d. Seven GitHub Actions jobs reported failure with zero job steps. Their actual annotations state that jobs did not start because recent account payments failed or the spending limit needs adjustment. This is a hosted-runner admission/billing limitation, not seven executed test failures. The exact annotations are retained in `docs/evidence/admin-operations-20261027/github-ci-release-review.json`. Hosted CI remains unqualified; no billing, spending limit, branch protection or workflow safeguard was changed. Local and physical-Windows results above remain separate evidence.
