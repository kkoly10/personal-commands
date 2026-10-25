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
