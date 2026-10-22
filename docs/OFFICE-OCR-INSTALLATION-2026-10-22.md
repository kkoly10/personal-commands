# Office pivots, local OCR, recipient packaging and private platform update

Owner scope: SCOPE-031. Worktree `PC-Commercial-Foundation-20261019`, branch `research/commercial-foundation-20261019`. This continues the existing authenticated runtime, shared tools and durable document publication. It adds no workflow framework, permission ceremony or new daemon. Public distribution remains deferred.

## Research and design challenges

Primary references: [Microsoft PivotCaches.Create](https://learn.microsoft.com/en-us/office/vba/api/excel.pivotcaches.create), [LibreOffice DataPilotField](https://api.libreoffice.org/docs/idl/ref/servicecom_1_1sun_1_1star_1_1sheet_1_1DataPilotField.html), [Apple Vision text recognition](https://developer.apple.com/documentation/vision/vnrecognizetextrequest), and [Windows native OCR](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrengine). The adapters use native application refresh and independent file readback. A successful API acknowledgement is not the completion criterion.

Before implementation, the design review required exact worksheet/range/target binding, original source preservation, real native pivot objects/cache records, every aggregate checked independently, honest OCR bounds and language availability, immutable output publication, and no test writes to the real owner Stop. The Windows packaging review required a bundled Node runtime and native providers, direct executable MCP configuration, real relocation/restart outcomes and explicit separation of same-host profile tests from a clean OS.

The already installed document runtime repair `96cad13c31243e1ca43c4ca26ef20d0e565ebe9d` was merged into this development line at `ec893eb62c9d7ff0688a568a753102980db729d3`. Independent Python stays isolated with `-I -B` and a cleaned environment. LibreOffice private Python helpers and mixed `uno`/`pyuno` runtimes remain prohibited. No vendor application was re-signed or OS protection changed.

## Implemented capabilities

- Typed new worksheet-backed pivots: multiple row/column dimensions, sum/count/average/min/max, multiple measures, page filters and native editable pivot/cache structures. Excel uses its supported COM creation API; Calc uses OOXML followed by actual application refresh. Each pivot occupies an empty dedicated target sheet. Source-linked helper columns preserve repeated Calc measures without changing original input cells.
- An independent observer checks the frozen request, actual original cells, cache/source binding, aliases, field order/functions/captions, filters, group sets, labels, every result/total and exported PDF labels/page bounds. It does not import the pivot creator. Retained corrupt clones and harmless controls challenge the observer.
- Local Apple Vision and Windows.Media.Ocr engines read supported raster images and scanned/hybrid PDF pages. Results carry source/page identity, geometry and explicit clipping, language, blank-page and failure information. Hybrid pages retain both digital and recognized raster text. No document is uploaded for OCR.
- Windows portable development packages now bundle Node 24 and verified native components, produce direct node.exe MCP configuration, and run under an owned fresh profile with developer PATH removed. Mac relocation, managed selection and rollback continue to work. This is not a signed public installer or automatic updater.

## Reproduced failures and corrections

| Finding | Observed original failure | Correction and negative/positive controls |
| --- | --- | --- |
| OI1 — repeated measures | Calc collapsed different aggregates of the same source field; alias formulas then exposed COUNT's blank semantics. | Source-linked aliases for repeated numeric measures; COUNT stays bound to original cells. Blank/zero, repeated count and cache-serialization controls pass. |
| OI2 — pivot package interoperability | Actual Excel opened the plain workbook but rejected the constructed pivot package. Correcting OOXML element order alone was insufficient. | Microsoft path now creates/refreshes real pivots through Excel COM. No repair mode or permissions change. Calc retains its qualified path. |
| OI3 — independent grading | Mutated row labels and measure captions passed the original observer. | Check actual persisted labels/captions as well as math/cache provenance; corrupt result/row/column/header/function/filter/target/source/PDF clones must be rejected. Unrelated cells and ZIP ordering remain valid. |
| OI4 — export layout | A wide native pivot exported with right-hand columns omitted. | Expand actual print range, column widths and wrapped headers; use larger landscape paper for wide output. Reject missing pivot labels in PDF. |
| OI5 — hybrid OCR | Auto mode returned digital text while omitting raster text on the same PDF page. | Bounded PDF image-resource detection triggers page OCR while retaining digital text. A real mixed single-page fixture proves both texts are present. |
| OI6 — native label offset | Three valid Excel column-group profiles failed with `OFFICE_PIVOT_COLUMN_LABEL_CHANGED`. Retained workbooks show Excel's field-caption row precedes member labels; Calc differs. | Read `firstHeaderRow`, then compare source-derived labels and every result. Corrupt offsets/labels are rejected. Positive controls removed an overly strict initial guard that incorrectly rejected valid no-column Calc layouts. |
| OI7 — packaging evidence | A Mac unit fixture used a synthetic Node license; that was insufficient as distributable evidence. | Tests accept an explicitly supplied matching official license. Real-license Mac and Windows acceptance are separate from synthetic unit coverage. |

Original red and corrected green evidence is retained under `~/Documents/PC-Office-Install-Brand-20261021`, including failed implementations and harness errors. The evidence index identifies what actually ran; filenames containing “final” are not themselves acceptance claims.

## Qualification checkpoint

New complete Mac run: **738 total, 715 passed, 0 failed, 23 skipped**, using the configured independent Python, LibreOffice and Node 24. New cloud regression run: **72 total, 63 passed, 0 failed, 9 skipped**; the nine live database opt-in cases were not executed. Source check covers 333 JavaScript modules with exactly pinned dependencies. Registered plugin update tests: 9 passed. Standalone filesystem/process self-test passed and its exact owned fixture was removed.

Windows complete rerun and final installed acceptance are pending in this source checkpoint. Earlier red Windows and intermediate offset-candidate runs are preserved; they must not be counted as green.

The private cloud deployment `dpl_qL1FEckfvHTwnFtyzRZFw2MSjzDn` was staged, authenticated readiness/tool discovery checked, then assigned to the existing private endpoint. Readback returns HTTP 200 readiness and 139 tools with pivot/OCR schemas. The first staging attempt failed because the project root directory was not present in the upload; a correctly shaped owned staging directory fixed this without changing project settings or credentials.

The existing private plugin was updated in place to **1.0.7** for the Office/OCR and runtime-isolation guidance. Its account-bound app mapping and four approved PNG assets were preserved. UI readback confirms version 1.0.7, updated description and Productivity category. The visible star/puzzle logo persists. Human support case **17835085** is open; an engineering handoff is not confirmed. This update is not a logo fix, duplicate plugin or public submission.

## Remaining qualifications

- A truly clean Mac/Windows OS run remains open. Hosted CI was refused before any test steps because of the account's billing/spending condition; same-host fresh HOME/PATH acceptance is useful but different evidence. Public signing/notarization, first-user OS permissions, Office licensing, account pairing and automatic update delivery are not certified.
- Broad existing-workbook pivot edits/refresh, date grouping, slicers/data models/external caches, arbitrary Word/PowerPoint editing and native application fidelity remain separate profiles. Every supported request still checks backend status. PDF numeric semantic equivalence across arbitrary layouts is not universally certified.
- OCR is recognition, not guaranteed transcription. Handwriting, searchable-PDF generation, huge/multiframe/encrypted inputs and all installed language packs are not universally qualified. Duplicate digital/OCR text can occur on hybrid pages and is identified separately.
- No physical reboot/cellular G2 acceptance or 100-task reliability soak was performed. G2 and other previously open gates remain open. The separate all-fifty research worktree, complete request digests and narrowed acceptance profiles were preserved; this work does not solve all fifty requests.

No main merge, public release, real messages, business production data or permission changes are part of this checkpoint. Private installation and remote source synchronization will be recorded with actual release SHAs separately from this source/test checkpoint.
