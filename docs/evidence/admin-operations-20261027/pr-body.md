## Owner request and scope
Close recurring remote-administration blockers without disabling UAC or owner controls, and qualify update continuity before replacing the working connection. This is **SCOPE-069, first bounded increment**, not completion of all admin/UI/software/reboot capabilities.

## Reconciliation and implementation
- Reconcile main `539c20a` with installed Windows `d8e6b71`, preserving installed startup, job ownership, lease, Stop/Private and installer repairs.
- Extend `system.maintenance.run` with exact-host, canonical/fingerprint-bound `admin_operation` variants: signed exact network adapter enable/inactive disable; signed/protected noncritical service control; unused exact driver-package removal after verified export.
- Protect connected/default-route/sole links, critical/security/remote services, present-device-bound and running/boot/system drivers. No arbitrary elevated command or force/uninstall/reboot flags.
- Wire runtime, protected broker/worker, installed-readiness detection, enrollment/update asset hashes and cloud tool catalog. Older enrolled helpers fail before dispatch rather than asking for UAC per task.
- Recheck nested network/app-management permission during authority lease renewal.
- Independent broker watchdog stops only its owned blocked worker on Stop/Private, expired lease, cancellation, deadline or parent replacement, preserving an unconfirmed effect.
- Validate service registry configuration and binary ancestors, not merely the final executable signature.
- Retain bounded native installer-error metadata without exposing arbitrary exception strings.

## Adversarial red → correction → retest
Original failing tests preserved for live permission revocation, missing independent blocked-worker supervision, and writable service configuration. Corrected native and JS tests pass. Initial Windows installer fixture accidentally retained an older three-argument launcher dependency; the exact candidate dependency was corrected and hash-verified, then all installer scenarios passed. No policy was weakened to force a test through.

## Actual verification
- Final full agent suite: **1,274 total; 1,075 pass; 199 skip; 0 fail**, exit 0. Skips are not passes.
- Physical Win10 native admin parser, guard, standard-token rejection, live network observation and owned-process supervision: **11 pass, 0 fail, 0 skip**.
- Physical Win10 installer handoff: **5 pass, 0 fail, 0 skip**. Disposable installer and descendants survived launcher retirement; heartbeats advanced; duplicate and changed retries reconciled; owner Stop, remote Private and normal exit cleaned up owned processes.
- All fixture-specific scheduled tasks were gone after tests. TP-Link remained connected; Intel remained Code 22; original installed native script hash was unchanged.
- Roadmap and diff checks pass.

Evidence: `docs/evidence/admin-operations-20261027/`.
Plan and release review: `docs/ADMIN-OPERATIONS-CONTINUITY-2026-10-27.md`.

## RELEASE HOLD — do not merge-and-deploy automatically
**No owner agent or privileged helper was replaced.** New admin success paths still require native qualification through an updated legitimately enrolled helper. Fake-installer survival is not proof of a complete real agent upgrade, fresh hub reconnect, or restoration of the old release. One-time privileged helper update requires legitimate Windows authorization; ordinary supported tasks should then avoid repeated UAC.

Remaining gates: complete immutable Windows package; protected-helper canary update and real scoped effects; actual candidate install/reconnect plus forced-failure rollback. Elevated interactive UI, generic software installation/removal, restart/resume orchestration and independent Mesh recovery remain unfinished. The attempted external read-only model review failed expired OAuth authentication and is not claimed completed.
