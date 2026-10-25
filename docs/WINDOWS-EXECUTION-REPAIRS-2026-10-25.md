# Windows execution repairs — 2026-10-25

Owner direction: fix the remaining Windows administrator-execution requirement, command-classification false positive and other discovered failures. Do not duplicate another agent's correctly active repair work.

## Ownership boundary

This work extends `feat/task-request-consent-20261025` and PR 30. The other active agent owns installer/reconnect/self-update work in `PC-Windows-Reconnect-20261025`, including its uncommitted installer and recovery changes and committed `d1bb732`. Those files are not edited here. Existing owner browser sessions, installed permissions and running device agents are not changed during source qualification.

## Command classification

Windows shell policy now asks the native PowerShell parser for syntax facts without executing the submitted source. Literal diagnostic text and comments are no longer mistaken for executable shutdown/restart commands. Actual invocations, including quoted and nested invocations, retain restrictions. Dynamic invocation, interpreters, expression evaluation and selected reflection paths retain conservative text checks rather than receiving a data-string exemption. Parser errors, mismatched digests, unavailable analyzers and malformed responses fall back conservatively. This remains an accident guard, not an arbitrary-code security sandbox.

## Windows process test failure

The Windows development checkout lacked `agent/bin/windows/ProcessHost.exe`. Building that existing native dependency alone made all 12 task-privacy/process-host tests pass, including the previously failing workspace-retention case. No locking algorithm change was required. The runtime and full Windows test entry point now fail early with `WINDOWS_PROCESS_HOST_REQUIRED` instead of announcing a running child when the native host does not exist. The lifecycle test additionally waits for actual owned-child readiness before testing the lock.

## Administrator execution

Added `system.privileges` and `system.maintenance.run/status/cancel`. The maintenance tool executes only fixed DISM/SFC batches or an administrator-token probe. It reuses task consent and existing Full/shell/network policy. The main agent remains unprivileged. A real Windows administrator token is required by the helper; when absent, the normal Windows UAC mechanism is requested once for the whole batch, not for every command. No tool argument can assert that a user is an administrator. There is no permanent privileged service or arbitrary elevated-script parameter.

Requests and receipts are owner-scoped and durable. Reconnect/status calls do not repeat elevation or repairs. A native execution claim and machine-wide mutex prevent duplicate/concurrent repair batches. The helper uses the existing owned ProcessHost job, checks cancellation, Stop, parent PID/start identity and deadline, and never automatically restarts Windows. Runtime revocation, close and privacy transitions request task cancellation. Completed command exit codes are not reported as proof the original user goal is solved; fresh application/system checks remain necessary. Image repair respects the existing network permission because it can use Windows Update.

## Qualification status

Native Windows development machine: `DESKTOP-GK1O0VJ`, device `cdd440c8-12f0-4ef0-9dfe-f021f012c8cf`. Its current execution token was observed **not elevated**. The separate Windows 10 repair target `DESKTOP-MROET3A`, device `5c4ff612-d8ce-4b2c-9b36-c742539675e1`, was offline. Testing on the development PC is not evidence of repairing that offline target.

Initial Mac targeted selection: 38 tests, 34 passed, zero failed, four native-Windows skips. Windows host prerequisite control: 12 passed, zero failed/skipped, before any locking changes.

This checkpoint is for native source testing. Actual UAC acceptance and elevated DISM/SFC execution have not been observed; no OS repair has been run on a user's system. Source, merged state, installation and actual administrator qualification remain distinct. Final results and release limits will be recorded alongside the preserved initial evidence.

## Revision after original-task recovery — current candidate

The earlier task-time UAC paragraph above describes the first implementation, not the current candidate. The owner requirement is no new desktop approval when requesting a task from the authenticated phone/chat session. The current source removes RunAs from task execution. It uses an already-elevated token or an existing, independently observed fixed maintenance worker. When neither exists, it reports `WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED` before dispatch and does not open UAC or manufacture elevation.

A separate source-only owner setup entry point, `agent/scripts/install-windows-maintenance.ps1`, requires an existing administrator token. It proposes a fixed, owner-bound, highest-run-level scheduled worker with administrator-owned code and no arbitrary elevated command input. This setup has not been run. It is not exposed as an agent tool and is not integrated into the concurrently edited ordinary installer.

Recovered original repair: the exact `HKLM\SYSTEM\CurrentControlSet\Control\PortableOperatingSystem` DWORD, observed as 1 in prior owner context, to 0. `portable_os_reset` binds the selected hostname, checks for an internal fixed boot disk, preserves a create-only original-value backup, rechecks the type/current value, writes the one fixed value, and reads it back. This is not an arbitrary registry editor. Its disposable test exercises the same value-edit primitive only under a unique HKCU fixture; no real HKLM edit has been performed.

The worker now requires a short-lived authority lease renewed by the existing authenticated runtime. Revocation, Stop, Private Human, runtime shutdown and effective mode changes stop lease renewal and request cancellation. Reconnecting cannot repeat a repair or invent a new elevation. An asynchronous maintenance run is explicitly excluded from synchronous `task.run` sequences.

## Preserved broad-suite evidence before this revision

At source `9a500c513f87fdcb9b5ed535789beea0e8da7abb`, the Mac agent suite completed with 881 passes, zero failures and 133 explicit skips (1014 total). The cloud suite completed with 286 passes, zero failures and 12 explicit skips (298 total). Those runs predate the no-prompt worker/registry additions and are not claimed as full-suite coverage of later source.

The Windows full suite at the same source completed with 842 passes, three failures and 160 skips (1005 total). One failure expects the old English error wording even though the correct `CATASTROPHIC_DISABLED` rejection occurred. The other two installer tests observed the real global setup lock (`Another setup or connection action is running`) while another agent owned installation work. No lock was removed and no other agent's process was stopped.

## Release-review blockers retained, not hidden

The currently installed Mac guard rejected development request `e313c5bb-93e2-42a7-b4b4-9b24a86136c4` with `CATASTROPHIC_DISABLED` before execution because the command included test text for the known classifier case. That combined source edit did not run and was not reissued through another executor. It included review hardening for privileged module resolution, ancestor reparse paths and lease-input size, plus an assertion-wording correction. These remain review items; the source must not be represented as a qualified elevated release.

No current native elevated maintenance success, one-time enrollment, protected-worker ACL acceptance or real repair of the offline Windows 10 target is established. The original target was offline when checked. Preserve the existing running agents and keep PR 30 a draft until source review and the OS-authorized executor acceptance are complete. The ordinary classifier/preflight changes have separate native test evidence and are not evidence that an administrator token exists.
