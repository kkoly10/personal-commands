# Private installation and final application acceptance

This is an authorized private update on the owner's existing Mac and Windows
devices. Public release, main merge, OS permission changes and business-data
changes remain out of scope. The implementation uses the existing authenticated
AgentRuntime and durable publication; no additional workflow engine or daemon.

## Engineering completed in this continuation

- Stable document dependencies replace reliance on Codex's cached runtime:
  owned pinned Python environments on both systems, installed LibreOffice on
  Mac, and the existing native Word/Excel COM backend on Windows.
- Word creation/editing, calculated XLSX with editable charts, preservation-aware
  existing pivot refresh, PDF exports and interactive/flattened PDF forms are
  exposed through four authenticated document tools.
- Mac semantic text entry requires actual field readback. The old tool could
  acknowledge a write to an unfocused Safari field without changing its value.
- Windows tests use signed OS WinForms/credential utilities without weakening
  target/PID assertions or changing App Control. Native desktop tests run
  serially because they share the actual foreground desktop.
- The Windows private updater hands off through a disposable limited interactive
  task so it survives retirement of the old worker. Rollback verifies the old
  actual worker reconnects. The task removes itself; pairing and Full selection
  remain unchanged.
- Mac immutable staging preserves existing configuration and the previously
  granted accessibility binary when its Swift source is identical.

## Original document failures and corrections

1. Word `SaveAs2` with untyped PowerShell references hung on an owned document.
   Explicit typed filename/format references saved, exported and reopened it.
2. XLSX numeric XML patching lost namespace declarations used only by markup
   compatibility attributes. Native Excel rejected that working copy. Existing
   lxml preserves those contexts; regressions cover invalid and future prefixes.
3. The static PDF projection removed pivot relationships while retaining their
   worksheet references and a calculation chain for removed/formula-free sheets.
   Those references are removed only in the disposable PDF copy.
4. LibreOffice CLI recalculation refreshed cache records but left a native-origin
   pivot's displayed total at 60 after a source edit required 67.5. Calc now calls
   the actual DataPilot refresh API in a fresh command-owned application profile.
   Document macros and external updates remain disabled; the user's profile is
   untouched. No UNO listener or persistent process is installed.
5. The verifier now independently compares displayed grand totals against saved
   source cells for unfiltered, ungrouped, normal single-measure row pivots.
   Other layouts retain explicit unqualified coverage diagnostics. A self-consistent
   cache alone does not qualify the displayed output. Tests bind the expected
   total coordinate to pre-run source metadata and tolerate localized captions.
6. Installed PDF visual inspection exposed a clipped precision note despite a
   correct pivot total. The static export copy now wraps the note with sufficient
   row height. Validation requires its full text and retains page-boundary checks;
   the original clipped PDF and screenshot remain unchanged as red evidence.

Private/package staging also excludes generated Python bytecode, independently
checking the delivered source files against Git. Document workers already disable
bytecode writes; inspection-generated caches must not be shipped as source.

The original red artifacts remain under
`~/Documents/PC-Private-Install-Evidence-20261021`, including
`mac-stale-pivot-original-red.json` and the Windows native-pivot red copies.

Research references: [DataPilot refresh](https://api.libreoffice.org/docs/idl/ref/interfacecom_1_1sun_1_1star_1_1sheet_1_1XDataPilotTable.html),
[LibreOffice startup/profile controls](https://help.libreoffice.org/latest/en-US/text/shared/guide/start_parameters.html),
[document macro modes](https://api.libreoffice.org/docs/idl/ref/namespacecom_1_1sun_1_1star_1_1document_1_1MacroExecMode.html),
[Open XML markup compatibility](https://learn.microsoft.com/en-us/office/open-xml/general/introduction-to-markup-compatibility).

## Acceptance boundary

Final source checkpoint, complete test counts, installed release identities,
actual installed outcomes, rollback and cleanup receipts are appended after the
final transition/readback. An application ACK or a green unit suite alone does
not establish complete product parity.

All fifty original request IDs/digests remain mapped: nine historical narrowed
observations and 41 NOT_RUN. These component outcomes do not promote them.
Mac native Microsoft Office, advanced filtered/grouped/multiple-measure pivot
coverage, real cross-volume hardware publication, public publisher signing,
physical sleep/wake/cellular G2 and a representative daily-use soak remain open.
The existing October 20 Windows reboot proof is historical; it is not rerun or
reported as a new Mac sleep/reboot acceptance.
