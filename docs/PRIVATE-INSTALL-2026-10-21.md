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

## Final installation acceptance

**Installed and remotely reachable on both existing devices.** Implementation
checkpoint: `17f9cbd46162a5fac3127a1c4778eaae8f2e9748`; this continuation began
at `413dc84482c2319ab4fffb30d3d13b9bcd4ebfdd`. Subsequent documentation commits
record these results without changing the installed executable checkpoint.

| Target | Actual installed identity and state |
| --- | --- |
| Mac | Immutable private release at `~/Library/Application Support/PersonalCommandsReleases/releases/17f9cbd46162a5fac3127a1c4778eaae8f2e9748`; source SHA verified, Full mode, no human stop or abnormal hold; same cloud device ID. Rollout verified at 18:23:40 UTC. |
| Windows | `C:\Users\Komlan\PersonalCommands\releases\17f9cbd46162-private\agent`; verified composition of 213 source files and 23 preserved native files. Full mode, no stop/hold, same paired device. One actual installed worker and zero disposable update tasks remain. This composition is not a publisher-attested immutable release. |

The Mac Control app was opened from the final release; native accessibility
readback observed PID 82465, **Full Control is enabled**, and **Running — no
local emergency stop or abnormal safety hold**. No live owner-control button
was used. The Full selection's original SHA-256 remained
`219eef5f32ad3eb2e368266681ce32a8462ef164a0f36179b03bdb56be70513d`.
Windows pairing, owner selections and document-backend configuration also kept
their original hashes. A raw Mac `ps` invocation was correctly denied by its
executable allowlist; that restriction was preserved.

### Newly executed complete regressions

| Suite | Total | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Mac agent, final implementation | 656 | 641 | 0 | 15 |
| Windows agent, final implementation | 649 | 580 | 0 | 69 |
| Cloud connection | 72 | 63 | 0 | 9 |

There were zero cancellations. Platform and hosted-service skips remain
explicit; the Mac package's nested checks explain the platform count difference.
Cloud checks include actual disposable PostgreSQL/HTTPS outcomes and did not
touch the production database. Final syntax/dependency checks passed for 308
JavaScript modules. Roadmap integrity retained 61 workstreams, 8 gates and 1,169
source fragments; documentary integrity does not close product gates.

Mac source regressions ran in isolated local state. Windows source regressions
were launched through Personal Commands into isolated state on the real desktop.
Installed acceptance below used the connected Personal Commands tools. These
are distinct evidence levels.

The Mac Control Swift app was freshly compiled and its ad-hoc signature checked
during this continuation. Its source did not change afterward. The previously
granted accessibility executable was preserved; no new accessibility compilation
or permission grant is claimed. Windows preserved and verified its already
accepted native executors. No new C# binary signing/qualification is claimed.

### Actual installed outcomes

- Mac: the final tool created a refreshed native-origin XLSX, retained an editable
  pivot and original source bytes, changed the quantity to 8, calculated its line
  amount as 20, and displayed **67.50**. The real one-page PDF shows that total
  and the complete wrapped precision note. Independent readback, bounds checks
  and rendered visual inspection passed.
- Windows: native Word created/exported the Unicode document and 7/9 service
  table. Replay across the update retained identical artifact hashes. Native
  Excel produced the requested `Données` worksheet, **14.75** and **3.75** formula
  values, literal `false`, and an editable chart. PDF form filling/flattening
  retained the original and exposed the expected Unicode value without fields.
- Windows pivot: reconciliation first proved the old failed command had no
  publication. The same operation key then succeeded. A separate native Excel
  **read-only reopen**, without refresh or save, observed total **67.5**, quantity
  8, line amount 20 and one pivot/cache. The file hash stayed unchanged. The PDF
  is one page, includes its full note, and passed bounds/visual checks.
- Mac semantic browser acceptance started with an unfocused named field, verified
  its actual Unicode value, clicked the named button, and independently read the
  resulting confirmation text. Actual screen capture, terminal, Git and filesystem
  tool outcomes also passed. Windows terminal/Git and post-cleanup document
  verification passed through the final installed connection.
- Fresh source-suite native Windows Chrome/Edge, credential-focus and exact-menu
  acceptance passed. Those desktop tests are distinguished from the installed
  document calls above; no real third-party messages were sent.

Six additional probes accepted the valid localized output and rejected stale
displayed totals, contradictory record counts/source bindings, and the clipped
PDF control. They are targeted adversarial checks, not proof of complete Office
semantics. One independent observer initially assumed the wrong worksheet and
literal address; that QA failure was preserved and corrected from the original
request (`Données`, `D2=false`), retaining the original numeric expectations.

### Upgrade, rollback and cleanup

The final relocatable development archive was reopened and independently bound
to Git: 1,517 inventory entries and 118 shipped source/native-source files. Its
SHA-256 is `6fac2a43a6ec1ed28cbe0189637f338ac5f0a418c9b9ff175dd8bc692e96d6b9`.
Five actual MCP stages exercised old installation, update, rollback, isolated
synthetic stop, and rollback while stopped. Exactly one durable append occurred;
Full/stop fixture bytes were preserved, selection was restored, and the owned
fixture was removed. Live Mac preflight and Windows handoff/readback also passed.

Original Windows failures, intermediate source/test copies and final documents
were preserved in an archive with **1,949 individually verified file hashes**:
`~/Documents/PC-Private-Install-Evidence-20261021/private-windows-evidence.zip`,
SHA-256 `a079abc6f13a5f91a2d34d35e20a91af453c1e63ca67272919c478f68e634710`.
After verification, only the nonce-owned source copies and transfer chunks were
removed (over 80 MB of remaining file bytes). Read-only temporary Git pack files
required clearing their read-only attribute; no ACL or OS policy changed. The
first cleanup failure and recovery are retained. Runtime releases, dependency
environments, journals, originals, red evidence and final outputs remain.

The owned Safari tab/server were closed, restoring the original Start Page.
The unchanged owned `Document5` boundary fixture was matched against its original
text/table and closed; the other open Word document was preserved. The separate
R&D worktree remains clean at `9cb27c65fbee79b90d384b6c1e13b4f802befa18`.

The [machine acceptance record](evidence/2026-10-21/private-installed-acceptance.json)
contains exact source/evidence hashes, health receipts, actual outcomes, cleanup
and test counts. Its source hashes bind the implementation checkpoint above;
they do not pretend to hash this later report revision.

### Update boundaries and remaining acceptance

GitHub source, installed desktop runtime, cloud relay and plugin metadata are
separate versions. This update changes the existing desktops. Source is retained
on `research/commercial-foundation-20261019`; no main merge, public release,
production deployment or plugin-metadata republication occurred. The existing
connection discovers the installed document tools dynamically. Another computer
needs this private package or the selected development branch; unmerged changes
do not automatically appear in the main-branch installer. Logo persistence still
depends on the existing Platform support investigation.

An application ACK or a green unit suite alone does not establish complete
product parity.

All fifty original request IDs/digests remain mapped: nine historical narrowed
observations and 41 NOT_RUN. These component outcomes do not promote them.
Mac native Microsoft Office, advanced filtered/grouped/multiple-measure pivot
coverage, real cross-volume hardware publication, public publisher signing,
physical sleep/wake/cellular G2 and a representative daily-use soak remain open.
The existing October 20 Windows reboot proof is historical; it is not rerun or
reported as a new Mac sleep/reboot acceptance.
