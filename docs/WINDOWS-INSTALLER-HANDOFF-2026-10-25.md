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
