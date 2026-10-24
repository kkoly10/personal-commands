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
