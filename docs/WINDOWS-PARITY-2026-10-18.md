# Windows native parity continuation

> Latest installed runtime: [Windows startup recovery](WINDOWS-STARTUP-RECOVERY-2026-10-19.md) records source 03c2f9e, preserving the bf4e212 qualified native executables. Reboot/login was verified October 20. [Windows targeting and full-stack acceptance](WINDOWS-WINDOWS-AND-FULLSTACK-2026-10-19.md) records the verified representative workflow. Broader parity, sleep/wake and complete Windows-suite qualification remain open.

Scope SCOPE-019 continues SCOPE-018 under the owner's explicit request for research, a design adversarial pass, implementation, and another adversarial pass. No new approval workflow or security-product feature is part of this scope. Existing privacy, stop and actual Windows/provider requirements stay in effect.

## Research and implementation decisions

The starting live catalogs contain 87 Windows and 122 Mac tools. The exact gap is preserved in [the comparison evidence](evidence/2026-10-18/device-parity-and-mac-diagnosis.json). Counts alone do not qualify parity.

- [Windows Settings URI reference](https://learn.microsoft.com/en-us/windows/apps/develop/launch/launch-settings): use documented `ms-settings:` pages; opening a page does not prove it is displayed.
- [Windows Core Audio endpoint controls](https://learn.microsoft.com/en-us/windows/win32/coreaudio/endpoint-volume-controls): read/set endpoint scalar volume and verify mute preservation.
- [Explorer selection API](https://learn.microsoft.com/en-us/windows/win32/api/shlobj_core/nf-shlobj_core-shopenfolderandselectitems): reveal an exact item with shell APIs rather than interpolating Explorer arguments.
- [ZIP archive API](https://learn.microsoft.com/en-us/dotnet/api/system.io.compression.ziparchive): native .NET archive handling, Windows member validation, bounded extraction and transactional destination creation.
- [Windows Update Agent](https://learn.microsoft.com/en-us/windows/win32/wua_sdk/searching--downloading--and-installing-updates): search only, with no installation or reboot in `system.update_check`.
- [WinGet upgrade contract](https://learn.microsoft.com/en-us/windows/package-manager/winget/upgrade): exact package IDs for one update, actual aggregate status for all updates, no forced pinned/unknown upgrades.
- [Outlook feature comparison](https://support.microsoft.com/en-us/outlook/getstarted/feature-comparison-between-new-outlook-and-classic-outlook): new Outlook does not support Outlook Object Model. A classic COM adapter cannot be claimed to work with new Outlook.
- [Phone Link requirements](https://support.microsoft.com/en-us/windows/apps/phonelink/phone-link-requirements-and-setup) and [calling setup](https://support.microsoft.com/en-us/windows/apps/phonelink/setting-up-calls-in-the-phone-link): Windows phone controls depend on a paired phone and Bluetooth; installation alone does not prove readiness.
- [FaceTime on Windows](https://support.apple.com/en-ie/109364): browser participation requires a FaceTime invitation. Native Apple calling APIs are not Windows APIs.

## Design adversarial pass

| Case | Weak design rejected | Implementation/acceptance |
| --- | --- | --- |
| Zip contains `..`, ADS, device names, case collisions, symlinks or parent-file collisions | Extract first and inspect afterward | Validate all members before extraction; stage a new destination and move on success. Preserve any existing destination. |
| Archive destination is inside the source | Recursive self-inclusion | Reject before opening the output archive. |
| Helper waits indefinitely or a privacy/stop transition occurs | Detached untracked utility process | Run long utilities and package tools through the existing owned process manager; stdin accepts structured input. |
| A visible terminal exits nonzero or is still running | Return success immediately after launching | Observe actual PowerShell exit or return a tracked pending session. |
| Menu labels duplicate, window replaced or another PID matches a name | Guess coordinates or pick the first match | Exact foreground app/window/PID and unique UIA menu path; independent fixture effect. |
| A Windows installer opens | Claim application installation completed | Explicit `installerOpened` and `installationVerified:false`; ZIP portable installation is a distinct transactional effect. |
| New Outlook installed, classic profile absent | Advertise classic COM success | Record actual app/provider prerequisites and implement the selected Windows equivalent separately. |
| Phone app installed without pairing | Claim working messages/calls | Require actual provider readiness and configured-phone acceptance. |

## Implementation and second pass in progress

The first source batch adds native system/Explorer/archive utilities, Windows update discovery, WinGet updates, visible PowerShell, exact menu paths and exact-PID app recovery. `dev.http_probe` is shared with Windows rather than needlessly platform-disabled. Native provider handlers receive the existing process manager internally; no caller argument can select a different manager or identity.

An earlier native build passed six physical Windows cases. Subsequent newly compiled binaries were blocked by Windows App Control (Win32 error 4551; Code Integrity events 3033/3077). That historical run does **not** qualify the current native build. No current native parity or credential-fill acceptance is claimed. The owner confirmed no signing certificate or Azure Artifact Signing account exists. The signing path is documented in [Windows publisher signing](WINDOWS-PUBLISHER-SIGNING.md); Windows policy was not disabled or bypassed.

The second pass corrected COM HRESULT/context marshaling, quadratic archive collision checks, helper stdin ownership, and a draft design that waited for a GUI installer as if it were a short command. Peer menu discovery now constrains root ownership as well as PID. Its physical verification remains open.

It also found and repaired real shared-runtime defects on Windows:

| Finding | Type / severity / workstream | Reproduction and repair | Current evidence |
| --- | --- | --- | --- |
| POSIX directory fsync throws EPERM on Windows | CODE_DEFECT / high / JOBS-01, AUTO-03 | Client, task and routine writes failed before useful persistence. Keep regular-file fsync and atomic rename; skip unsupported directory fsync on Windows. | Persistent task replay, saved routine recovery and registry corruption/revocation tests pass. No NTFS ACL or sudden-power-loss directory durability claim. |
| POSIX mode bits treated as Windows ownership | CODE_DEFECT / high / MULTI-01 | Valid Windows records/markers were rejected by uid/group-mode assumptions. Apply those checks on POSIX; retain file type, link, identity, size and format checks everywhere. | Actual Windows reload and corrupted-state negative tests pass; POSIX mode negative controls remain. |
| Cloud transport did not provide durable authenticated task/routine ownership | INTEGRATION_GAP / high / MULTI-01, AUTO-03 | Saved routines could not restore their owner after restart. Bridge server-verified principal digests into existing client records; never reenroll revoked owners. | Two Windows cloud-runtime cases pass, including wrong-owner, restart and revocation. Synthetic mail provider only; no actual mail sent. |
| Shutdown could release device authority before child processes ended | CODE_DEFECT / high / JOBS-01 | Child work could still own files after runtime.close. Await tracked process completion before releasing authority. | Privacy/lifecycle and real Windows descendant ownership cases pass. |
| Fresh native build blocked by actual OS signing policy | INTEGRATION_GAP / high / EXP-01 | New UtilityAgent launch fails with 4551. Preserve the existing native installation and preflight new releases before activation. | No signing identity exists; current extended native acceptance OPEN. |

Three focused candidate batches pass **137 tests, zero failures/cancellations, six explicit platform-related skips**: 48 platform/device/task tests, 54 durable task/routine tests with six skips, and 35 existing idempotency/authorization regression tests. The six skips are two existing Mac Mail script tests, two POSIX mode tests and two file-symlink tests requiring Windows privileges unavailable to this runner. Corrupt-state checks still run on Windows. Synthetic mail/UI providers are explicitly registered in tests rather than relaxing production platform checks. Descendant fixtures now create a persistent Windows child and independently observe its parent's exit, instead of assuming the Windows Job host is the command's root process. The source workspace-lease implementation needed no change. `node agent/scripts/check.mjs` validates 254 modules and pinned dependencies. The latest DesktopAgent source compiles; no claim of current native launch qualification follows from compilation.

The whole-Windows run was interrupted and reported 430 passes and 103 failures before interruption. [The incomplete result](evidence/2026-10-18/windows-parity-whole-suite-incomplete.json) is retained. Those failures include the actual defects above, Mac-specific fixtures and remaining unclassified failures; the suite is **not green**. No tests were silently removed to claim parity.

Native-dependent providers are advertised only when the three native executables match a complete launch-qualified manifest. A runtime-only update preserves the prior native executables and dependency lockfile, checks the preserved executors before switching, records hashes and the previous task definition, uses the existing installation mutex, and restores the prior task on readiness failure. Six new compatible Windows providers plus the shared HTTP probe can be installed independently; this is not a complete native bundle.

## Installed cloud acceptance

Installed runtime source **3ddbaac5ea3270aeaa142655ef853da4af8b786f** now advertises **94 Windows tools**, while the Mac advertises 122. Both preserved native executables match their pre-update SHA-256 hashes. The exact task definition, live process path and immutable source checkpoint were independently checked. See [installed evidence](evidence/2026-10-18/windows-parity-installed-runtime.json).

Actual owner-authenticated cloud calls verified:

- File write/append/read task and identical operation replay; independent local contents show one append.
- A saved HTTPS download routine completed and its downloaded bytes match an independently fetched SHA-256 digest.
- Terminating only the verified owned Windows worker caused its existing supervisor to restart it automatically. Cloud health returned a different PID from the same installed release.
- After that restart, the completed task replayed without another append, the routine retained its owner/history, and the identical occurrence ID returned the same completed receipt without downloading twice.
- The acceptance routine was removed and its absence independently listed. Owned fixture files/receipts remain as evidence; no real email/message/call was sent.
- The local HTTP probe reached an owned localhost fixture exactly once. System-volume ejection and an injected/ambiguous package ID were rejected.
- WinGet update discovery returned exit 0 and Windows Update discovery returned result code 2. No package/OS updates were installed and no reboot was requested.

This is a successful installed runtime slice. Physical installer rollback failure, full native UI/credential acceptance, communication integrations, lid/sleep/wake and the whole Windows suite remain open. The public stable installer is still the prior a96136e package; the new extended native package was not published.

The final cloud-health check encountered one transient error with numeric code 23. A fresh read-only check with an explicit request ID completed successfully against the same worker in Full mode. The earlier request had no recorded request ID and was not reconciled. This does not establish continuous cloud availability or close outage/soak acceptance.

GitHub Actions did not start its Windows, Linux or Mac jobs. GitHub's annotation reports failed account payments or a spending limit. This is not a passing CI run. The already authorized connection refresh also remains unverified: the available browser is signed out of ChatGPT, and this chat still exposes its old Mac-only tool list. Direct cloud routing was tested through the protected owner client, not falsely attributed to refreshed chat bindings.

Windows has new Outlook and Phone Link installed. No classic Outlook profile was found. Mail provider selection and phone pairing remain unverified. After the owner explicitly requested dismissal, Computer Use attempted the permission dialog's No button; the tool rejected the target because PickerHost exposed no targetable window. No click went through. No passkey enumeration was permitted and no real mail, message or call was sent.

Both cloud devices returned actual successful health on 2026-10-19 at 02:18 UTC. The Mac reports source dfb6ae2; the newer eager-startup source repair is not yet verified as installed. An online observation does not qualify lid-close/sleep/wake recovery.

Status: IN_PROGRESS. Do not describe this work as complete parity, installed acceptance or commercial certification yet.
