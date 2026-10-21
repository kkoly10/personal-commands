# Private parity closure — executed engineering checkpoint

Status: **IN_PROGRESS. Full parity is not accepted.** This initial checkpoint changed
source and owned QA fixtures. At that checkpoint it had not changed installed agents, the hosted
relay, plugin metadata, permissions or the public installer. No main merge.

The owner's subsequent authorized installation and additional real-application
corrections are recorded in [the private installation report](PRIVATE-INSTALL-2026-10-21.md).
The counts below are retained historical evidence, not the final installed suite.

## Source and preservation

Product branch: `research/commercial-foundation-20261019`, worktree
`PC-Commercial-Foundation-20261019`; parent checkpoint
`25921647ce6ce9947b6dade06f2224f77c2e5a69`.
Fresh `origin/main`: `4686b38ef5df81acb02b63cfb51085fa0567be91`.

The separate Office R&D worktree remains clean at
`9cb27c65fbee79b90d384b6c1e13b4f802befa18`. Its original code and evidence were
not edited. `agent/src/documents/CODEC-ORIGIN.json` records the reused source
hashes. All fifty original requests remain mapped: nine historical narrowed
profiles and 41 NOT_RUN. These new component checks do not promote those statuses.

Windows declared runtime source `03c2f9e63547144ad690688bff4df8f8f1ab4e6e`
was absent from local Git history. Before changes, 201 actual installed source
files were preserved and independently hash-checked. Five recovery/control
scripts contained already completed work absent from this branch. Those changes
were recovered instead of reinvented; see
[evidence](evidence/2026-10-21/windows-source-recovery.json).

## Implemented corrections and adversarial checks

| Finding / challenge | Correction and actual evidence |
| --- | --- |
| A long cloud command blocked polling for independent health; a Stop arriving during a poll could still start new work | Bounded concurrent dispatch reuses AgentRuntime resource arbitration. A stop is checked after polling. Four focused tests include a real Node process and actual file. A fresh HTTPS MCP → disposable PostgreSQL queue → authenticated runtime outcome verifies health finishes before releasing the long file effect, which then occurs once. |
| Lost result ACK must not rerun an effect | One result submission remains one attempt; background errors are handled and retain the uncertain request identity. Unit and real database tests independently count the effect and reconcile the receipt. |
| Windows overlay metadata was mistaken for a whole verified release | Separate diagnostic source/native composition inventory. Drift, missing/added files, duplicate/malformed metadata and reparse points are tested. `publisherAuthenticated:false` and `immutableRelease:false` remain explicit; no consent-bearing RELEASE record is invented. |
| Office research was not exposed through the product runtime | Four registered authenticated tools: `documents.status`, `documents.read`, `documents.generate`, `documents.verify`. Reuse existing codecs, ProcessManager, policy and resource ownership. No second workflow engine. |
| Buffer hashing serialized bytes instead of hashing the file | Raw byte hashing replaced the incorrect adapter hash. The first failing real-document log is preserved. |
| Windows decoded UTF-8 sheet requests using its local code page | Decode JSON bytes explicitly. An actual Unicode DOCX/XLSX/PDF control now passes on Windows. Formula identity, missing caches, dates, zero/false values and pagination are independently checked. |
| Redundant digest directories exceeded ordinary Windows Python path limits | Compact command-owned stages retain full digest bindings in metadata. Legacy stages migrate intact after source/scope/binding checks. Crash after the actual PDF but before its manifest is recovered without rewriting the committed PDF. |
| State and output may be on different volumes | Publication stages and syncs a temporary on the destination volume, then publishes without replacing a concurrent different file. Actual cross-volume hardware acceptance remains open; same-volume output/crash controls pass. |
| Rebuilding the cloud catalog dropped thirteen existing MCP entry points | Generator reuses existing extra task/routine/metadata descriptors and the MCP input-schema conversion. A public in-memory MCP tools/list comparison verifies every name/schema and the retained catalog; duplicate contracts are refused. The cloud discovery regressions returned green. |
| Windows reports file/child obstruction as ENOENT | Distinguish absent parents from a file obstructing the configured marker path. Abnormal state is not attributed to a human Stop. No live marker was used in tests. |
| POSIX fixtures and missing repository context obscured Windows failures | Directory junctions exercise real aliases without new Windows privileges; file-symlink and Mac-provider tests retain explicit platform scope. Hidden Git pointer fixtures use existing-file writes; path serialization is normalized. Missing staging documents were restored. Original complete red logs remain intact. |
| A single immediate Edge activation readback was ambiguous | Bounded read-only settling requires repeated consistent observations and preserves exact IDs, permanent ambiguity and wrong-target refusal. Three adversarial controls and fresh real Chrome/Edge outcomes pass. A transient activation race is plausible; the exact cause of the one original Edge failure is not proven. |

No automated QA writes live owner Stop/Full/Private Human selections. The new
source tests use disposable state and synthetic authenticated clients.

## Newly executed checks

- Mac complete agent suite: **624 tests; 609 passed, 0 failed, 15 platform skips**.
- Cloud complete suite: **72 tests; 63 passed, 0 failed, 9 explicit hosted-test skips**.
  Includes actual disposable PostgreSQL and HTTPS outcomes; no production DB touched.
- Portable document checks on Windows: **4/4 passed**, including real fill/flatten,
  source preservation, independent PDF reads, tampering, partial-publication
  crash recovery and legacy-stage recovery.
- Native browser controls on Windows after correction: **5/5 passed**, including
  actual Google Chrome and Microsoft Edge. No other foreground QA was operated
  during this dedicated run.
- Public catalog/schema comparison: **2/2 passed**. Both runtime and saved cloud
  catalog contracts are checked against actual MCP listing.
- Source syntax, exact npm pins and existing Mac native-build integrity checked.
  Roadmap retains 61 workstreams, eight gates and 1,169 original fragments.
- No Swift or C# source changed in this continuation. Existing Mac binaries were
  verified, not represented as newly rebuilt. Recovered Windows PowerShell
  supervisor behavior was exercised against an owned worker/descendant.
- Windows complete source baseline before the final recovery adapter correction: **622 tests; 554 passed, 0 failed, 68 explicit
  platform/dependency skips**, run with test concurrency one and no foreground
  UI operated during its native cases. Native credential and menu outcomes passed
  in this run. The earlier full red runs and Code Integrity rejections remain
  evidence; no source change to those C# fixtures explains the later acceptance.

The final recovery adapter correction was discovered during cleanup after the
complete Windows run. Inventory names include `.exe`, but the native recovery
comparison expects a bare process name. The JS adapter now normalizes that name
without changing the PID or action. Two fresh Windows delta controls passed,
including native termination of the exact owned Node process, a wrong-identity
refusal and survival of an unrelated owned process. The orphan trial Word process
also exited with its independently verified bare identity. All 371 executed
Windows source files matched the Mac before this one-handler delta; its source
and test hashes are retained. The entire Windows suite was not repeated after
that narrow delta. The complete Mac suite was rerun afterward.

## Actual native Office observations

**Microsoft Excel 16.0:** one real workbook with six rows, ROUND formulas and a
native PivotCache/PivotTable was saved. Initial total 52.50 matched an independent
calculation; changing quantity produced 60.00; refresh and save/reopen retained
60.00 and one native pivot. Native PDF export contains 11.25, 12.75, 36.00 and
Grand Total 60.00. Independent XLSX/cache inspection and actual PDF rendering were
performed on the Mac. This does not qualify every formula or pivot feature.

**Microsoft Word 16.0:** the owned DOCX was opened in actual Word and exported
through its UI. Independent PDF extraction and rendering confirmed the title,
Unicode text and a table containing Collection 7 / Delivery 9, with no overflow.
The actual PDF SHA-256 is
`1d64f4bd6926e4fa302423e2df66fa830c5ecda671b85a8be05cb09bb0ee1407`.

The unattended Word COM trial still timed out after writing content and before
its save/export receipt. A read-only COM probe acquired Word, read version 16.0
and document count. That narrows the failure but does not prove a root cause.
The owned unsaved trial document was explicitly discarded after its matching
save dialog was inspected. Native Word automation remains **UNQUALIFIED**.
The UI export is not a passing COM trial or a full Office-provider integration.

## Distribution and installed state

Last observed Mac installed source:
`1b2e906ebdbec3761d1dacebd904223792210472`.
Windows installed composition declares `03c2f9e...` and reports `release:null`.
Both were reachable in Full mode without an active stop before QA. Fresh final
health is retained separately. Source tests were also run through the actual Mac
Personal Commands connection; Windows tests used that connection throughout.
This proves routing to owned source QA, not installation of the patch.

Source commits/pushes, desktop releases, relay deployments and plugin metadata
are separate update layers. No computer automatically inherits an unmerged
research branch. The private plugin remains its existing package; no claim that
these source changes already reached ChatGPT's installed tool catalog is made.

## Remaining qualification and engineering gaps

1. **Windows distribution/signing stability:** current-user code-signing
   identities are empty. Fresh Code Integrity events 3033/3077 name earlier
   blocked credential/menu fixture binaries. The final newly compiled fixture
   trial passed without a policy or C# source change. Thus this is intermittent
   build/host acceptance, not a proven permanent signing repair. The exact
   difference between blocked and passing binaries is not established. Accepted
   installed native executors are preserved; no signing policy was weakened or
   paid account created. A stable trusted distribution identity and repeat
   recipient-machine acceptance remain open.
2. **Mac distribution:** only Apple Development identity was observed. Public
   Developer ID/notarization and recipient-machine acceptance remain open.
3. **Office integration:** native Word COM stall, broad Word/Excel fidelity,
   advanced formula/pivot/chart cases, large documents and native provider
   selection remain open. Current source reads retain the configured file/output
   bounds. Renderer and codec dependencies used by QA are not a finished portable
   customer dependency bundle. New-workbook QA uses the existing artifact codec;
   commercial redistribution eligibility/replacement has not been established.
4. **Physical availability:** owner-deferred G2 lid/sleep/reopen/reboot/login and
   cellular checks were not performed. No claim that an asleep closed-lid Mac can
   execute work. A realistic outage/reconnect and daily-use soak remain open.
5. **Private install/update:** stage the reviewed checkpoint with immutable
   preflight/rollback, preserve active native executors/identity/owner settings,
   then verify actual installed document and concurrency behavior on each OS.
   The earlier specialized overlay script is not a general updater for the
   current Mac base and must not be blindly rerun.
6. **Whole requests:** all-fifty semantic/native acceptance and the reliability
   benchmark remain distinct from component pass counts. No full parity score.
7. **Branding:** the existing vendor support escalation and intermittent correct
   logo observation remain open; no public listing was launched.

## Research references

Implementation checks used the primary [Excel PivotCaches contract](https://learn.microsoft.com/en-us/office/vba/api/excel.pivotcaches.create),
[Excel fixed-format export](https://learn.microsoft.com/en-us/office/vba/api/excel.workbook.exportasfixedformat),
[Word fixed-format export](https://learn.microsoft.com/en-us/office/vba/api/word.document.exportasfixedformat),
[pypdf form documentation](https://pypdf.readthedocs.io/en/6.10.0/user/forms.html),
and [official CDP protocol definitions](https://github.com/ChromeDevTools/devtools-protocol/blob/master/json/browser_protocol.json).
The need for independent activation readback is an engineering inference from
its command-only acknowledgement and the observed ambiguity, not a vendor
promise about a particular focus-settling delay.

## Evidence and cleanup

Detailed red/green logs, native documents, independent readbacks, tool receipts,
source inventories and hashes are retained in
`~/Documents/PC-Parity-Closure-Evidence-20261021/`.
The final evidence index records archive/hash verification, owned-fixture cleanup
and any intentionally retained artifacts. Original R&D/reviewer evidence and
unrelated files are preserved. Only nonce-owned Windows QA resources are eligible
for cleanup; no broad process kill or filesystem cleanup is authorized here.

The first owned Windows cleanup removed 160,177,341 bytes of source/runtime
fixtures and transfers after 91 archived evidence files were hash-verified on
the Mac. Native sample documents/logs remain intentionally available for review.
The late recovery-only QA copy was separately removed after its two checks
(16,426,143 bytes), for 176,603,484 bytes of owned QA cleanup in total.
No live scheduled task pointed into either QA copy; both installed agents still
reported Full mode and no active stop. Existing native review windows can remain
open; no broad Office-process termination was performed.
