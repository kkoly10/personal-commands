# Windows existing-fleet cold adoption — draft source qualification

## Why this repair exists

An existing Windows companion can be connected in owner-selected Full Control while `system.health.supervisor` is null. The legacy `start-device.mjs` then runs `cloud-device.mjs` directly because the installed `fleet-updater/bootstrap.json` is absent. Installing the signed application source alone does not enable the supervised fleet update path. A missing `RUNTIME-OVERLAY.json` reports `runtimeProvenance: unrecorded`, but does not itself disable commands or fleet updates. `system.health.updateReadiness` is shadow evidence; its `STABLE_TRANSPORT_NOT_INTEGRATED` reason is not an additional runtime update gate.

## Proposed transaction

`app.fleet_adopt` accepts one owner-authorized offer path, exact offer SHA-256, account ID and stable operation ID. It is defined only for Windows and **not advertised or callable by the ordinary loaded configuration**: `loadConfig` does not set `experimentalFleetAdoption`. The fixed handoff never accepts a command string. A same-user Task Scheduler registrar stages the exact offer, old task XML and definition hash, an independent adoption task, and a five-minute `StartWhenAvailable` watchdog before the connected worker can be stopped.

The adoption runner requires the old paired task, its same-user principal, current Full connection, unchanged owner controls, and a caller independent of the retiring agent process. It disables and confirms the old task has stopped before a signed-offer/executable-tree preflight or bootstrap publication. It records the expected bootstrap SHA-256, source commit, release digest, tree digest and device identity durably before committing. It starts the unchanged task definition under the supervised bootstrap, then checks the exact signed release and connection. Before a new worker starts, it can roll back only the exact unstarted bootstrap and then requires a fresh legacy PID and post-restart heartbeat. After an uncertain start, selection, dispatch, custody, owner-control change, or changed task, it retains evidence for explicit recovery.

The watchdog is independent of the retiring agent. At its trigger it checks the exact task and owner, current controls, selected work, and real process generation. A supervised result requires two stable samples of the task, monitor, child process, device, and signed digests. An unconfirmed outcome can restore the previous connection only after proving the cold rollback boundary; otherwise it emits `recovery_required` without deleting selected work. A lost Task Scheduler acknowledgment retains the same operation key so a later call can reconcile its receipt.

## Qualification so far

- Focused local Node tests cover Windows preflight/commit/unstarted rollback, signed-offer and tree refusals, owner controls, retained history, exact handoff arguments, lost acknowledgment replay, provider/registry gate and companion packaging. The platform-specific real Windows package test is explicitly skipped on macOS.
- On the owner Windows desktop, the three PowerShell scripts parsed with Windows PowerShell 5.1. Temporary same-user Task Scheduler fixtures showed that the adoption child survives launcher exit and a five-minute one-shot `StartWhenAvailable` watchdog has the expected enabled trigger and execution limit.
- Exact candidate PowerShell function definitions passed 23/23 checks against owned temporary Windows fixtures: exact signed digests, stale PID/heartbeat, changed task and owner, Stop/privacy, selected work, and actual child-process liveness/parent/generation refusals. A separate inert, uniquely named task showed its normalized definition is unchanged across Disable/Enable. The temporary task was removed and the owned fixture folder recycled. These fixtures did not invoke the real `Personal Commands Device` task or protected connection state.

## Release decision and remaining proof

This is a **draft source repair**. The ordinary configuration keeps `app.fleet_adopt` unavailable; no live Windows connection has been adopted by this branch. A source merge could package dormant scripts without changing current agent behavior, but it would not close the existing-fleet update gap. Before enabling the control or installing it for live adoption, run a full disposable native Windows transaction using an actual signed offer and installed tree: success, pre-start rollback, lost start acknowledgment, runner termination after stop, watchdog recovery after power loss/restart, changed task/owner control, and selected-work refusal. Read back the exact installed source and connection on each target. Preserve the old release and task XML for rollback.

The existing desktop was left connected and untouched during this qualification. `SCOPE-082` records this pending acceptance; no publication or installed claim follows from this draft.
