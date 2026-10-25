# Windows execution — final source review, October 25, 2026

Subsequent installed acceptance: [SCOPE-051](WINDOWS-MAINTENANCE-HEARTBEAT-2026-10-25.md) activates the integrated source `6ca8430` on Windows 10, verifies the owner-enrolled elevated worker and actual read-only MCP diagnostics/recovery. Actual mutating Windows system repair remains open. This report below preserves the earlier source-only review and its original boundary.

## Result and release boundary

Tested implementation: `d8e8283b74ad5d59ed4d287a10b223cab601f799` on `feat/task-request-consent-20261025`, PR 30. Later evidence-only commits do not change this tested implementation.

The Windows diagnostic-text classifier, missing ProcessHost preflight, privilege-probe input lifetime, test-error reporting and child-process lifetime defects are corrected in source and locally verified. The fixed administrator-maintenance implementation is built and tested at the unit, native syntax, negative-authority, process-lifetime and disposable-registry levels. It has **not** been installed as an elevated executor or exercised as a privileged system repair. No running agent was upgraded or restarted for this work.

## Changes

### Command classification

Windows shell and terminal policy use native PowerShell syntax facts rather than treating every mention of a dangerous word as an invocation. Diagnostic strings/comments no longer become reboot commands. Actual literal, quoted and nested invocations remain restricted. Parser failure, invalid source digests, dynamic evaluation and opaque interpreter paths retain conservative fallback behavior. This is a Windows PowerShell fix, not a claim to understand arbitrary code in every shell; the Mac raw-text fallback remains unchanged.

### Windows process execution

The previous workspace-lock failure came from a development checkout missing `ProcessHost.exe`. Building the existing helper alone made the 12 original lifecycle/process tests pass. The runtime and Windows full-test entry point now reject a missing/empty/invalid helper before presenting a process as running. The lifecycle test observes a real ready child before testing its lease.

The native host also binds optional owner PID and creation time to a held OS process handle. If that owner dies, its job and descendants are retired without affecting an unrelated process. A substituted start identity is rejected before command execution. The updated native host advertises contract version 2, which the fixed maintenance installer requires.

### Administrator execution without task-time authentication

Added `system.privileges`, `system.maintenance.run`, `system.maintenance.status` and `system.maintenance.cancel`. Ordinary task consent remains the original authenticated instruction. These tools do not open a login, approval card, UAC dialog or per-command confirmation.

Real repair plans require an existing, independently verified, owner-enrolled fixed executor. A bare elevated token can run only the read-only token probe. Missing executor authority fails before dispatch. No caller-supplied administrator flag, human actor assertion or quoted instruction can manufacture an OS token.

The separate `agent/scripts/install-windows-maintenance.ps1` is a one-time owner/setup entry point, not an MCP tool. It requires an already-authorized administrator process, provisions fixed code and receipts under administrator-owned storage, and registers a fixed highest-run-level task with an explicit restricted task security descriptor. It does not elevate itself or ask for task-time UAC. It has not been run in an elevated context during this work.

### Exact original repair

`portable_os_reset` implements the single fixed `PortableOperatingSystem` DWORD repair under `HKLM\SYSTEM\CurrentControlSet\Control`. It binds the expected hostname, requires an internal fixed boot disk, accepts only the expected DWORD state, writes a create-only original-value backup, checks cancellation and target changes, writes 0, and freshly reads back the registry value. It is not an arbitrary registry editor.

The same value-edit primitive was exercised on a unique disposable HKCU key on the Windows development computer. Native tests verified backup preservation, exact write/readback, no duplicate mutation, invalid-type rejection, cancellation before mutation, changed-target rejection and wrong-host rejection. **The real system registry was not changed.** A verified registry value would not by itself prove the Windows upgrade problem solved.

### Additional review corrections

Privileged results, execution claims, backups and logs are kept in an administrator-owned working directory, not written into a caller-writable queue. Files and directories receive owner/DACL protection at creation. Ordinary queue result files are ignored by the broker-backed status path. Native reads are bounded, ancestor reparse points are checked, privileged PowerShell searches only system module directories, and source/native hashes are checked against the protected installation manifest.

The fixed worker renews authority only while the existing authenticated runtime, selected permissions and privacy state remain valid. Cancellation, Stop, revocation, runtime loss and expired leases prevent continuation. Lost replies and reconnects do not authorize duplicate execution. Parent-lifetime enforcement prevents abandoned child repair processes. Image repair retains the existing network permission requirement.

## Final local verification

| Selection | Total | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Mac full agent suite | 1,033 | 894 | 0 | 139 |
| Mac cloud/web suite | 298 | 286 | 0 | 12 |
| Windows targeted repair/native acceptance | 65 | 65 | 0 | 0 |
| Windows broader affected-area regression, 21 files | 153 | 141 | 0 | 12 |

These selections overlap; their counts are not a unique-test total. Skips are retained explicitly, not counted as passes. Source checks passed for 418 JavaScript modules on both platforms. Browser and web-asset build checks passed. Windows native helpers were rebuilt on the Windows development machine, including the changed ProcessHost.

Evidence is in `docs/evidence/2026-10-25/windows-execution-repairs/final-verification.json`. Mac raw logs are committed. Windows raw logs remain in the same evidence-relative directory in `C:\Users\Komlan\Documents\PC-Task-Consent-20261025`; their byte hashes and observed counters are recorded in the shared evidence.

## Other agent and preserved failures

The installer/reconnect worktrees owned by the other agent were not modified. An earlier full Windows run at `9a500c` had 842 passes, three failures and 160 skips. One test incorrectly depended on old English error wording; it now asserts `CATASTROPHIC_DISABLED` and passed the current native regression. The other two installer tests encountered the actual global setup lock while the other agent was working. That lock was not removed, and the installer/reconnect suites were deliberately left out of the final 21-file affected-area selection. **No full-Windows-suite green claim is made.**

The installed Mac guard also rejected one development shell request before execution. It was not replayed through another shell or used to lower the installed guard. Subsequent narrow source edits and independent tests completed the review corrections; the installed Mac classifier itself was not changed.

## Current machine state and remaining acceptance

A fresh device list at approximately 06:59 UTC still showed the original target `DESKTOP-MROET3A` offline. Its current listed device ID is `168acccf-016e-492c-8543-26b8b33c7049`; old IDs must not be used to route its repair. The online development PC is `DESKTOP-GK1O0VJ`, device `cdd440c8-12f0-4ef0-9dfe-f021f012c8cf`.

A fresh candidate privilege inspection at 07:04 UTC on that development PC observed `elevated: false`, `fixedMaintenanceReady: false`, and `WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_ENROLLED` for its current agent state directory. This is a real OS observation, not a simulated administrator pass.

Remaining release acceptance is the one-time OS-authorized installer integration and actual elevated fixed-executor end-to-end test, followed by the original machine's backup/write/readback once it is online. Installer integration is documented separately for the agent already owning that area. The source remains a draft release candidate; no production deployment, elevated enrollment or actual repair completion is claimed.
