# Windows installer handoff and owner recovery

## Proven incident and immediate delivery

The remote 154ac1013530 installer launch on the Windows 10 desktop lost its
agent connection during activation. The owner's Reconnect attempt did not
restore it. Current health returns DEVICE_OFFLINE. This is an incomplete
installation, not a successful rollout.

An actual Windows 11 disposable test reproduced an installer UI inheriting
the shipped worker's KILL_ON_JOB_CLOSE job. Retiring that supervisor killed
the installer and stopped its heartbeat. A temporary same-user scheduled
launch survived the identical retirement. This explains an update-handoff
hazard; it does not prove the older historical Windows 10 exit-code-1 cause.

Microsoft documents default child job inheritance and job termination:
[Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects).
Original red and first green receipts are retained under
`docs/evidence/2026-10-25/installer-handoff/`.

## Recovery utility

`PersonalCommands-Recover-20261025-x64.exe`, 80,351 bytes, SHA256
`629b0c23a2d6abaefb7b5859fba6d8c9bf947afd7d6cebd4a50c26b477d531e1`,
restores the exact known previous 0622e008 release's task. Before executing
the old Node it checks its independent SHA, then verifies all 1,589 payload
files against the independently frozen tree. It saves the prior task and
diagnostics. It never imports the potentially invalid task-before-install
XML. It preserves encrypted pairing, local Full/Restricted selection,
Stop, privacy and Disconnect. Active/invalid privacy holds leave the task
disabled. An already healthy task is not downgraded. Existing releases and
failed-update evidence are retained.

The exact Mac-compiled NSIS executable was transferred and independently
hashed on Windows 11, then actually executed against an owned disposable
task and state. Two tests passed. The compiled executable restored the task,
preserved encrypted pairing and control files, ignored a corrupt saved XML,
and reported waiting rather than a false connection. The running Windows 11
owner agent correctly kept its per-user authority: DEVICE_AUTHORITY_BUSY,
zero synthetic TLS announcements/polls. That authority was not weakened.
This is task/control acceptance, **not** proof of a second concurrent owner
connection or actual Windows 10 recovery. Actual owner recovery remains
pending a local launch from Downloads and subsequent authenticated health.

The compiler was installed and used on the Mac. A direct Windows compiler
call was refused EXECUTABLE_DENIED; its allowlist was not changed and that
compiler was not rerouted through another Windows executor.

The original tests that incorrectly expected two concurrent owner runtimes
are retained as red evidence in the delivery directory. Test expectations
now explicitly report the existing-owner boundary, without claiming a live
connection. All original owner evidence and unrelated worktrees remain.

## Correction still in qualification

The new remote self-installer handoff is not installed or published as a
qualified runtime yet. An adversarial native check found that task stop
alone did not terminate the installer child. Its correction must retain
proper owned descendant cancellation before rollout. Ordinary process job
cancellation tests still pass. The currently published 154ac10 installer
must be opened locally from Downloads rather than launched remotely by the
agent it replaces. No production mode, permission or emergency-stop action
was performed by these fixtures.

## Completed narrow correction, awaiting runtime release acceptance

The installer wrapper now uses the existing suspended-create, assign-to-job,
resume pattern in a shared process-job.ps1. Each temporary installer owns its
own kill-on-close job, outside the retired agent's job. It preserves individual
process cancellation and does not add breakaway flags or a privileged service.
Stop and privacy are checked before dispatch, before launch and every 200 ms
while running. A custom kill-switch path and active/malformed remote privacy
are honored. Duplicate operation keys return the retained receipt; changed
source bytes are refused without overwriting that original receipt. No installer
exit code, task registration or opening acknowledgement proves installation.

The adversarial pass found and fixed a candidate packaging omission: private
source overlays copied only the old three-script list. They now stage the new
job and installer scripts before stopping the previous task. The ordinary
Windows service package also contains and hashes these files. A retained red
source test precedes this correction; actual PowerShell copies into disposable
native directories verify the new helper bytes and unrelated native preservation.

Final actual Windows focused run: 15 passed, zero failures/skips. Three fresh
real WinForms installer fixtures, each with an independently observed child,
survive actual shipped-supervisor retirement. Custom Stop, remote privacy and
normal exit each terminate the expected installer/descendant, retain accurate
status, remove the no-trigger task and staged executable, preserve the control
bytes, reconcile a repeated operation and reject a changed retry. Ordinary
worker/tree cancellation, clean/error restarts, exact preflight argument
forwarding and source-overlay script copying also pass. The exact shared C#
job primitive compiles and executes inside actual Windows PowerShell 5.1;
DesktopAgent/ProcessHost/UtilityAgent C# sources and binaries are unchanged.

One intermediate fixture failed to observe UI within its original 20-second
observation window; its limited diagnostics do not establish why. A subsequent
diagnostic replay of identical implementation passed; final tests preserve
failure receipts and wait boundedly for actual UI/PID observation, rather than
interpreting a queued receipt as an opened installer. This remains recorded;
a longer fixture observation window is not claimed as a runtime root-cause fix.

Recovery source was merged through PR 29; canonical Vercel production deployment
3dc7cec was READY and the actual HTTPS executable returned the exact tested
80,351 bytes. GitHub prerelease windows-recovery-20261025 independently downloaded
to the same SHA. The owner reports a browser site-unreachable error while typing
its long URL; the canonical page and executable independently returned HTTP 200
again. A screenshot was requested, and the existing download page's recovery
button avoids typing the filename. Actual Windows 10 restoration is still open.

A separate connection-service interruption returned CONNECTION_DATABASE_TIMEOUT
for discovery and device polls around 05:01–05:03 UTC. SQL remained responsive
with 20 connections and the same October 19 postmaster start; no database restart
or schema/configuration change occurred. The original three workers recovered
on their existing sessions/backoff. This is a retained transient API-path failure,
not proof of a failed database host, an installer regression or permanent
availability. Windows 10 remained offline after that service recovery.


## Full Windows regression findings and corrected fixtures

Frozen d1bb732 complete native run: 967 total / 810 passed / 2 failed / 155 skipped.
Both failures are retained in windows-complete-original-red.tap. The recovery
fixture compared forward-slash input with canonical backslash task arguments;
the revised fixture reads and independently verifies the actual restored root.
Actual v2 compiled recovery passed all four cases including missing/partial files.
The independent scheduled-timer fixture omitted process-job.ps1 after the shared
helper refactor. It now copies that dependency. Its actual scheduled timer
recovery, killed launcher/tree cleanup, Disconnect and explicit resume pass;
measured timer recovery was 61,066 ms. Native corrected receipt retained.

Complete handoff-source Mac check: 978 total / 842 passed / zero failed / 136
explicit skips. This does not substitute for the pending final complete Windows
rerun or claim an installed new handoff runtime. The separate recovery v2 utility
was published through PR 31; its embedded runtime remains the previous 0622e008
version, with real Windows 10 owner restoration pending local execution.
