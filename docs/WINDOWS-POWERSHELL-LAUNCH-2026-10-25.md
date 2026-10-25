# Windows PowerShell process launch and maintenance enrollment

Latest follow-up: the approved maintenance repair and installed MCP activation are complete on Windows 10 at source `6ca8430`. Persistent PowerShell, elevated read-only diagnostics, replay/cancellation and automatic recovery without another task-time approval are verified in [SCOPE-051](WINDOWS-MAINTENANCE-HEARTBEAT-2026-10-25.md). Earlier pending-enrollment/startup paragraphs below are historical checkpoints, superseded by that installed evidence.

The owner explicitly requested a persistent Windows 10 PowerShell allowlist entry after request `d941d9b7-f47c-41bb-a032-5cde27c7ba8b` failed with `EXECUTABLE_DENIED`. The target is `home desktop windows 10`, device `168acccf-016e-492c-8543-26b8b33c7049`, hostname `DESKTOP-MROET3A`.

## Reconciliation and design review

The initial live source was `b6785610806f447bde2aee0b91abebc6e3dd5d17`. Preserve its installer/reconnect, control-shortcut and native-job repairs, since merged through PR 32. Draft PR 30 at `8c746f91e5e307de7159087b7e53db8b4e2d9a3b` separately owns fixed administrator-maintenance execution. Its modules were prepared and hash-verified on the target; its MCP tools are not in the target runtime. The owner subsequently approved its initial elevated enrollment; the startup failure discovered below remains separate from successful PowerShell process execution.

Two independent conditions caused the launch refusal: PowerShell was absent from the configured executable list, and `policy.mjs` unconditionally rejected general-purpose shells even when listed. Merely adding an environment variable would therefore not enable the requested process route. PowerShell was already the implementation of the separate Full-mode shell/terminal adapters.

The owner-authorized Windows user setting `ALLOWED_EXECUTABLES` now retains the seven default development executables and adds `powershell`. Its original absent value is backed up locally beside the maintenance setup. No connection credential, mode, Stop, Private Human or Windows UAC policy is changed by this setting. It takes effect after a new worker loads configuration.

## Scoped implementation

Explicitly allowlisted Windows PowerShell may run through process tools only in existing Full mode with host-shell execution enabled. The adapter accepts the absolute system Windows PowerShell executable and noninteractive `-Command`, UTF-16 `-EncodedCommand`, or a bounded local `.ps1` file. It applies the same command checks used by the shell adapter; file reads also respect existing allowed/protected paths. Other shells and Mac behavior retain their existing rules. `policy.status` now reports the effective executable list.

This remains trusted-owner host execution, not a PowerShell sandbox. Existing arbitrary developer interpreters already have host authority. Command-pattern checks do not prove transitive program behavior or constrain arbitrary scripts to semantic filesystem roots. Script arguments are data supplied to that trusted program, and mutable source files retain the existing authorization-to-execution race. Ordinary interactive shell work continues through `terminal.start`.

## Serial adversarial verification

- Original source: eight focused regressions, two passes and six failures, including the actual hardcoded shell denial after an explicit allowlist entry.
- Corrected Windows source: 20/20 across PowerShell, policy and runtime selections. Actual native process execution independently writes and reads separate results for direct commands, encoded commands and a script with an argument; ordinary `process.start/read` also completes.
- Negative cases retain missing-allowlist, Restricted, disabled host shell, non-system/lookalike executable, other shells, malformed/ambiguous invocation, oversized/protected script, encoded destructive/network/Git-write commands, Stop and Private Human behavior.
- Native file inspection includes UTF-8/UTF-16 source. Reads are bounded even if a file grows during inspection.
- Mac regression at the same implementation: 18 passed, zero failures and two explicit Windows-native skips. No hosted GitHub CI is required or used for acceptance.

## Installed Windows 10 acceptance

Installed composed source `30a7699c72ae131287a018f59defb38734282174` retains the existing `b678561` native/installer repairs. The PowerShell patch was initially isolated from those then-pending changes and later reconciled with their PR 32 merge. Both PowerShell implementation files have identical Git blobs in the installed composition and public patch.

The target independently verified all 264 exported JavaScript/PowerShell/protocol/CLI source files against the frozen Git manifest. The existing companion builder verified the preceding release and retained its native components and locked dependencies. The standard first-party bundled installer then activated the new immutable package. The update completed at `2026-10-25T15:32:39Z`; the new connected worker is PID 7308, source `30a7699`, Full mode, Stop inactive. Its `policy.status.allowedExecutables` contains `powershell`. A fresh scheduler process inherited the saved Windows user allowlist before the update, and the replacement worker retained it.

Actual connected `process.exec` and `process.start/read` successfully ran direct, UTF-16 encoded and `.ps1` commands. Independent file readback contains exactly `command`, `file`, `encoded`, each once. Reusing the identical direct request ID returned the same process/session receipt without a fourth append. The dedicated native Control shortcut was rebound to the new release using the existing helper; the PWA shortcut was preserved. Windows 10 had only closed managed browser sessions before activation; no Mac or cloud runtime or human browser was changed.

The PowerShell process route is live. The first maintenance launcher ended at 15:37:31 UTC without enrollment. After the owner completed the Windows approval, the elevated setup ran at 15:43:38 UTC and installed the administrator-owned payload plus highest-privilege logon task. Its protected receipt reports `enrolled_not_ready`; native inspection confirms protected storage but a stopped worker. Windows event 4100 at 15:43:40 records `Exception calling Replace ... The path is not of a legal form.` The heartbeat calls `File.Replace` with PowerShell `$null`, which binds as an empty backup path. A disposable native reproduction fails with `$null` and succeeds with `[NullString]::Value`. Corrected startup and positive privileged acceptance remain pending; successful enrollment alone does not close them. No global UAC setting was changed and no actual system repair was dispatched. See [acceptance evidence](evidence/2026-10-25/powershell/acceptance.json).

## What one-time maintenance approval means

PR 30 registers a fixed highest-privilege scheduled task for the Windows owner SID. It has a logon trigger, no end boundary and no execution expiry. Maintenance requests reuse that installed worker instead of launching task-time `RunAs`. The intended approval is once for that Windows installation/account, surviving ordinary agent restarts, Windows restarts and sign-in. This is a persistent OS enrollment, not a stored administrator password or a permanent approval of arbitrary code.

The current draft refuses an existing enrollment and has not implemented its privileged upgrade/repair/uninstall integration. It cannot honestly promise zero future approvals after Windows reinstallation, an account/SID change, enrollment removal or replacement of protected worker code. Ordinary operations should not add another approval; completing the upgrade/recovery mechanism is separate work. Protected sign-in and biometric screens are not enabled by a PowerShell allowlist entry or maintenance enrollment.

The startup correction and a version-bound repair are now merged through [PR 34](https://github.com/kkoly10/personal-commands/pull/34) into draft PR 30's branch. The actual replacement regression passes 20 successive updates; Windows maintenance selection passes 29/29 and Mac passes 24 with five native Windows skips. The prepared repair's five transferred files have independent matching hashes and parser checks on the Windows 10 desktop. Its Windows elevation did not complete; a later native read still confirms protected enrollment but a stopped worker. The desktop shortcut **Repair Personal Commands maintenance** launches that frozen repair. Positive elevated startup/probe/restart/replay acceptance and exposing PR 30's maintenance tools in the connected ordinary agent remain open. This extra repair approval concerns replacing defective protected code, not a new approval for each maintenance request.

Primary Windows contracts: [Task Scheduler privilege level](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-runlevel), [registration and task security contexts](https://learn.microsoft.com/en-us/windows/win32/taskschd/security-contexts-for-running-tasks).
