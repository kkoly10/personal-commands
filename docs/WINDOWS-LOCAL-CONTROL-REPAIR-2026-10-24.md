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
