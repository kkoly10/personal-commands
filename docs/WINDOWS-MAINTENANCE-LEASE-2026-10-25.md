# Maintenance lease replacement repair — 2026-10-25

## Original incident and current scope

The owner-provided report `C:\\Users\\Komlan\\Win11-Upgrade-20261025\\repair-result-20261025-1830.json` records a cancelled `system_verify` operation and a non-authoritative local monitor observation: `lease_write / EPERM`. The same operation's actual MCP status confirms cancellation. Its protected result remains preserved. DISM check/scan and the earlier PortableOperatingSystem registry readback were separately completed; cancellation does not undo them or establish an SFC pass.

PR 30 has subsequently merged. Baseline for this repair is **5e69cba4d5b628078ea714ebc42837a912fba7b0**. The owner Windows 10 runtime reports `6ca8430`, Full mode, an unelevated ordinary worker and a verified already-enrolled elevated maintenance broker. The screenshot's earlier draft/unmerged state is historical.

## Reproduced defect and narrow correction

Actual Windows 11 disposable fixtures open the lease with a real .NET handle that denies delete sharing. Original source fails the transient 200 ms lock with `EPERM`. Persistent-lock refusal is the negative control. [Original red](evidence/2026-10-25/maintenance-lease/original-native-red.json) and the owner report are retained.

The correction keeps atomic replacement and the existing five-second lease. Only EPERM/EACCES/EBUSY replacement failures retry, at most eight attempts separated by 50 ms. It rechecks the same active authority, does not extend the pending snapshot's expiration, preserves the old file and cleans the new temporary file on prepare/replacement failures. A permanent denial still cancels rather than being called success. Diagnostics distinguish prepare, authority recheck, expiry and rename, with bounded attempt counts and no private path or privileged-success claim.

The actual historical locker and syscall remain unproven; the original diagnostic did not capture that granularity. This is a demonstrated defect with the same error, not proof that antivirus, the protected worker or a specific application caused the original event.

Microsoft documents [file sharing](https://learn.microsoft.com/en-us/dotnet/api/system.io.fileshare?view=net-9.0) and [replacement requirements](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-movefileexw); libuv's [Windows rename implementation](https://github.com/libuv/libuv/blob/v1.x/src/win/fs.c) uses MoveFileExW. No ACL, owner Stop/privacy control, elevated worker or Windows protection is changed.

## Verification checkpoint

- Corrected actual Windows focused tests: **24 passed, zero failures/skips**.
- Mac portable selection before the final native-fixture timing refinement: **22 passed, zero failures, two Windows-only skips**.
- Source check: **428 modules**, exact pinned dependencies.
- Full candidate suites, final frozen source qualification, installation and a fresh real MCP SFC outcome remain pending at this source checkpoint.
- Original cancelled operation is not retried under the same ID or relabelled successful.

## Backup and upgrade boundary

The existing backup `D:\\Win11-Upgrade-Backup-20261025-1309` is outside the current `C:\\` filesystem root. The unfinished receipt says copying Documents; Documents/Desktop/Downloads lack completion receipts. No alternative executor is used to evade that denial, and D: access is not silently granted. The owner-local folder grant is pending. Other repair/testing work continues independently.

Do not launch Windows Setup until the backup is completed and independently verified. The system remains Windows 10 1909. A reboot and a supported, files/apps-preserving upgrade path still need their actual readiness checks. No Windows upgrade or reboot is claimed by this repair.


## Serial implementation review

The second pass reproduced another defect: failure before any durable dispatch left an operation reported as submitted forever. The correction writes a bounded local failure receipt only when dispatch was never attempted. An error once dispatch writing begins remains uncertain and cannot authorize a blind retry. A paired ACK-loss control preserves that distinction. Original red and corrected cases are retained.

A native affected-area run then passed 61 and failed one older fixture which declared its permission revoked even before starting the task. The fixture now explicitly starts authorized and revokes before monitoring; a separate initial-revocation test proves zero dispatch. The corrected actual Windows affected selection passes **63/63**, with zero skips/failures. No OS setup or elevation was synthesized by these fixtures. Full suites and installed SFC remain pending at this checkpoint.

## Further actual-code and connection review

The first Windows complete run passed 905 and skipped 162, but failed 14 roadmap tests because the transferred fixture omitted required archived evidence. These are preparation failures, not a clean complete-suite result. Exact frozen roadmap evidence was transferred and independently hashed; the roadmap check then passed. The next full run stalled in G3; its partial transcript and a bounded isolated G3 failure are retained. Instrumented G3 controls later passed. The historical stall cause is not established solely by these controls.

A deterministic native probe then reproduced a separate real defect: killing the host immediately after CreateProcess and before AssignProcessToJobObject left its suspended child alive. A retained Windows process handle cleaned only that owned child. The correction supplies [JOB_LIST at creation](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute), supported on Windows 10 and newer. No nonatomic fallback is used. Actual native compilation and launch qualification pass; focused tests including 30 rapid cancellations, parent lifetime, descendant ownership, relocation/MCP and maintenance pass **94/98**, four explicit platform skips, zero failures. Original red is retained as complete normalized tool lines; its original raw process session disappeared when the owner-approved folder action restarted the agent. Do not label that normalized transcript an original raw-capture hash.

During staging the shared transport database became unavailable. The owner's previously authorized fast database reboot did not establish recovery. The approved full project restart restored SQL and actual device traffic; dashboard Healthy and database-start timestamp changed. Rental application tables were not edited. CPU/RAM snapshots do not prove the original infrastructure cause.

Live SQLSTATE 57014 logs identify dispatcher lines 10 (global expiry update) and 14 (global retention delete). An independent disposable PostgreSQL test reproduced the coupling: a locked expired request or invitation stalls unrelated device traffic. The correction scopes expiry after the device lock, and performs bounded global discovery collection with SKIP LOCKED and no device lock. PostgreSQL documents [row-lock ordering](https://www.postgresql.org/docs/17/explicit-locking.html) and [queue use of SKIP LOCKED](https://www.postgresql.org/docs/17/sql-select.html). Applying SKIP LOCKED to the old global-first order alone was rejected during design review because it retains a device/request lock-order cycle. Exact source-hash guarded forward/rollback migrations preserve existing grants and reject concurrent drift. Actual affected PostgreSQL/HTTPS/AgentRuntime outcomes pass **25/25**; full cloud **295/307**, 12 explicit skips, zero failures. Deployment of that migration is still pending at this source checkpoint. No particular historical lock holder is claimed.

The Mac source suite passes **936/1092**, 156 skips including Windows-only native cases, zero failures. These working-tree runs are followed by fresh frozen-source qualification and installed acceptance; no installation/publication is inferred from them. The actual Windows 11 Code Integrity rejection of a newly built helper remains a distinct native-signing limitation. Protections were preserved and that working installation was not replaced.

## Owner folder selection applied

The owner requested a local confirmation while engineering continued. A limited, one-shot task displayed the exact folder, with no automated Yes click. The owner's saved receipt is `C:\Users\Komlan\Win11-Upgrade-20261025\folder-scope-before-20261025T203252.json`. The agent restarted, retained source 6ca8430 and Full mode with Stop inactive, and actual `filesystem.info` now succeeds on `D:\Win11-Upgrade-Backup-20261025-1309`. Backup copying and hash verification are still pending; the earlier pending-scope paragraphs are historical checkpoints.
# Inactive-session continuation — 21:10 UTC

The SQL cleanup migration is now applied to the existing transport database. A fresh read of the deployed function matches SHA-256 `ca2c56bbc08baafa34de204c00062830e402a58c1e403789fc22055d827686bd`; the authenticated native command round trip succeeds. The owner also applied the exact D: backup-folder grant locally, and `filesystem.info` independently reads that directory. Earlier pending statements below describe historical checkpoints.

The frozen `2415c05` complete Windows run finished with 1,083 tests: 918 passed, 161 skipped, four failed. Preserve [the original output](evidence/2026-10-25/maintenance-lease/win10-2415c05-full-red.tap). A separate two-file rerun reproduced temporary `node.exe` cleanup `EBUSY`; the original supervisor-restart test passed in that rerun. Bounded cleanup retries and a 30-second fixture observation deadline with retained diagnostics correct these test-harness problems without changing production recovery timing or assertions. The corrected real Windows headless selection passes 11/11, including the independent scheduled timer recovery. The fresh Mac complete suite passes 937/1,093 with 156 explicit skips and zero failures.

The other failures were an owner-control target mismatch and an unavailable native desktop. A fresh native observation reports `WINDOWS_DESKTOP_UNAVAILABLE`; the owner explained that another family member has switched to her Windows session and is playing a game. That establishes why the current owner desktop is unavailable, but does not prove the earlier target mismatch's exact cause. No session switch, game interference, synthetic keep-awake input or lock-policy change is authorized by this explanation. Foreground acceptance remains pending. The Windows runner now orders foreground fixtures first while retaining the exact selected test set and serial execution.

The immutable 1,617-file `2415c05` package also passes its real Windows integrity and native launch preflight in the inactive owner session. It has not yet replaced the live `6ca8430` worker at this checkpoint. Concurrent source `60592e3` added task-reliability corrections and native error propagation; reconcile those changes before publishing a new canonical installer rather than regressing them. See [the source-bound checkpoint](evidence/2026-10-25/maintenance-lease/inactive-session-checkpoint.json). All historical red evidence and owner controls remain intact.

# Shared launcher adversarial correction — 21:21 UTC

Reconciliation with main `60592e3` preserves the separate task-reliability and native policy-error repairs. The fresh reconciled Mac suite passes 966/1,122 with 156 skips. Real Windows affected qualification passes 105/106 with one explicit skip; this run finished before the following new reproducer was added.

The adversarial pass also identified the original creation/assignment race in shared `native/windows/process-job.ps1`, used by the device supervisor and installer handoff. A disposable copy of the actual helper was paused immediately after its real `CreateProcess` call. Killing its host left its actual suspended child alive; no payload executed. The probe retains the exact process handle/start identity and cleans up only that owned child. [Original red](evidence/2026-10-25/maintenance-lease/shared-launch-original-red.tap), SHA-256 `9ebc02cd3640ca855e8ae7aba2f40dcf183cbcd33117b23b0bd6d145e87c2b9c`.

The shared helper now assigns its existing kill-on-close job with `PROC_THREAD_ATTRIBUTE_JOB_LIST` during process creation, just as the corrected ProcessHost does. Native Win32 error codes are preserved, memory/attribute lists are freed, and there is no non-atomic fallback, breakaway, elevation or policy change. Both device and installer paths use this one helper. Actual Windows boundary, cancellation, privacy, installer-descendant, worker restart and independent timer controls pass 23/23. [Green](evidence/2026-10-25/maintenance-lease/shared-launch-native-green.tap), SHA-256 `418266ab04094cb1cb6490848cb3e8a0eae47233e27011a28b7e2ed95e349dc1`. The subsequent complete Mac suite passes 966/1,123 with 157 explicit skips, zero failures. These are distinct source and native checks; they do not replace the pending foreground acceptance or prove the sole historical cause of the owner's failed maintenance.

Earlier prepared `2415c05` and `a2c2a79` packages remain retained checkpoints and were not activated. Build the delivered candidate from this corrected, reconciled source, preserve the live owner's controls and rollback release, and verify its installed SHA and actual maintenance outcome independently.

