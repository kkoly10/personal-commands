# Private unsigned Windows installation continuation

Continuation of SCOPE-040; this is not public signed distribution. The owner explicitly approved turning off Smart App Control on DESKTOP-GK1O0VJ for installation and testing. Microsoft Defender and other security settings are outside that authorization.

## Source preservation

The installer branch at `8bdd80303ad4384681b90f37d48b176e2aa1aa09` was clean. Fresh GitHub discovery found main at `695c573399e435bea3d56b5ce8032395d686758b`. This local integration preserves both branches, including the installed `5167ad4` browser runtime and the newer ChatGPT browser-host fixes. It does not merge into main, push, deploy, or replace an installed agent. The two documentary merge conflicts retain both original scope records (040 and 041) and their evidence. No original evidence was edited.

## Newly executed checks

- Mac agent suite: 932 tests, 814 passed, zero failed/cancelled, 118 explicit skips. Optional document backends and Windows-only native checks were not configured for this run. This is not equivalent to the earlier configured Office suite.
- Mac cloud build passed. Cloud suite: 154 tests, 142 passed, zero failed/cancelled, 12 explicit skips.
- Source check: 391 JavaScript modules, dependencies exactly pinned. Both dependency installations used the retained lockfiles; no lockfile regeneration.
- Roadmap integrity passed; original branch-specific records and scope sets were independently compared after conflict resolution.
- Host Node was v26.7.0. The cloud's requested engine is 24.x; npm emitted an engine warning. Actual Windows target Node is v24.15.0 and Windows acceptance must be reported separately.

Raw new logs and the pre-change source hashes are retained in `~/Documents/PC-Windows-Unsigned-20261024/evidence/`.

## Actual Windows boundary observed

The physical target is Windows **11 Pro 25H2**, build 26200.8457, not the separate Windows 10 computer. The current live agent is source `5167ad4b0d7b86c489200142226d17abbbe8911c`; its enabled scheduler selection, stop/privacy-state hashes and encrypted-connection hash were preserved before preparation under `C:\Users\Komlan\PersonalCommands\qa\unsigned-installer-20261024`. Preserve that newer selection and saved connection through any installation or rollback.

Windows Security was opened through its installed Appx application ID. Its App & browser control → Smart App Control page was inspected using native semantic UI. The authorized Off radio button was selected in request `2089d5f4-5300-44c8-a278-0d26c972f8db`. Windows then opened a protected administrator confirmation: the next snapshot returned `WINDOWS_DESKTOP_UNAVAILABLE`, and a read-only check observed `consent.exe` PID 11124. The setting still read 1 (On). The prompt subsequently closed, and a further read still showed On. No registry/policy edits, protected-desktop workaround, or alternate execution of the blocked installer was attempted.

The owner was asked to confirm the Windows prompt locally. Selecting Off is not proof that the setting changed. Native launch/GUI installation acceptance remains pending until actual readback confirms the owner-approved change and the candidate is installed and tested. Source tests and preparation do not establish live installation success.

## Remaining acceptance

Build and verify the combined Windows payload, run target-native regression and rollback checks, complete the original GUI route, read back its exact release/task/health, verify tools through the cloud connection, and compare preserved owner state. Keep clean OS, Windows 10, publisher signing, automatic updates and general commercial readiness open. Original red Code Integrity records remain valid historical evidence.

## Combined candidate prepared on the physical Windows PC

Source checkpoint `d2c4966916ef4f823c66f70ef1d63a01f8deaa98` now has an actual Windows-built Setup.exe, not just a proposed build. The new payload includes 1,588 inventoried files, bundled Node v24.15.0, current browser media runtime and the existing verified native components. All three native C# sources were compared with their installed counterparts; only harmless CRLF serialization was normalized. No new unsigned helper was launched or claimed newly qualified.

- Installer: `C:\Users\Komlan\PersonalCommands\qa\unsigned-installer-20261024\candidate-d2c4966\PersonalCommands-Setup-d2c4966916ef-x64.exe`.
- Size: 24,489,029 bytes. Independently re-read SHA-256: `0dd81b5fe3b24ba266ef830958b542d11fe67dca5389886c753b9098731ba69c`.
- Payload tree digest: `521609dfe4ea8eea04385f803b590dd9e81a2bc0aa34f9cff34d99dc28bc1412`. Authenticode readback: NotSigned. No publisher or public-release claim.
- Fresh Windows installer source/parser/uninstall-preservation checks: 8 passed, zero failures, three deliberate payload-activation skips while Smart App Control remains On. These are not graphical install, full native lifecycle or rollback acceptance.
- Fresh Windows signing suite with the retained SDK/NSIS paths and this actual unsigned candidate: **22 passed, zero failures/skips**. Real vendor-signature verification, unsigned/tampered/wrong-publisher rejection and NSIS finalizer failure controls ran. None signs or installs the development candidate. The initial 20-pass/two-skip run is retained separately.
- Final readback preserved all five initial state artifacts, including the encrypted connection hash, and the exact live scheduler selection. The existing worker remains PID 17404 at source 5167ad4, healthy, Full, and not stopped. Ten exact owned signing-fixture roots were confirmed absent. Source and evidence are intentionally retained.
- Defender service, antivirus, real-time protection, behavior monitoring and tamper protection all remain enabled. Smart App Control still reads 1 (On): the owner-local protected confirmation remains the installation blocker.

The attempt to use `process.start` for a PowerShell host returned `EXECUTABLE_DENIED`; no process started. Inspection confirmed the separate existing Full host-shell capability is enabled, so normal authorized preparation used its documented `shell.exec` contract. No allowlist or permission was edited. Its asynchronous build receipt was reconciled to exit zero without replaying the build.

The [source-bound validation record](evidence/2026-10-24/windows-unsigned/validation.json) includes the new raw logs and original protected-desktop boundary. The actual GUI installation, candidate-native preflight, full Windows regression, isolated lifecycle/rollback and post-install cloud acceptance remain **pending**. No source push, main merge, live replacement or deployment occurred.
