# Windows administrator maintenance setup — 2026-10-26

## Outcome and boundary

The Windows companion now includes a first-party Control-window action to enroll or update its existing, fixed-plan administrator maintenance broker. The ordinary companion installer remains a per-user installation. The separate setup action requests Windows elevation once, then verifies the protected broker by readback. An already enrolled broker with matching source that merely stopped can be reconnected without a new elevation prompt. The package now contains the required installer **and** signed-driver-era updater scripts.

This does not give a remote AI an arbitrary administrator shell. `system.maintenance.run` still accepts declared plans, preserves protected receipts and leases, and remains subject to the installed permission, Stop and Private controls. The local setup action is absent from the remote tool catalog. Windows must grant an administrator token for the **same Windows account that owns the Personal Commands state**; entering a different administrator account at UAC cannot enroll that account's state. The Control window states that requirement and reports a failed handoff. No new human approval ceremony is added to individual fixed maintenance tasks after valid enrollment.

## Adversarial review and corrections

- Baseline reproduction on detached old main failed because the local setup helper did not exist. The original red log is retained in the evidence folder.
- The first design would have asked for UAC even when a matching protected broker was merely stopped. The final helper uses the established wake path, then requires fresh broker readback.
- A forged or malformed local enrollment cannot cause a privileged update prompt. The UI marks it unavailable for local repair. An interrupted update with a protected, owner-bound pending journal remains eligible for the updater's own recovery path; stale, wrong-owner and completed journal controls were rejected in the disposable test.
- Reconciliation with the merged signed-driver updater exposed that the Windows package did not ship `update-windows-maintenance.ps1`. Packaging now requires that script.
- Alternate-administrator UAC credentials change the elevated process's user profile and SID. The existing owner-state check fails closed; the Control text now explains the same-account requirement.
- The Control-window change preserves existing Full/Restricted selection, independent Stop/Private controls, Disconnect and Reconnect. It does not change the Windows installer to run entirely elevated.

## Newly executed checks

- Mac native/control builds passed. Final full agent suite: **1,006 pass, 0 fail, 161 platform/runtime skips** out of 1,167 tests. Focused Mac setup test: 1 pass, 2 Windows-only skips.
- On disposable Windows 11 state and a disposable checkout, the final setup test passed **3/3, zero skips** under a standard token. Direct invocation of the setup script returned `WINDOWS_ADMINISTRATOR_SETUP_REQUIRED` and left the fresh state empty. A forged empty enrollment was rejected. The pending-journal decision accepted matching lineage in an explicit ACL test seam, then rejected wrong owner, wrong task, completed state, and the real unprotected disposable path. Updated Control and setup helpers parsed with zero PowerShell errors. A fresh view showed `action=install` and explicitly named this Windows account's administrator token.
- `node agent/scripts/check-roadmap.mjs` and `git diff --check` passed before the review commit.

Original red and green source hashes, request IDs, and native observations are in [acceptance.json](evidence/2026-10-26/windows-administrator-maintenance-setup/acceptance.json). The disposable Windows 11 fixture was removed after the checks. No installed owner Windows worker, broker, driver or Windows Update state was changed by this branch.

## Remaining delivery

The source path is qualified, but a Windows installer built from it still needs to be published, installed, and accepted on the owner's target computer. The existing Windows 10 broker successfully performs the old fixed maintenance probe without a new UAC prompt; the new signed-driver plan requires one legitimate same-account administrator update before it can run there. The Windows 11 laptop has no enrolled broker. Neither a Windows 11 upgrade nor a same-account UAC setup has been performed by this branch.

Primary Windows references: [Task Scheduler security contexts](https://learn.microsoft.com/en-us/windows/win32/taskschd/security-contexts-for-running-tasks), [Principal.RunLevel](https://learn.microsoft.com/en-us/windows/win32/taskschd/principal-runlevel), and [User Account Control operation](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/user-account-control/how-it-works).
