# Windows local Full Control repair

Owner request: fix the newly installed Windows 10 computer remaining in Developer mode. Scope continues SCOPE-040; no original gate is closed by a source test.

## Frozen ground truth and initial failure

Fresh main 93334d452990e4522bd69c54355316b12d57ecef and retained installer branch 957234899cc56385b976f3c47dca248b1d53050f are reconciled at e650872. The current account/browser/publication code is preserved. Actual Windows 10 device 168acccf-016e-492c-8543-26b8b33c7049 installed source d2c4966 and reports connected/healthy but configured and effective Developer. The Windows launcher requests full, while loadConfig correctly requires a local selection for installed releases. The Windows control panel omitted that selection entirely. The older Windows computer has no RELEASE metadata and retains its prior legacy Full behavior; that different path concealed the fresh-package gap.

The previous PowerShell probe was refused as EXECUTABLE_DENIED. Direct process execution forbids shells even in Full mode; this exact refusal alone is not proof of a mode bug. The separately observed policy disables shell.exec and managed browser operations because effective mode is Developer. The eventual live check must use the supported Full-mode shell route.

## Design and adversarial pass before implementation

Reuse the existing five-field local selection and LocalConsentAuthority. Add Full/Restricted buttons to the existing Windows panel, a local risk notice with No as default, atomic selection/readback, restart through the existing task lifecycle and bounded running-worker mode metadata. Open the panel from installer Finish. No MCP mode setter, hidden activation flag, new signing/authentication service or automatic elevation.

Challenge: environment flags or installer success must not invent a human selection. New installs without selection stay Restricted, and upgrades preserve an existing preference. Challenge: selection is not effective-mode proof; unknown, stale, wrong-process or mismatched receipts cannot produce verified Full. Challenge: mode restart must preserve separate Disconnect, Stop and Private markers. Challenge: read failures must not kill the worker or replay work. Challenge: the new Windows window must match existing human-local permission UI protection.

Research: Microsoft documents owner-bound WinForms confirmation with an explicit default button in [MessageBox.Show](https://learn.microsoft.com/en-us/dotnet/api/system.windows.forms.messagebox.show?view=netframework-4.8.1) and same-volume atomic replacement in [File.Replace](https://learn.microsoft.com/en-us/dotnet/api/system.io.file.replace?view=netframework-4.8.1). Actual Windows PowerShell 5 parsing and execution remain required; API documentation is not native acceptance.

## Original red evidence

mac-control-original-red.tap preserves missing Full UI and missing telemetry, plus an independently identified fixture omission: copied source needed protocol schemas. That fixture is corrected without changing expected outcomes. Subsequent checks and native results are recorded when executed. All temporary mode records and destructive controls belong only to fresh owned fixture directories. No live selection is written by the agent.

## Native implementation challenge

At fa0a462, actual Windows compilation and all three native component launch preflights passed. Native focused tests found two failures from the same PowerShell 5 binding defect: File.Replace with a null string backup argument became an illegal empty path. Replace now uses a unique same-directory backup, retained on failed verification and removed only after exact selection readback. Native red output is retained. The Mac suite at that source passed 819/939, zero failures and 120 explicit platform/backend skips.

A second source challenge reproduced a stale local-selection reason after revocation: effective mode became Restricted but health still displayed its startup Full reason. Health now reads the current selection. UI restart errors persist across timer refresh. The installer Finish action reuses the already-installed desktop shortcut and its established launch arguments. No global execution policy or endpoint protection is changed. Current source tests cover incorrect field types, extra/missing metadata, unsafe destinations, failed telemetry, disconnected mode choice, live revocation and cross-restart persistence. Expanded/native qualification follows separately.

## Second implementation review: actual Windows surface

The corrected native focused suite at ce7343c passes 25/30 with five explicit skips (payload-dependent tests are enabled separately in the complete run). Both real source and payload native preflight pass. Source inspection found that permission guarding only a caller-supplied window title is insufficient for a PowerShell-hosted window: a caller can omit the title. The native target handler now checks the actual HWND and modal-owner chain before input, while still allowing inspection/focus. A matching native feature contract prevents shipping the new UI with an older unguarded helper. This is an extension of the existing local-owner boundary, not a new authorization system. Actual disposable native guard probes are retained separately when run.

Microsoft's [PowerShell encoding guidance](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_character_encoding) confirms that Windows PowerShell 5 misreads non-ASCII scripts without a BOM. The panel uses ASCII, including its actual guard-matched window title; source and real window-name checks cover this. Source-level assurance remains distinct from actual Windows UI readback.

The ce7343c Windows complete agent run passed 775/930, zero failures and 155 explicit platform/backend skips, including its available payload-dependent installer checks. Its cloud suite passed 229/243, zero failures and 14 explicit skips. Native payload verification and NSIS compilation also succeeded. This candidate is retained for evidence, not published as the final UI repair.

The actual native adversarial probe then reproduced omitted-title input on an owned, inert lookalike control window: Return invoked its synthetic Record fixture button and created the owned effect receipt. No real Full preference or live owner control was touched. Original red is retained. The first two visibility probes used the wrong hidden process startup flag and observed no window; stderr was empty and the child remained running. The corrected fixture uses the same explicit hidden-console argument as the installed shortcut while permitting its GUI to render. It reproduced the native input gap in about two seconds. Final native guard and real panel replays follow on the corrected source.

## Frozen repaired artifact and native replay

Runtime source 0622e00860d56743f3f0671e741483cec9a8a855 has a fresh Mac complete run: 941 total, 819 passed, zero failures, 122 explicit skips; syntax checks also pass. The actual Windows focused run has 32 total, 27 passed, zero failures, five explicit skips. It renders the real first-party WinForms panel, verifies its actual controls, blocks omitted-title and modal-owner input into local permission selection, retains an ordinary PowerShell GUI positive control, and executes a real Full-mode shell command through AgentRuntime in an owned disposable state. These are actual native observations, not acceptance of the owner's installed Windows 10 computer.

Windows source/payload preflight and NSIS compilation pass. A fresh, unchanged ProcessHost rebuild was rejected by the computer's Code Integrity policy (events 3033/3077). No protection setting was changed and the rejected binary was not run through an alternative launcher. The immutable, previously qualified source-identical ProcessHost and UtilityAgent dependencies from ce7343c were retained after verifying both the prior tree and normalized source identity. The changed DesktopAgent was freshly rebuilt. Exact dependency identities and the original rejected hash are in native-preservation-0622.json; this is not publisher-signing qualification.

The resulting installer is PersonalCommands-Setup-0622e00860d5-x64.exe, 24,495,010 bytes, SHA256 901d6b3dfc232a6c3bb3de0dd210f5b065182a4b2e6cd3d96e8abef604609393; payload tree e83abab6ebafd19ea251243680724330e73d59f83e3b420e5b1addea37c7aa07. GitHub asset 672333238 independently reports the same size/digest; the Mac downloaded and hashed the exact bytes. The prior d2c4966 file and legacy bootstrap remain unchanged.

## Expanded test findings retained

The first final Windows full run had 932 total, 776 passed, one failure and 155 skips. Its scheduled-timer fixture observed the parent's starts.jsonl before the child had written descendant.json, then failed with ENOENT. The fixture now separately waits for the actual live child receipt before killing its owned supervisor. The runtime/installer payload is unchanged by this test-only correction; the original red log is retained. The complete corrected replay is recorded separately when executed.

The first publication Mac cloud run failed with PAIRING_OUTCOME_UNKNOWN in its disposable PostgreSQL end-to-end fixture. An unchanged isolated replay passed all nine checks; an unchanged complete replay passed 251/263 with 12 skips and zero failures. The original pairing failure's underlying transport cause is not established. Both red and green logs are retained; it is not silently classified as a fixed runtime defect.

The public setup and workspace instructions now describe the actual local Full selection. Updating an already paired computer leaves the connection-file field blank. The download manifest remains explicitly unsigned and Windows-10-unqualified until physical installed acceptance. The existing Personal Commands owner-selection safeguard requires a person at the computer to grant Full; neither the installer nor an AI tool writes that live preference.

## Final local verification and published repair

At publication source ffe51e0619627f00d41d822d1e4559c7c64e7aa8, freshly executed complete checks are:

| Computer / suite | Total | Passed | Failed | Explicit skips |
| --- | ---: | ---: | ---: | ---: |
| Mac agent | 941 | 819 | 0 | 122 |
| Windows agent, actual payload-dependent installation/rollback enabled | 932 | 777 | 0 | 155 |
| Mac cloud/publication complete replay | 263 | 251 | 0 | 12 |
| Windows cloud/publication | 244 | 230 | 0 | 14 |
| Windows scheduled recovery focused replay | 7 | 7 | 0 | 0 |

The separately frozen runtime-source Windows UI/control focused run remains 27 passed / 32, five skips. Current reports preserve the original Windows full-run failure, the corrected full replay, the intermittent original Mac pairing failure and unchanged successful replays. The agent checks run locally, not through GitHub-hosted CI. The fresh Windows full replay exercises actual isolated task installation, rollback, restart and uninstall. Readback found zero remaining owned acceptance tasks; all 13 explicitly enumerated control/installer fixture directories were absent. The owned rendering browser was closed and its profile removed. Existing running agents and owner controls were not updated or toggled.

Staged production deployment dpl_C75HBoBBaMV9GZ9WvWnZ3j1uHwqF uses publication source ffe51e0. Its complete executable download, manifest, attachment headers, current workspace group and unchanged public Supabase email configuration passed independent checks before promotion. Actual public page rendering at 1280 and 390 pixels passed; screenshots and source-hashed receipts are retained. The verified deployment was promoted to https://personal-commands-connection.vercel.app and the canonical download is https://personal-commands-connection.vercel.app/download/windows/. Post-promotion bytes and prior immutable artifact are checked in canonical-publication.json.

## Actual Windows 10 acceptance: precise pending step

The owner confirmed turning the Windows 10 computer off. Its last heartbeat was 09:35:05 EDT; this is not classified as another connection defect. The attempted direct download request 917b8a90-7110-40b1-876b-4647b2fad83b timed out with unknown outcome and was not replayed. When the computer returns, inspect the actual Downloads destination/hash and persisted download history before retrying any transfer. Expected path is C:\\Users\\Komlan\\Downloads\\PersonalCommands-Setup-0622e00860d5-x64.exe.

To finish: the owner turns on/signs into that PC, runs the repaired installer with its connection-file field blank, then selects Finish → Enable Full Control → Yes in the local panel. The Personal Commands desktop skill and existing local-selection policy reserve this grant for a person. The agent does not synthesize that choice or bypass Developer-mode installer restrictions. Then inspect the same enrolled device ID, installed source/tree, effective Full mode, owner trust and selection reason; run a real supported shell command and owned filesystem/browser checks. Until those observations occur, live installed acceptance remains open. No commercial signing, clean-OS/reboot/uninstall qualification or unrelated Office/product gate is closed.
