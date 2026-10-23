# Windows companion installer — development candidate

Owner scope: a normal installer enrolls a Windows computer so the existing connected chat can use its local tools even when the PWA/browser is closed. The PWA is setup/device management; this does not add an AI chat engine to it. Scope SCOPE-040. Base 55d7162f4faab70801bc53dbbd8ffff0cb464954.

## Architecture and build

- Existing AgentRuntime, authenticated hub, durable pairing journal/DPAPI, native supervisor and interactive-user Scheduled Task.
- Existing `build-companion.mjs --windows-service` produces an inventoried Windows payload with Node 24, locked dependencies and previously qualified native helpers. No recipient npm, Git, Node download or native compilation.
- `cloud/connection/scripts/build-windows-installer.mjs --payload <package> --output <candidate-dir> --makensis <compiler>` wraps that payload in a Unicode, normal-user NSIS Setup.exe. It never writes to the public download directory or publishes a release.
- New device: choose the existing `connection.pcdevice` from the signed-in Devices page. Update: retain the saved connection. Candidate selection is an immutable version directory. Source/payload/native preflight precedes task replacement; failed activation restores previous task XML. Shared Stop/privacy/disconnect and credentials are not restored from stale backups.
- `Setup.exe /S /STAGEONLY /D=<new-owned-directory>` is a development acceptance path: stage and verify only, with no pairing, task, shortcut or uninstall registration. `/D` must be the final argument per NSIS.
- Normal uninstall checks the exact source version, removes only that version's task if still selected, and retains shared device state and other versions. Full lost-power recovery automation and automatic update delivery are not claimed.

## Research and adversarial design

NSIS is a build-only packaging codec. Its [normal-user execution level](https://nsis.sourceforge.io/Reference/RequestExecutionLevel) avoids an unnecessary elevation prompt, and its [Modern UI](https://nsis.sourceforge.io/Docs/Modern%20UI%202/Readme.html) supports the setup-file picker. [NSIS 3.13](https://nsis.sourceforge.io/Download) was current when checked. No workflow framework, driver, SYSTEM desktop service or new permission subsystem.

Design challenge covered missing developer PATH, corruption, uncertain pairing ACKs, old/new task ownership, Unicode paths, state/code overlap, junctions, disabled/disconnected state, task rollback, interrupted activation and signing boundaries. Actual-code review added directory overlap refusal, uninstall source binding, task-stop wait, and deletion error handling. Test evidence and qualification status are recorded below after actual execution.

## Qualification boundaries

Available Windows host: Windows 11 Pro, build 26200, x64, Node 24.15.0. No CurrentUser code-signing certificate was present. Existing working native binaries must be verified and reused; do not bypass App Control or rebuild blocked unsigned helpers. Windows 10 has not been exercised on physical hardware. No pristine OS install, publisher-signed public installer, automatic update channel or production installer publication is claimed. The existing live agent remains in place during isolated testing.

Evidence root: `~/Documents/PC-Windows-Installer-20261023/evidence/`. Original source/native prerequisites failure is retained as `mac-focused-01.log`. Final results follow in this report after Windows build and acceptance.

## Final local result

**A real development Setup.exe was built. This is not a public-ready or fully qualified installer.**

- Runtime/build source: `e2f61a5830eb05bcd0c326384e2322b1cb4778f2`.
- Installer: `C:\Users\Komlan\PersonalCommands\qa\windows-installer-20261023\candidate-final\PersonalCommands-Setup-e2f61a5830eb-x64.exe`.
- Bytes: 24,455,726. SHA-256: `d916fb71b1710ae128ab067e9d33268b02de8241d707d02f8f7ed67185597235`.
- Payload: 1,567 inventoried files; tree digest `2576028e6275a8db6b9efb810b69aa73bdbd62bf37e665f64de0de5239690150`; Node 24.15.0 x64; `sourceDirty:false`, `publisherAuthenticated:false`.
- Direct connection-file download was added afterward in web-source commit `7e3e68a`. It exports only the declared one-use setup fields without fetching/consuming the invitation. Invalid, expired and foreign-origin inputs are rejected. This web change is not deployed.

| Newly executed check | Actual result |
| --- | --- |
| Final complete Mac agent suite with configured independent Python/LibreOffice | 941 total: 904 passed, 0 failed, 37 skipped |
| Complete Windows suite at `cb0ac9232cfa4448ff273347efc8314265200354`, using the earlier `0e872ee` bundle | 918 total: 763 passed, **1 failed**, 154 skipped |
| Final Windows installer/companion/pairing/native-preflight/supervisor checks against `e2f61a5` and its actual bundle | **29/29 passed**, no skips |
| Complete cloud/web suite with direct connection-file tests | 116 total: 107 passed, 0 failed, 9 hosted checks skipped |
| Agent source check | 385 JavaScript modules; dependencies exactly pinned |
| Web asset check | 49 assets, existing cohort verified |
| Roadmap integrity | 61 workstreams, 8 gates, 1,169 preserved fragments, 151 MCP tools; does not close product gates |
| Native compilation | NSIS Setup.exe compiled on Windows; existing qualified C# helpers reused after source equality with newline normalization and native launch preflight. Unchanged Swift sources were compared exactly and existing build artifacts reused; no fresh Swift build claimed |

### Actual outcomes and retained failures

The final Windows checks ran the distributed authenticated MCP runtime with no recipient developer PATH, relocated its package, wrote/read an owned Unicode file, verified durable single-effect replay after restart, and preserved an isolated Stop. Real source scripts staged the service bundle, registered and removed a uniquely named disabled task with synthetic DPAPI credentials, preserved local controls, and restored prior task selection after an intentionally failed candidate connection. Real scheduled recovery killed only its owned process tree and reconnected an owned fixture after about 61 seconds. The final task/shortcut tests preserved newer targets and encrypted state, and removed only owned resources.

The first Setup.exe (`4a4717c`) actually completed `/STAGEONLY`; its extracted bundle independently passed inventory/native readback. The later graphical launch of `0e872ee` was rejected by Windows Code Integrity, so no graphical installed acceptance is claimed for it or for the final rebuilt executable. The final EXE was compiled and hashed; its underlying final bundle and installer scripts received the 29 passing owned checks. It was not launched through another route after the signing block.

Original red evidence is retained outside the checkout:

- `mac-focused-01.log`: new worktree lacked ignored native artifacts; exact matching artifacts were copied before the successful runs.
- `windows-focused-original-red.log`: 25 passed, 2 failed. One source assertion assumed LF while Windows checked out CRLF. The other was cleanup treating an already-removed fixture task as a PowerShell failure. Both harness defects were corrected, without weakening product outcomes.
- Original compiler download on Windows was an HTML landing page. Its digest failed; it was not executed. The actual official archive matched the unchanged independent SHA-256 `ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8`.
- `installerPackagedFixtureRed.json`: the earlier payload contained three native QA fixture source files. Packaging now selects only the runtime Windows sources/binaries; final package tests verify fixture omission.
- Adversarial source review found missing shortcut cleanup. Owned `.lnk` tests now prove removal of this version's shortcut and byte-preservation of a newer target. An initial probe passed an unsupported `ShortcutPath` argument to the old script; that rejected probe is retained and is **not** presented as successful uninstall evidence.

### Proven release blocker

Both the GUI installer and the complete-suite native snapshot helper have matching Code Integrity **3033 and 3077** events under policy `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`. The GUI event names the exact Setup.exe; the suite event names `pc-snapshot-recovery-DlOkYS\DesktopAgent.exe`. The test failed at native launch (`spawnSync ... UNKNOWN`), before snapshot assertions. This is an observed signing-policy block, not an inferred macOS permission problem or a passing Windows suite.

The installer has an `asInvoker` manifest and `NotSigned` Authenticode status. No CurrentUser code-signing certificate was found. [Microsoft's App Control troubleshooting guidance](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/appcontrol-debugging-and-troubleshooting) supports interpreting the matching 3077 event as an enforced policy block. No signing-policy change, self-signed trust bypass or retry through an alternative executor was performed to force the rejected launch.

A recognized publisher signing identity/service is needed to sign the installer, uninstaller and bundled native helpers, regenerate inventories after signing, and repeat the actual graphical/clean-machine checks. Signing alone does not certify Windows 10 or every optional backend.

### Preservation and cleanup

Both original devices remained healthy and Full; Stop was absent afterward. The Windows live worker remained PID 17072, and the enabled `Personal Commands Device` task still targets `f6ed05ca04ed-private`. No live-agent replacement, owner-control action, permission change, production pairing, main merge, deployment or public installer publication occurred.

Five retained install/rollback receipts were checked against the real scheduler and original temp paths: all five owned tasks and original install roots were absent. Zero `PC Recovery Acceptance` tasks remained. Owned fixture copies, source, candidate executables, logs and manifests are intentionally retained as review evidence; unrelated worktrees/evidence were preserved. Mac fixture-path readback and final evidence hashes are recorded in `docs/evidence/2026-10-23/windows-installer/validation.json`.

### Open qualification

- Trusted publisher signing and the two rejected native launch paths; complete Windows suite is not fully green.
- Actual normal graphical install/uninstall, new-account pairing and reboot acceptance on a pristine OS.
- Actual Windows 10 machine qualification; the available host is Windows 11 Pro build 26200.
- Document Python/Office/browser backend delivery/readiness on a new computer. This installer bundles the core runtime/native helpers, not licensed Office or every optional document backend.
- Automated lost-power install recovery and a signed update/delivery channel. Existing task XML/journal is retained for deliberate recovery; no automatic recovery guarantee is claimed.
- Public download/production setup wiring and installed-agent rollout remain intentionally untouched. The existing private runtime/plugin was not updated by this source push.
