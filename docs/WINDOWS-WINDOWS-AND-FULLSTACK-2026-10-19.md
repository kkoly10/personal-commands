# Windows targeting and full-stack acceptance

Scope SCOPE-023 applies the completed Mac root-cause approach to Windows and resumes the owner's original full-stack acceptance requirement. Starting source: 9dbbc79329eb323ee4d653ecb258cf74515cc3b4. Installed Windows: 3ddbaac5ea3270aeaa142655ef853da4af8b786f with preserved, OS-accepted native executables. Full mode, existing privacy/stop controls and exact device routing are retained. No new approval feature.

## Retained criteria

[The original benchmark](PERSONAL-FULLSTACK-CAPABILITY-BENCHMARK.md) FS-0 through FS-9 remains authoritative. This slice exercises FS-1 and applicable FS-2/FS-3/FS-8 with a disposable local app; it does not certify cloud administration, authentication, reboot or 100-task reliability by inference.

## Research and design adversarial pass

- [UI Automation scaling](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-screenscaling): UIA coordinates are physical screen coordinates. A DPI-unaware native client cannot safely treat virtualized desktop/window bounds as the same coordinate space.
- [Foreground restrictions](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow): activation may fail even for a valid window. Verify the foreground result before keyboard/mouse input.
- Existing app.list enumerates HWND/PID; ui.focus_app selects exact identity, while snapshot/actions require that target to be foreground. Exact IDs do not imply automatic activation.
- Distinguish window size from coordinate space, minimized/occluded state, modal ownership and integrity level. Small windows must use the same exact-target checks as large windows. Never infer a pass from an invocation flag.
- Duplicate names require a fresh element ID. Stale PID/HWND, wrong foreground and replaced controls must reject without input. An exact HWND can eventually be reused; source work must not advertise eternal handle identity.
- FS-1 must run through installed Personal Commands, with independent API/file/Git observations. Deliberately failing tests must actually fail before repair. Preserve evidence and clean owned processes.
- New native components remain subject to this PC's existing App Control signing requirement. Source compilation and existing older-binary acceptance are recorded separately.

## Findings, implementation and second adversarial pass

| ID | Type / severity / workstream | Reproduction and repair | Evidence / limit |
| --- | --- | --- | --- |
| W01 | CODE_DEFECT / high / FS-1, FS-2 | Actual `npm test` showed two failures while terminal.exec returned 0. PowerShell -File discarded the last native status. Capture `$?` immediately and propagate a failed native exit; retain explicit exit, throw and deliberate recovery semantics. | Failing regression before repair; Node exit 7, npm exit 23, successful recovery, explicit exit 19, terminating/nonterminating errors, Unicode and temporary-script cleanup pass. Installed retest required. |
| W02 | INTEGRATION_GAP / high / FS-2, MULTI-03 | A normal managed development server blocked every later raw command; actual Git initialization waited then returned ACTION_RESOURCE_BUSY. | Add explicit `workspaceAccess: owner_continuation` for cooperative process/terminal sessions. Default exclusive leases and orphan ownership remain. Same authenticated actor may continue; different clients, spoofed arguments and different actor kinds cannot borrow it. Existing UI serialization and privacy/revocation tests retained. |
| W03 | CODE_DEFECT / high / REMOTE-02 | Activation and input were separate calls. A foreground change between them caused correct refusal but repeatedly interrupted intended work. | Exact HWND/PID input now validates, activates and revalidates inside one native call. Background snapshots select the explicit window without stealing focus. Wrong app, PID, title, stale HWND/element and out-of-desktop coordinate attacks reject. Physical fixture passes. |
| W04 | CODE_DEFECT / medium / REMOTE-02 | Focus called ShowWindow(SW_RESTORE) unconditionally, shrinking maximized windows. | Restore only minimized windows. Independent native fixture confirms maximized geometry survives switching. |
| W05 | INTEGRATION_GAP / medium / REMOTE-01, DIAG-01 | Snapshot omitted physical bounds/DPI/owner/minimized state; Windows health named Mac-only system-dialog tools. | Native client declares DPI awareness, returns physical bounds and modal ownership; Windows health stops advertising nonexistent dialog helpers. Physical acceptance is at 96 DPI on one monitor; mixed-DPI/multiple-monitor checks remain open. |
| W06 | CODE_DEFECT / medium / REMOTE-02 | A bounded name-only UIA search could claim uniqueness after reaching its scan limit. | Refuse an incomplete name-only search; exact current element IDs still disambiguate. Source implemented; a >3000-node physical fixture is not part of this run. |
| W07 | INTEGRATION_GAP / medium / FS-7 | First cold Chrome snapshot returned browser controls without page content; a later snapshot exposed the form. | Owned browser launches request Chromium's documented complete accessibility mode. Existing browsers are preserved until their normal restart. Chrome and Edge navigation/recovery tests pass. |
| W08 | METADATA_DEFECT / low / DIAG-01 | Windows shell/screenshot descriptions said Mac/zsh; input descriptions used nonexistent snapshot field names. | Portable shell descriptions, truthful composited-desktop capture limits and native-feature-aware target instructions. No claim that HWND/PID prevents eventual OS handle reuse. |

Chromium reference: [accessibility overview](https://chromium.googlesource.com/chromium/src/+/main/docs/accessibility/overview.md). No OS policy, signing setting, authentication prompt or protected-desktop behavior was bypassed. The owner manually dismissed a pre-existing permission prompt after the UI run paused. New candidate native components subsequently passed actual launch qualification without any agent change to OS policy; this does not certify unsigned distribution to other computers.

The source native window fixture passes against actual small/large/maximized/owned-modal windows, Unicode saved-file effects and negative targets. The older connected Windows installation also saved through a small browser window, rejected ambiguous app/button names and selected an exact duplicate control, independently confirmed by the local API and saved JSON. A source native pass is not an installed cloud pass.

The first focused native test batch passed 8/9. Its credential test omitted HWND and encountered foreground drift. After passing the returned exact HWND, that synthetic credential test passes, including unchanged clipboard and independent saved SHA-256; no real credential was read. Original failing output is retained locally. A focused runtime/privacy/ownership batch passes 52 with four explicit platform skips; the new owner-continuation integration test also passes.

The complete Windows run finished: **570 tests, 507 pass, 47 fail, 16 skip, zero cancellation**. No exclusions. Failures include Mac-only paths/Apple Events/Terminal fixtures, unprivileged symlink creation, and a Windows ZIP synthetic fixture startup error. A synthetic Node test host also emitted an internal callback assertion. This run is not green, and no claim that every failure predates this patch is made without a baseline rerun. [Failure locations](evidence/2026-10-19/windows-whole-suite.json) remain an explicit qualification gap.

Status: SOURCE_VERIFIED_INSTALLED_ACCEPTANCE_PENDING. FS-0 sleep/wake/reboot, remaining FS-2/FS-3 scenarios, Windows cloud service administration FS-4..FS-9, mixed DPI/monitors, the 100-task reliability target and complete parity remain open.
