# Local OCR completion — private supported profiles

Scope: continuation of SCOPE-031 on `research/commercial-foundation-20261019`, starting at `3b30b591285dc7a405bdf9e6401758b9a4e21c4f`. This extends the existing document tools, authenticated runtime and immutable publication/reconciliation path. No new service, workflow engine, credentials, approval ceremony or permission change.

## Implemented outcome

- Local Apple Vision and Windows.Media.Ocr extraction for images, scanned/digital/hybrid PDFs and paginated TIFF frames. Source hashes bind pagination; originals remain unchanged.
- Original native line text, word rectangles, available confidence/alternative candidates, explicit transcription-review flags and extraction-completeness flags. A complete extraction is **not** proof of correct transcription.
- EXIF normalization and explicit clockwise quarter-turn OCR corrections. Reads can select one PDF page/frame; searchable export accepts zero-based `pageRotations`. This corrects upside-down input without changing its visible page orientation. Automatic upside-down interpretation is not universally qualified.
- `documents.generate` with `spec.kind: "pdf_ocr"` produces a searchable PDF and source-bound OCR JSON audit. Original PDF visuals are retained; image/TIFF inputs become image-backed PDF pages. Existing digital text remains; hybrid duplicate text is explicitly retained/identified.
- Native output is frozen atomically before destination effects. Retry uses that same capture and stable operation key. Fresh verification reopens the actual PDF, checks the captured source and native evidence, every page, text content, source-image hashes, visible rendering and selectable text placement.
- Before/partial/after-publication crash controls, historical verification after source changes, disappearing/altered confirmed files, corrupted clones and harmless JSON serialization controls exercise actual resources.

## Research and adversarial passes

Primary documentation: [Apple recognized-text bounding boxes](https://developer.apple.com/documentation/vision/vnrecognizedtext/boundingbox(for:)), [Microsoft OCR word geometry](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrword), [Microsoft text-angle coordinates](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrresult.textangle), [ReportLab text transforms](https://docs.reportlab.com/reportlab/userguide/ch2_graphics/), and [pypdf page rotation/merge semantics](https://pypdf.readthedocs.io/en/stable/user/cropping-and-transforming.html).

The preimplementation challenge is retained in `~/Documents/PC-OCR-Finish-20261022/DESIGN-AND-CHALLENGE.md`. The implementation was then challenged using actual source images/PDFs/TIFFs and corrupted output clones. Verification derives page counts, images, digital text and appearance from captured originals. It compares the generated text layer against the separately frozen **observed native payload**; that payload remains fallible OCR, not an independent semantic oracle. Known fixture phrases are checked separately in the end-to-end tests.

## Original failures and corrections

| Finding | Actual red evidence | Correction |
| --- | --- | --- |
| Missing output/metadata support | Initial four desired-outcome tests failed. The first TIFF fixture also exceeded the existing source-byte limit; a compressed equivalent retained the same content and reproduced the intended multiframe refusal. | Multi-frame pagination, raw/word evidence, rotation and searchable export implemented without raising live limits. Both red runs retained. |
| Blank TIFF frame | First export adversarial run: 16 passed, one failed because an empty text overlay had no PDF page. | Preserve a blank page without creating an empty overlay. Actual three-frame export now includes its blank final page. |
| Self-consistent audit substitution | Design/code review showed that an audit and PDF could contradict the original recognition together. | Atomically freeze native observation before effects; compare audit field types/values to that capture and bind actual source images again. |
| Searchable text at wrong position | `placement-adversarial-red.tap` demonstrates that correct text at an incorrect invisible location was accepted. | Actual character origins/directions and bounds are checked against source-bound OCR geometry. The original corrupt clone is rejected. |
| Windows native collection serialization | Real WinRT output returned `detectedLines: [1,1]` and `truncated: []`; old validation had not checked their types. | Materialize the WinRT collection once; return an explicit integer count and boolean flag. Strict payload validation rejects the old contradictory forms. |
| Windows OCR coordinate plane | Actual horizontal fixture returned an estimated text angle of -3.3 degrees, with boxes in its recognition plane. | Apply Microsoft's documented clockwise transform about the image center. Preserve native rectangles/angle and expose source-coordinate quadrilaterals. Invisible PDF text uses the corresponding affine transform. |
| Upside-down source | Windows native OCR read the rotated source's inverted letters incorrectly; an actual rendered preview confirms the input was upside down. | Explicit per-page OCR correction, with inverse geometry mapping into the unchanged output page. The same retained source is tested; expected text was not replaced with the wrong recognition. |
| Windows QA checkout prerequisites | A fresh clone lacked `ProcessHost.exe`; a subsequent exact byte comparison found checkout CRLF differences in unchanged C# files. | Verify unchanged native source after line-ending normalization, preserve the existing helper and exact corresponding source bytes inside the owned QA clone. No installed permission or executable allowlist change. |

Original logs and artifacts, including unsuccessful intermediate runs, remain under `~/Documents/PC-OCR-Finish-20261022` and `C:\Users\Komlan\PersonalCommands\qa\ocr-finish-20261022-a6c5d244`. Filenames containing “final” are historical labels, not independent acceptance assertions.

## Qualification limits

Searchable export is bounded to 20 source pages and the existing 16-million-pixel OCR budget per page. The existing distributable Vera font is checked for every recognized codepoint; unsupported export glyphs fail explicitly rather than silently substituting text. Native extraction can use installed recognition languages independently of this font limit. This does not qualify complex-script shaping, arbitrary handwriting, all language packs, encrypted or signed PDF transformation, redaction, PDF/A conformance, or universal OCR accuracy.

The older Windows exact reference-number failure (`2a1 d2cce` versus `2a1d2cce`) remains historical evidence of fallible recognition. This implementation does not silently remove its space, embed a known answer, or mark arbitrary reference numbers verified. Raw text and geometry remain available for source-image checks.

Clean OS installation, public signing/distribution, the platform-logo support case, physical G2, the reliability soak and separate research/native semantic gaps remain open. No claim that all fifty research requests are solved.

## Final verification and installation

Current run details, final source and installed release identities, hashes, cleanup observations and connection checks are recorded in `docs/evidence/2026-10-22/ocr-completion.json`. Installation results are added only after actual private rollout and acceptance.

Final private checkpoint: runtime source `dfb8c49b45876ac64a2eec88b8dd13bf1d5c3960` is installed on both computers. Mac full suite: **748 total, 730 passed, 0 failed, 18 skipped**. Windows full suite: **748 total, 679 passed, 0 failed, 69 skipped**, followed by **21/21 OCR checks on the exact committed shipping source** after the final clipping guard. These reruns are not additive. Cloud: **72 total, 63 passed, 0 failed, 9 live-database opt-in cases skipped**. New native Swift compilation/helper execution and 334-module source checks passed. Actual installed nonce-owned TIFF/PDF requests, independent text/pixel/source-hash readback, verification and replay passed through Personal Commands on both computers.

Mac inventory digest: `f770bd481f72da6dfbd66b255b5c5bf3efd11357e75cacbd51d9fa7cd5977615`. Windows source/native composition is locally verified and preserves the existing executor; it is not an immutable publisher-signed release. Both agents remain healthy in Full mode with no Stop. Cloud deployment `dpl_BZ18X89N5wpawQrMHAutk4W4ZTAc` is live and returns authenticated readiness 200 plus 139 tools with the new schemas. The existing private OpenAI plugin package remains 1.0.7; this task updated the runtime and MCP contract, not branding/public distribution.

The one-off Windows updater is absent according to native Task Scheduler readback, and the original device task remains Running. Two PowerShell Get-ScheduledTask inventory probes timed out; native schtasks readback succeeded. That administrative probe limitation is retained rather than described as an OCR or connection failure. All original red evidence and owned final artifacts remain for review.
