# Windows missing-runtime recovery — October 25, 2026

## Observed failure

The owner ran the published v1 recovery app and photographed Installation Aborted,
PathNotFound at the ancestor Get-Item loop, with the prior 0622e008 agent directory
absent. The source unconditionally inspected that missing path and had no payload
to restore it. An actual disposable run of the exact v1 executable with an absent
runtime returned exit 1. Original script, NSIS source and owner photographs remain
under `docs/evidence/2026-10-25/recovery-missing-payload/`.

This proves the recovery defect. The reason the original directory became absent
is still unknown while Windows 10 is offline. The previously reproduced inherited
job termination is a distinct self-update hazard; do not call it proof of every
historical startup exit or missing folder.

## Narrow correction and adversarial checks

V2 checks only existing path ancestors, reconciles a healthy task before looking
for old files, and bundles the independently SHA-pinned original 0622e008 installer.
If runtime bytes are missing or incorrect, it runs StageOnly into a new unique
sibling directory, leaving partial and other installations untouched. It verifies
the pinned Node executable before execution, then independently verifies the frozen
source/tree and all 1,589 actual payload files before task activation.

The embedded StageOnly installer uses the existing per-user setup mutex. Recovery
acquires that mutex after staging, rereads the previous task and rejects concurrent
changes. It preserves rollback XML, encrypted pairing, Full/Restricted, Stop, local
and remote privacy and intentional Disconnect. The tested second run reuses the
independently verified recovered runtime instead of staging another copy. No new
credentials, service, elevation or permission change is involved.

## Actual compiled executable acceptance

Mac NSIS 3.13 compiled the Windows executable. Its 24,879,663 actual downloaded
bytes matched on Mac and Windows:
`5acb66ee269f116b68e115a8025f7dcf022092e3664adb1be0f5f4f1db3081cf`.

Four tests passed, zero failures/skips: frozen oracle plus three complete compiled
EXE layouts (existing, missing, partial). Each layout actually registered its own
Windows task, preserved exact pairing/control bytes, independently checked all
1,589 restored files, retained partial evidence, ignored a corrupt old task backup
and reconciled the same recovered runtime on the second run. Fixture roots and
exact scheduled tasks were independently absent after cleanup.

The installed Windows 11 owner agent retains the existing per-user authority.
Disposable workers correctly reported DEVICE_AUTHORITY_BUSY with zero synthetic
TLS announcements/polls. The utility reports restored_waiting_for_connection,
connectionVerified:false in that case. Task activation is not labeled connection
success. No installed Windows 11 agent was replaced or stopped.

The original 80,351-byte v1 artifact and metadata remain immutable. The download
button selects the new v2 filename and accurately states its 24.9 MB runtime bundle.
This publication branch starts from verified main 3dc7cec and does not include the
separate new installer-handoff runtime. Source/payload/publication/installed state
remain separate. The ordinary 154ac10 installer is unchanged and its local-launch
warning remains.

## Remaining acceptance

Windows 10 must launch v2 locally because its agent is offline. Confirm actual
system.health, source 0622e008, effective Full/Restricted and normal read/write/
command functionality afterward. Preserve original failure logs and inspect them
only through supported authorized tools. If pairing was removed during uninstall,
report that exact missing-connection condition instead of claiming recovery.

Publication receipts and complete local test logs are retained alongside this
report. No actual owner Windows 10 restoration is claimed before live readback.

New publication-source web regression: Node 24.19.0, 294 total, 282 passed, 12 explicit skips, zero failures. The first fresh-worktree cloud attempts omitted the sibling agent dependencies; those environment/setup failures are retained locally. After pinned agent npm ci, the complete declared cloud command passed. No dependency or lockfile changes were needed.

Final publication-source agent suite: Node 24.19.0, 978 total / 848 passed / 130 explicit skips / zero failures. The fresh-worktree first pass lacked ignored compiled Mac helpers and failed six native setup cases. Those qualified binaries were copied from the existing source worktree after confirming unchanged Mac source; the final complete suite passed. No installed app was replaced, re-signed or granted new permissions. Original red and final green logs are retained.

Publication verified: PR 31 merged as ecb6eaa; Vercel deployment dpl_DFEx1Y8Th2Jd77JiPFePDbWLKgMD READY. Canonical button and downloaded v2 bytes independently match on Mac and Windows 11; published GitHub release asset also matches. The owner was asked to close failed setup, refresh the download page and run v2 locally. At that readback Windows 10 remained offline; actual restored connection is still unverified. See publication.json for full SHAs and URLs.
