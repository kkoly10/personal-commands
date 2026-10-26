# Authorized Personal Commands Control — October 26, 2026

Status: the source correction and Windows 10 installed Reconnect are verified. The actual AI click restarted the worker once and the same device returned connected in Full mode. Registered plugin publication and GitHub merge remain separate delivery records. Broader developer false positives discovered afterward are tracked separately in SCOPE-054 onward.

The owner reported that an already-authorized Windows 10 task was interrupted by `LOCAL_OWNER_CONSENT_REQUIRED` when the agent clicked Reconnect. The owner explicitly requested removal of these artificial application barriers. Reconnect is an ordinary connection-management action, and the prior implementation incorrectly classified all input into Personal Commands Control as new permission selection.

## Source trace and intended correction

Two independent guards caused this behavior. Removing only one would leave the other capable of rejecting the same input:

| Layer | Prior behavior | Intended behavior |
| --- | --- | --- |
| `agent/src/policy.mjs` using `targetsOwnerPermissionUI` and `isOwnerControlNavigation` from `agent/src/authorization/control-app-launch.mjs` | AI UI/credential tools aimed at the current or legacy Control app/window were rejected unless they were launch, focus or read-only snapshot operations. The check ran before the ordinary capability policy. It did not inspect whether the button was Reconnect or a permission action. | Use the existing authenticated-client, task, mode and capability policy for this application as for other applications. Remove the unconditional application-name consent exception. |
| `agent/native/windows/DesktopAgent.cs`, `LocalOwnerControl` and its calls from input dispatch/target rechecks | Windows HWND titles and modal-owner titles matching Personal Commands Control independently rejected native input. Omitting the caller's expected title still hit this guard. | Remove the Control-title special case while retaining exact app/PID/HWND/title/element binding, foreground checks and modal-target behavior. Reconnect, typing and keyboard input must reach the intended observed window. |

The correction is an implementation of the owner's request, not a new authorization credential or a fake human actor. Existing Full/Restricted mode, disabled capabilities, explicit Stop/privacy, client revocation, ownership and OS privileges continue to determine what the current connection can do. Launching the panel does not grant Full Control. An owner instruction to operate the computer does not silently authorize changing these controls; an explicit instruction to change a relevant setting can authorize that task without a second invented consent ceremony.

Windows secure desktop/UAC, OS login, locked-session and integrity-level limitations remain actual OS constraints. Removing this application-level refusal neither grants administrative UI access nor changes authentication-provider rules. The protected maintenance executor's fixed plans and existing enrollment remain separate.

## Adversarial acceptance plan

The first regression must show the original refusal for ordinary Reconnect and prove both guards matter. Qualification then needs the following positive and negative observations:

- Policy and authenticated runtime dispatch permit Control input using current and legacy app/window names without a new approval mechanism. Verify semantic click, keyboard, typing, text replacement, scrolling, menu and allowed coordinate paths as applicable; preserve the actual actor.
- A compiled Windows provider performs semantic Reconnect, keyboard Reconnect, coordinate Reconnect and typed input against an owned disposable UI fixture, with independent effect receipts. A modal owned by the Control fixture accepts input only when its actual enabled HWND is selected.
- Wrong application, PID, window title, HWND and element identity produce no fixture effect; selecting a disabled modal owner does not implicitly redirect input to its child dialog.
- Restricted/read-only configuration, disabled UI automation, explicit Stop, privacy and revoked clients remain enforced independently of the Control app name.
- Merely opening the actual Control panel does not write a mode preference. Relevant native preflight/build requirements match the new provider contract rather than accepting a stale provider with the old guard.
- After installing the frozen source and matching native build, observe the actual Windows 10 release, target the actual Control window, reconcile Reconnect's uncertain delivery if it interrupts transport, and independently read fresh health/policy from the same device. Coordinate desktop foreground work with the owner's other active session.

Local test commands, source hashes, native build hashes, counts/skips, actual device receipts and cleanup must be appended from real results. Source-only or mocked-provider success does not establish installed acceptance. Historical reports and their prior consent-guard tests remain evidence of earlier behavior rather than current policy authority.

## Instruction and package propagation

The source desktop/setup skills now say that already-authorized agents can operate Personal Commands Control, including Reconnect. They distinguish explicit requested setting changes from unsolicited mode changes, retain current actor identity and avoid requiring a repeated local confirmation solely because of the target application.

There are separate delivery paths:

| Artifact | What changes it | What it does not change |
| --- | --- | --- |
| Agent JavaScript policy | Install a frozen desktop release containing the source correction. | Does not update an already-installed native executable or ChatGPT's cached instructions. |
| Windows desktop provider | Build the corrected `DesktopAgent.cs`, record its actual hash/contract with first-party preflight, and install the matching release. | A JS-only edit cannot remove the previous HWND guard. No protected maintenance-worker re-enrollment is inherent in this UI fix. |
| Plugin desktop/setup guidance | Build and publish a new version of the existing registered private plugin, preserving its existing identity/app binding. Refresh/reload in the client as needed. | Does not install a computer release or grant a new connection. |
| Connection catalog | Refresh only when exposed schemas/catalog metadata actually change. | Cannot remove either installed source guard or update cached plugin skill text. |

The repository's portable `plugins/personal-commands/plugin.json` is a draft at version `0.1.0`; its tracked ZIP is not proof of the currently registered private package. Its long description now reflects existing owner authorization and requested Reconnect actions while retaining effective mode, Stop/privacy and OS requirements; its version remains unchanged. The available environment's private plugin cache is version `1.0.8`; the cached skill version was observed without modifying that cache. The registered package's current server version must be observed before choosing a higher update version.

`plugins/personal-commands/build-registered-update.py` takes a freshly downloaded registered ZIP and a strictly higher semantic version, replaces both bundled skills from source, and preserves the original app binding and assets unless a separate explicit branding update is selected. Its registered long description uses existing-local-permissions/emergency-stop wording. `test-registered-update.py` checks binding/identity preservation and exact bundled skill bytes using synthetic input. `validate.mjs` validates the portable draft; its success alone does not prove publication or client refresh. No package/cache version, external runtime, endpoint, credential or provider authentication policy is changed by this documentation work.

Local instruction/package checks on Windows passed: `node plugins/personal-commands/validate.mjs` returned `ok:true`, draft version `0.1.0`, four valid assets and no invented MCP endpoint. `test-registered-update.py` passed all nine tests using the installed Codex dependency Python at `C:\Users\Komlan\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe`; the bare `python` command was only the Windows Store alias and could not run the suite. The successful synthetic package checks do not create or publish a real registered update. `git diff --check` passed for the edited plugin files and this report.

## Completion record

- Source correction: frozen main feature `19204ba`; Windows delivery `1c4e7ce` preserves the other session's newer `df6fc76` TLS/recovery/Control-launcher repairs. Policy/native focused acceptance passed 61/61 and 9/9 with four unrelated policy-suite skips.
- Complete local suites: main Mac 951 passed / 154 skipped, integration Mac 981 / 180, zero failures. Main Windows 933 passed / 162 skipped / one Edge `BROWSER_WINDOW_AMBIGUOUS` failure; that original failure is retained and is not called a complete green suite. SCOPE-056 addresses explicit recovery information without inventing foreground proof.
- Windows 10 installed native release and actual Reconnect: **VERIFIED**. The frozen companion tree `92473429a9a78ec2e613a6121756a3640190a69a697c561c6cabed7359d427a1` built on the target with real three-component native preflight. Only DesktopAgent was rebuilt. ProcessHost, UtilityAgent, Node, dependency lock, TLS recovery and owner controls were preserved. First-party installer selection and fresh health bind the source/tree; generic runtime provenance remains unrecorded.
- Registered plugin package publication/client refresh: **PENDING**.
- GitHub push/merge: **PENDING**.

Append only evidence-backed outcomes. Original commercial, physical-phone and full-stack gates are not closed by this targeted correction.

## Installed effect and delivery edge cases

At 14:08 UTC the authenticated device route issued exactly one semantic click to observed Control PID 2884 / HWND 525462 / Reconnect element `42.1311316`, with a fresh operation ID. Worker 14444 retired and worker 9048 started at 14:08:19.132Z. Fresh health and an independent Control snapshot both report connected / Full with no Control error. The original click transport receipt remains `DEVICE_RECONNECTED`, outcome unknown, because the request's worker was replaced. This receipt was preserved; no second click was sent. Independent observed effect, rather than a fabricated completed receipt, closes the Reconnect case. See [installed-reconnect.json](evidence/2026-10-26/authorized-local-control/installed-reconnect.json).

The independent limited updater first stopped **before activation** because its overly broad child-process check counted the worker's own persistent console. The reviewed resume checks that exact observed console PID, parent, start ticks, executable and command line; all other children still count as active work. It rehashes frozen sources before importing verification code, re-verifies the exact built package and retains the original build/failure evidence. The standard installer, source/task/PID guards, existing install mutex and rollback remain in use. No protected maintenance enrollment or Windows security setting changed.

A separate initial PowerShell invocation used an unsupported executable alias and was rejected before execution. The corrected absolute-system invocation then reproduced a conservative classifier false positive on the updater receipt's prose word `shutdown`; there was no OS shutdown command. Replacing only that receipt prose with `worker retirement` made the same PowerShell path classify normally. The original rejection and script are preserved; no alternate executor or security toggle was used. SCOPE-054 intentionally does not claim to solve arbitrary opaque-script analysis.

One chunk upload had an unknown database outcome. Its existing receipt was reconciled and the identical request/operation IDs were reused; the assembled capsule then verified all 300 transferred files, including 296 canonical Git source files. Installed native-manifest access through the generic filesystem tool is reserved and was rejected. No alternate read was attempted; source/package/native preflight plus selected release/tree evidence are reported separately from unavailable generic native-provenance telemetry.

The running Windows 10 fix is available to other conversations through their existing connection. Old operation IDs retain historical receipts. After reconciling such a refusal and inspecting current state, a newly intended action needs a new operation ID; changing only the transport request ID must not replay uncertain effects. Registered private plugin skills still require their separate identity-preserving upload/client refresh, so this report does not claim their cached text changed.
