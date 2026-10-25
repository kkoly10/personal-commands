# Fixed maintenance executor — installer integration handoff

This source handoff is separate from the concurrently owned installer/reconnect work. It does not authorize another agent to replace its in-progress files or claim that an elevated installation occurred.

Tested implementation commit: `d8e8283b74ad5d59ed4d287a10b223cab601f799`. See `WINDOWS-EXECUTION-RELEASE-REVIEW-2026-10-25.md` for actual results and remaining acceptance.

## Product behavior to preserve

The authenticated owner's original task instruction is consent. Do not add a second account login, approval card, special phrase, per-command confirmation or task-time UAC. A Windows privilege problem is an executor-readiness problem, not missing chat consent.

The standing fixed executor must be provisioned in an already OS-authorized installer/setup context. The source entry point `agent/scripts/install-windows-maintenance.ps1 -StateDirectory <actual owner agent state directory>` refuses an unprivileged token before changing enrollment. Do not call it repeatedly from a task, simulate an elevated identity, disable UAC, lower the installed command guard or change Full mode to force it through.

## Integration contract

Use the exact agent state directory for the same Windows owner SID. The setup source snapshots four fixed PowerShell modules and `ProcessHost.exe`; the native host must be rebuilt from the candidate and must advertise `{version:2, ownerLifetimeBinding:true}`. Existing installations/enrollment are refused rather than overwritten; an update/recovery path must reconcile them explicitly.

The installed code, manifest, task security descriptor and result working directory are administrator-owned. The owner receives read/run rather than permission to replace a highest-privilege action. Queue inputs are never used as privileged output destinations. Fixed plans are the token probe, DISM/SFC diagnostics/repairs and the single PortableOperatingSystem repair; no caller-provided command or registry key is accepted.

After setup, require actual `system.privileges` readback with `fixedMaintenanceReady:true`, a matching protected source version, a live matching PID/creation time, and an independently observed administrator token. A task-registration acknowledgment or a source hash in writable user state is not proof of readiness.

## Remaining native acceptance

The positive elevated setup/worker path has not run. Qualify it in an owner-authorized elevated environment using the read-only `probe` first, then verify protected output ACLs, stale/tampered worker rejection, same-operation replay without another execution, parent loss, cancellation and Stop/Private Human. Preserve existing desktop/browser sessions and do not change other agents' owned setup locks.

The original target is `DESKTOP-MROET3A`; its current listed device ID was `168acccf-016e-492c-8543-26b8b33c7049` and it remained offline during the last check. Discover it afresh before routing. The Windows development PC `DESKTOP-GK1O0VJ` is not a substitute target.

For the actual `portable_os_reset`, supply that observed target's exact hostname, retain the original backup, read back the fixed registry value, and independently recheck the Windows upgrade outcome. The development fixture already proves the value-edit/backup logic on disposable HKCU data, not that the original system was repaired. Do not mark the whole feature live until the real elevated path and target outcome have been observed.
