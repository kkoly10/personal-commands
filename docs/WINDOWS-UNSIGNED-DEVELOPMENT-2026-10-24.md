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
