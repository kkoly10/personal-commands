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
