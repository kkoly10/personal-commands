# Desktop control investigation — October 19, 2026

Scope: owner-requested investigation and repair of the Mac Installer cancellation failure and related desktop/control-delivery limitations. No new permission prompts, enrollment, root service or commercial security features.

## Ground truth and design adversarial pass

Source starts at `7698c26`. Mac installed source is independently composed `4f50003c43ea593e33d23748fbcf20216e0626e8`; that object is absent from this checkout and GitHub. Do not replace its executor with this older checkout. Windows installed source remains `3ddbaac5ea3270aeaa142655ef853da4af8b786f`.

Actual connected Mac calls found Installer PID 53782, its separate SecurityAgent PID 53790, both running as UID 501. A screenshot showed a Touch ID/password dialog with Cancel. Installer Accessibility exposed its own Preparing for installation window, not the authentication dialog. Escape was delivered to Installer's PID; the prompt remained. Normal quit produced an Installer-busy alert, which was dismissed with its exact OK control. The mouse tool returned `COORDINATE_CLICK_DISABLED`. No force quit, authentication, permission change or root escalation occurred.

Apple's SDK `AXUIElement.h` documents system-wide accessibility and exact element PID discovery. Apple's Authorization Services documentation distinguishes administrator operations and privileged helpers from GUI access. These do not establish that a root process could automate Touch ID. References:

- https://developer.apple.com/library/archive/documentation/Security/Conceptual/AuthenticationAndAuthorizationGuide/Authorization/Authorization.html
- https://support.apple.com/guide/mac-help/allow-accessibility-apps-to-access-your-mac-mh43185/mac
- `/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/System/Library/Frameworks/ApplicationServices.framework/Versions/A/Frameworks/HIServices.framework/Versions/A/Headers/AXUIElement.h` (read on the Mac)

Before implementation, challenge the design against another same-name app, replaced PID/window, multiple dialogs/buttons, inaccessible Accessibility controls, localized labels, disappearing dialogs, a successful event without actual dismissal, disabled capture/click controls, and oversized image results. Detection must be independent of foreground application selection. Cancellation must never select a password/Touch ID/Allow/Install control or infer success from event submission. Existing owner-selected controls, privacy and stop remain authoritative.

## Findings

| ID | Severity / type | Reproduction and ownership | State |
| --- | --- | --- | --- |
| DC01 | P1 integration gap | `ui.snapshot` inspects the foreground application's focused window; SecurityAgent is a different process. `ui.focus_app` first tries `open -a SecurityAgent`, which cannot locate that system agent. DIAG-01, REMOTE-02. | Repair in progress; native acceptance required |
| DC02 | P1 correctness limitation | `ui.key` returns `acted:true` after posting to the verified Installer PID. This is event submission, not observed Cancel or browser refresh completion. QA-02, REMOTE-02. | Explicit dialog verification in progress |
| DC03 | P2 integration gap | Full profile retains `allowCoordinateClicks:false`; description incorrectly says the restriction applies only in Developer mode. Policy refusal is correctly enforced, but discovery/description obscures the limitation. DIAG-01, AUTH-01. | Diagnostics/metadata repair in progress; permissions will not be silently changed |
| DC04 | P1 code defect | Cloud `content()` removes every truthy `data` property, even for base64 file reads without an image MIME type. An image marker replaces bytes without an image block. CONN-01, FS-6, REMOTE-01. | Three new regression groups failed before repair; focused suite now passes |
| DC05 | P2 code defect | `devices.call` does not pass the selected native tool name to result formatting. UTF-8 files/tasks have different presentation from original bindings. CONN-01, MULTI-01. | Regression failed before repair; focused suite now passes |
| DC06 | P2 integration gap | Retina screenshots exceed the configured 2 MiB base64 read limit; tool supplies no bounded preview or geometry. Screenshot viewing required several manual conversions. REMOTE-01, QA-02. | Preview/geometry repair in progress |
| DC07 | P1 delivery limitation | Windows extended native components remain blocked by Windows App Control; basic installed 94-tool executor works. EXP-01. | Preserved existing limitation; no signing or OS-policy bypass |
| DC08 | P2 release provenance gap | Current Mac executor is newer than this checkout; its source commit is not fetchable from GitHub. BASE-01, CONN-02. | Preserve baseline; any update must use an explicitly verified composition and rollback |

The earlier connection-refresh uncertainty is resolved separately: this chat now exposes all six device tools. A real `devices.call` to Windows `system.info` completed with request `2ea5a09b-57cb-4115-ae68-c5bb59878774`. Both devices were online. Missing Windows discovery was a cached client catalog, not a need for root access.

## Delivery rule

Keep source/test success, installed capability, actual connected execution and real effect verification separate. No ten-out-of-ten or commercial-grade certification follows from this scoped repair. Record post-implementation attacks, exact counts, installed composition and remaining handoffs below when completed.

## Native experiment and second adversarial pass

The separate native helper compiled on the actual Mac. Its first read-only run reported Accessibility and capture access available, `runsAsRoot:false`, and one SecurityAgent dialog with an exposed Cancel button. This independently disproved a root requirement for this cancellation.

Actual native test via connected Personal Commands terminal, request `a2e04d6b-6d38-4777-a775-24e3ac7957e6`, 2026-10-19 03:37 UTC:

- Changed PID, changed window number and changed dialog identity each returned `SYSTEM_DIALOG_CHANGED`; the original dialog remained visible.
- Exact inspected identity pressed Cancel once and returned `dismissalVerified:true`, `authenticationGranted:false`.
- A separate enumeration found zero authentication dialogs. A stale repeated identity returned `SYSTEM_DIALOG_CHANGED` without another press.

This is a real effect from the isolated candidate, not yet proof that the new tools are installed or callable through the production dispatcher. The prior executor and selected permissions were unchanged during the experiment.

Post-implementation source review added an explicit Accessibility element PID check before Cancel. It also corrected Retina geometry to use display-mode pixel dimensions; logical bounds and backing scale remain separate. Adapter tests cover unverified effects, invalid results, missing/stale helper builds, Windows non-support, Restricted mode, privacy and stop. Capture tests cover original preservation, bounded preview attempts and temporary-file cleanup. Cloud tests cover binary results, both screenshot routes, arbitrary data and UTF-8/task normalization.

An additional existing Windows test failure was observed in `reliability-qa-fixes.test.mjs`: the Mac owner-control mutation test receives `PLATFORM_PROVIDER_NOT_IMPLEMENTED` before its expected Mac policy error. The new focused batch passes separately. No claim is made that the whole Windows suite is green.

### DC09 — packaging defect caught before rollout

P1, CODE_DEFECT, BASE-01/CONN-02. First candidate preflight rejected generated registry syntax. The staging script used JavaScript replacement-string semantics on inserted source; the schema pattern ending in `$'` was expanded as replacement context and corrupted the registry. The running service stayed at the original source. A regression reproduced the exact metacharacter expansion, then passed with callback-based literal insertion. Staging now syntax-checks generated modules before writing its verified rollout plan. The failed staged candidate is retained as diagnostic evidence, never activated.

The first full Mac source suite completed with 565 tests: 553 pass, 12 explicit platform skips, zero failures/cancellations. The corrected updater adds two regressions and requires a new candidate and preflight; these counts must not be silently reused for later source changes.

## Installed outcome

Mac overlay `1b2e906ebdbec3761d1dacebd904223792210472` is installed over the preserved `4f50003` executor. The updater verified identical existing desktop-helper and Control-app bytes, retained permission configuration, passed isolated preflight and recorded `phase:verified` after reconnection. Full Control and owner trust persisted. The corrected source suite passed **555 of 567 tests, with 12 explicit platform skips and zero failures/cancellations**; syntax/pinned-dependency checks and the filesystem/process self-test also passed.

The production cloud is READY at `9552baeb8799ed1d59c3763f43bb46abef2c187b`, deployment `dpl_BRGMiC7aCozKotwi88gKRRpVsRsy`; the later updater-only commit does not change cloud code. Twenty focused cloud HTTP/store tests pass. No opt-in live-database fixture tests were run.

Actual calls from this conversation verified:

- Windows binary bytes and Unicode text arrive intact through `devices.call`.
- Both computers are online; the Mac advertises 124 tools and Windows 94.
- `ui.system_dialogs` is callable through `devices.call`, reports actual Accessibility/capture access and normal-user execution, and separates 1440×900 logical bounds from 2880×1800 display pixels.
- The installed `ui.cancel_system_dialog` rejects the retired dialog identity. The positive real cancellation occurred during the isolated native experiment; no new authentication dialog was created merely to repeat it through the newly registered tool.
- A 2,952,420-byte PNG capture arrived as a 300,912-byte JPEG preview and rendered in this chat. The original PNG remains saved. Replay of the same request returned identical image bytes; its completed receipt retains the result. Visual inspection confirmed the authentication prompt is absent.

DC01 is repaired for the observed SecurityAgent family. DC04/DC05/DC06 are deployed and connected-tested. DC03's misleading availability description and health diagnostics are repaired; the owner's coordinate-click setting stays disabled. DC02's general keyboard limitation remains explicit: delivery alone is not task completion, while the new Cancel action verifies disappearance. DC09's corrected literal insertion and generated-code checks are source-tested and used by the successful installation.

Remaining work: qualify other system-dialog families and protected/login screens, Windows components blocked by App Control, physical sleep/wake/reboot and sustained reliability. Neither a root service nor blanket authentication automation was added. A delayed legacy tool response during cloud replacement was reconciled through current device calls; no continuous-availability guarantee is inferred.

Evidence: [source and native experiment](evidence/2026-10-19/desktop-control-source-and-native.json), [installed connected acceptance](evidence/2026-10-19/desktop-control-installed.json). Screenshot pixels, credentials and private configuration are excluded from committed evidence.
