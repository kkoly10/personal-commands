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
