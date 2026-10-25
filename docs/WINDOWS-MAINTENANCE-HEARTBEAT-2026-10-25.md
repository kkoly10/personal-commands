# Windows maintenance heartbeat startup correction

SCOPE-051 follows the owner's one-time Windows maintenance approval. PR 30 source `8c746f91e5e307de7159087b7e53db8b4e2d9a3b` was actually enrolled on the owner's Windows 10 desktop at 15:43:38 UTC. Administrator-owned files, the owner SID binding and highest-privilege scheduled task were installed. The protected receipt reported `enrolled_not_ready`, and native inspection independently confirmed protected storage but a stopped worker. The connected ordinary agent remains source `30a7699`; source publication, privileged enrollment and exposed MCP tools are separate states.

## Root cause and independent reproduction

Windows PowerShell event 4100 at 15:43:40 UTC reports `Exception calling Replace with 3 arguments: The path is not of a legal form.` The first heartbeat exists, followed by a stranded temporary file. The next heartbeat invokes `File.Replace(temporary, destination, $null)`. Windows PowerShell binds `$null` to an empty string for this .NET string parameter, which is an invalid backup path.

A disposable native regression executes the production JSON/replacement function, substituting only administrator ACL creation/checks with user-owned fixture storage. Original source fails on the first replacement with the same exception. `[NullString]::Value` supplies an actual null backup name. Corrected source passes 20 successive updates, independently reads each value, and leaves no temporary files. This fixture does not establish elevated ACL acceptance.

## Scoped repair

New installations use the corrected helper. Existing enrollment requires replacing administrator-owned code, so `agent/scripts/repair-windows-maintenance-heartbeat.ps1` is a separate owner/setup action. It requires a real administrator token before changes; verifies the exact owner/state/task/action, frozen PR 30 source hashes and protected native payload; refuses incomplete operations; retains protected original source/manifest backups; disables and stops the exact task during the two-file update; restarts it; and requires an advancing heartbeat with verified process identity/elevation. Failed updates attempt restoration and preserve a protected receipt. It accepts neither an arbitrary command nor an arbitrary patch and is not an MCP tool.

The targeted repair requires Windows approval because the failed worker cannot update its own protected code. That additional repair approval is a consequence of this startup defect. Ordinary requests, agent restarts and Windows sign-in reuse the enrolled task and do not request task-time elevation. OS reinstall, owner SID changes, removal and protected upgrades remain separate lifecycle cases; a universal lifetime approval is not implemented.

## Serial adversarial pass and evidence

- Native original regression: 0 passed / 1 failed with the exact replacement error.
- Corrected heartbeat regression: 1 passed, including 20 native replacements and independent readbacks.
- Maintenance manager plus heartbeat selection on Windows: 29 passed, zero failed/skipped. The initial run exposed an unbuilt development ProcessHost and inherited PowerShell 7 module paths; those harness prerequisites were corrected without changing the product command policy. The original harness log is retained separately.
- The same frozen source `8a65b50` on the Mac passes 24 tests with five explicit Windows-native skips and zero failures. The original complete stdout capture is retained as `mac-focused-green.tap`; the Mac runtime and human browser sessions are untouched.
- The three candidate PowerShell files parse successfully. Actual elevated repair, persistent standard-token readiness, read-only privileged probe and restart/replay acceptance remain pending until observed.
- Raw evidence is retained under `docs/evidence/2026-10-25/maintenance-heartbeat/`. No hosted GitHub CI or global UAC setting change is used.

The targeted updater is not a complete fleet updater. It refuses unknown versions and partial/interrupted prior repairs for explicit reconciliation. It does not merge PR 30, install its JavaScript tools into the connected agent, repair Windows system files, or close the original commercial/full-stack gates.

## Publication and final installed state

[PR 34](https://github.com/kkoly10/personal-commands/pull/34) merged the correction into the existing draft PR 30 branch at `3d6da7f24d6b70c13c9a961e6dfd8b59746e41f5`. That draft remains separate from default main. [PR 33](https://github.com/kkoly10/personal-commands/pull/33) separately merged the installed PowerShell execution correction to main.

The repair launcher exited with `WINDOWS_REPAIR_ELEVATION_NOT_COMPLETED`; cancellation versus timeout was not independently established. Subsequent native inspection still reports `storageVerified:true`, `ready:false`, `WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING`. The target desktop shortcut **Repair Personal Commands maintenance** points to the hash-verified frozen repair launcher. Owner completion of that Windows elevation and the subsequent live probe/restart/replay checks remain required. No recurring model-side approval was added.

## Owner-approved repair and integrated recovery

The owner subsequently approved the repair. Its protected receipt at 16:09:19 UTC verifies the corrected source, a live elevated PID and advancing heartbeat. A later task result `3221225786` showed termination during handoff; the exact cause is unverified. The same enrolled task was restarted from a standard process without elevation at 16:11:55 UTC, and independent native inspection verified elevated worker PID 18572 while the ordinary agent PID 7308 remained unelevated. A fixed read-only probe completed through the frozen first-party manager. Identical replay returned the same completed receipt and unchanged protected bytes/mtime, with no duplicate execution or further approval. This operator verification precedes installed MCP activation.

The integrated candidate adds automatic wake of only the verified existing scheduled action when a new authorized maintenance request finds protected enrollment but a stopped worker. It rechecks the original task authority, exact SID/task/action and protected storage, never replaces or enrolls a task, and never invokes task-time elevation. Missing/unverified enrollment, failed startup and revoked authority still dispatch no maintenance operation. Four manager regressions cover these cases. New enrollments use a hidden worker window. Existing enrolled action compatibility is retained. The candidate also reconciles PR 30 with current main, including the installed PowerShell and PR 32 native repairs; final complete local suites and installed MCP acceptance remain pending at this source checkpoint.

### Integrated adversarial findings

| Finding | Type / impact | Evidence and correction |
| --- | --- | --- |
| Second heartbeat rejects `$null` backup name | Code defect / high: enrolled executor immediately exits | Native event 4100, original failing replacement, corrected 20-update test, protected repair receipt. |
| Valid stopped worker requires manual intervention | Integration gap / medium: routine requests cannot recover | New fixed-task wake and four authority/replay regressions. Actual standard-token cold stop/wake at 16:34:12 UTC changed PID 18572 to 9492 without elevation. |
| Installer receipt disappears or is locked during status replacement | Code defect / medium: an actual installer can appear failed | Full Windows run at frozen `6ab24b3` had one failure; event 4100 at 16:37:00 records the missing status. A frozen-original concurrent native reader fails. Corrected production reader handles 1,000 writes and over 700 reads; all six installer/recovery tests pass. Post-dispatch receipt errors preserve uncertainty and the operation key instead of marking a potentially running installer failed. |

The first complete Windows attempt lacked two development native providers; the later properly built run passed 887 tests with one status-race failure and 162 skips. The missing-provider raw log was overwritten after a bad relative move path; only the actually observed failure excerpt is retained as JSON. Mac's missing local Control build prerequisite and its complete original log are retained. Rebuilding from frozen source closes those build prerequisites; it does not excuse the reproduced status race, which has a separate code fix.

Raw filesystem readers can still observe sharing/access/missing-path transitions during replacement. The guarantee is a bounded, complete production receipt read with explicit uncertainty on exhaustion, not uninterrupted raw-path access. Microsoft documents the access/sharing requirements and multi-step replacement/error behavior in [ReplaceFileW](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-replacefilew). The status consumer uses shared-delete reads and bounded transient retries. It never retries the installer action to recover a receipt.

### Installed MCP adversarial pass

Integrated source `944bd735` is now actually installed on Windows 10. Its ordinary worker remains unelevated and reuses the separately enrolled elevated executor. Through the authenticated cloud/MCP route, a fixed probe completed, and deliberately stopping the exact executor followed by another probe automatically restarted it without UAC. The protected helper version and global Windows security settings stayed unchanged.

That live pass exposed two runtime-wrapper defects: cancel's target operation ID collided with run's generic idempotency reservation, and replay returned a cached submitted snapshot after completion. Maintenance now uses its own durable dispatch/receipt manager, as browser sessions already do; authentication, policy, Stop/privacy fences and owner isolation remain in the runtime. Three authenticated cloud-facade regressions reproduce the two failures on the original source and cover authority surviving a returned call while still cancelling on revocation. Corrected tests pass without duplicate dispatch.

One read-only DISM image check was unexpectedly cancelled after dispatch, with no completed steps. Its exact original cause is unproven. The candidate bounds sharing/snapshot read retries and records fixed-code local monitor observations identifying receipt-read, authorization-recheck or lease-write failure; these user-owned diagnostics cannot certify privileged effects. Six regression tests cover transient sharing, replaced snapshots, exhausted retries, invalid files, missing receipts and actual monitor cancellation diagnostics. The combined maintenance selection passes 41/41 on Windows. A new installed read-only diagnostic remains required at this checkpoint.

Complete suites at frozen `944bd735`: Windows 889 passed / 162 skipped, Mac 908 passed / 152 skipped, zero final failures. The first Mac run at that same source had one `BROWSER_START_TIMEOUT` in an unchanged browser fixture; an affected-file retry and then the full suite passed. Its intermittent cause remains unproven. These full-suite results do not qualify subsequent source changes. Deployment-compatible Node 24 cloud tests passed 266 with 14 skips; supplemental Mac Node 26 cloud tests passed 287 with 12 skips and an explicit engine-version warning.

The full Windows run at `e96d615` then exposed a precision weakness in the new snapshot-race fixture: changing a large Windows file ID by one did not reliably change its floating-point representation. It passed 897 tests, failed that assertion, and skipped 162. The same issue also limited the production file-identity comparison. The corrected reader requests BigInt filesystem statistics; the fixture respects that API. A separate adjacent-ID regression above `Number.MAX_SAFE_INTEGER` deterministically fails the original number-based comparison and passes the exact integer comparison. The raw failed complete run remains retained; final qualification must use the subsequent source, not relabel that run green.
