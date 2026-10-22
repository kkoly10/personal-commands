# Search, document editing and terminal capability closure

Status: source implementation and final qualification in progress; not yet installed. Source baseline e754bd04d48b5e0cc5015303f729a81562ffafc6 on research/commercial-foundation-20261019. No inference of live Desktop Commander parity: its account usage limit prevented that benchmark. The three requested feature families remain the completion denominator.

## Research and adversarial design pass

1. Search: the previous walker supports literal substrings only. A synchronous JavaScript regex can monopolize the agent event loop. Use a bounded, terminable Node worker for each search; existing scoped path checks apply inside the worker, including resolved aliases. Expose start/read/cancel and keep the synchronous convenience API. Retain stable accumulated rows and source byte hashes. Skips, changed files, limits, binary decoding, timeout and cancellation prevent an exhaustive claim. Sessions are ephemeral, with explicit retention and capacity. Do not turn traversal into broader filesystem access.
2. Terminal: existing process captures already retain partial bytes, but line reads hide unterminated prompts. Return partial tails and activity observations; suppress stale prompt candidates after input. A quiet process is not proof of a stdin wait. Recognition is a bounded, fallible output grammar, never an automatic answer or authentication action. Reuse authenticated session ownership and existing input/termination tools. Pipes are not a PTY; full-screen TUIs and reliable arbitrary shell readiness remain separate qualifications.
3. Document edits: reuse documents.generate/verify, immutable source capture, staged no-clobber publication, actual-file reconciliation and the isolated Python/renderer backend. Add typed range patches to existing XLSX, structural DOCX edits and PDF page composition. Preserve originals. Avoid openpyxl save of arbitrary templates because unsupported shapes can disappear. Patch OOXML instead, retain untouched package parts, and require actual calculation and PDF readback where promised. Do not equate crop with redaction or a document hash with semantic/layout correctness. Validate source/version and each explicit target before effects; historical immutable outputs can be verified after source edits.

Primary references read for this work:

- [Node worker lifecycle, resource limits and terminate](https://nodejs.org/api/worker_threads.html).
- [openpyxl tutorial and existing workbook preservation caveats](https://openpyxl.readthedocs.io/en/stable/tutorial.html).
- [python-docx paragraph/run editing behavior](https://python-docx.readthedocs.io/en/latest/api/text.html).
- [pypdf page rotation and cropping; cropping is not redaction](https://pypdf.readthedocs.io/en/stable/user/cropping-and-transforming.html).
- [Microsoft PowerShell CLI: NonInteractive rejects Read-Host and confirmation prompts](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_powershell_exe?view=powershell-5.1).

## Evidence retained so far

Owned evidence directory: ~/Documents/PC-Capability-Gaps-20261022.

- baseline-red.json: actual regex no-match and hidden live Name prompt at the unchanged starting code.
- search-terminal-first.tap: nine failures from copying unsupported host V8 flags to Worker execArgv. Correction: the internal worker needs no CLI flags. Terminal positive/negative controls already passed.
- search-terminal-second.tap: 18/18 passed before the subsequent adversarial cleanup corrections; this is intermediate, not final source acceptance.

All fifty original human requests and narrowed research profiles stay unchanged. These reusable tool additions do not qualify the other requests or close G2/native application/public installation/long-duration reliability gates.

## Implemented contracts

- `filesystem.search` accepts `regex` and `contextLines`. `filesystem.search_start` returns `searchId`; `search_read` uses `offset=nextOffset` without consuming rows; `search_cancel` stops the actual worker and retains already observed rows. Regex is ECMAScript Unicode per physical line, with explicit case sensitivity. No multiline regex claim. Empty files and trailing line terminators do not create phantom matches. Four live workers maximum; completed results retained up to ten minutes or 32 sessions, without restart recovery. Current authenticated owner, revocation, private-human and emergency-stop boundaries apply.
- `process.read` / `terminal.read` and session lists include bounded `activity.partialOutput` and conservative prompt candidates. `waitingForInput=possible` is explicitly a heuristic, not proof of a kernel wait. Silence never proves an input wait. Sending input suppresses an old candidate; finished processes report actual exit status. Oversized previews carry truncation flags and original bounded byte captures remain pageable from the same session. No automatic answers, credential entry, PTY/full-screen TUI guarantee or arbitrary process termination added.
- `documents.generate` adds `workbook_edit`, `word_patch` and `pdf_pages`. These create new verified copies and preserve the originals. Existing authorized filesystem publication tools can be used separately when the owner requests replacement. Stable operation keys and actual readback handle ACK loss and refuse to recreate missing confirmed outputs.
- `workbook_edit`: rectangular typed string/number/bool/null/formula cells, shape/overlap checks, actual backend recalculation and frozen calculation-file readback. Original non-target OOXML parts are preserved. Source formulas remain editable; cached results must match the actual calculation engine. PDF uses a reflowed static view with wrapped cells; editable workbook layout is preserved. Defaults to visible sheets, or explicit `pdfSheets`. Pivot-containing books use the existing refresh profile; array/shared formulas, external/macro/signed features and native chart-cache changes are not qualified by this new profile.
- `word_patch`: frozen direct block indices and exact original text; replace, insert-before/after, delete, and simple table-cell edits in document/header/footer parts. The read tool reports actual part/index/table identifiers. Other ZIP parts remain byte-identical. Fields, revisions, bound controls, section breaks and merged/complex cells are refused instead of silently damaged. This is broader structural editing, not arbitrary Office object editing.
- `pdf_pages`: merge/select/reorder/duplicate pages with quarter-turn rotation and crop boxes in source PDF coordinates. Independent PDFium transform/render readback checks actual appearance, including resources. Original content streams/text and expected geometry are also checked. Crop is not redaction. Encrypted/signed/form transformations, arbitrary text replacement and link/destination semantics remain outside this profile. At most 100 output pages and 16 million rendered pixels per page.

## Adversarial implementation findings and corrections

1. Worker inherited unsupported host V8 flags and failed to start: internal worker now has an empty execArgv. Original nine red failures retained.
2. Two unterminated streams made an 8,192-byte tool response exceed 33,000 bytes: budget partial previews and the whole line/render envelope, retaining raw captures. `terminal-output-budget-red.json` and regression evidence retained.
3. A self-consistent XLSX with an invented C2 formula cache passed codec grading: now compare every formula cache to the frozen actual engine workbook, independent of final-file hash/summary. `grader-adversarial-red.json` and direct negative probes retained.
4. Self-consistent PDF resource/font substitution with unchanged text: independent source/output pixel verification rejects it. Word block tampering also rejected.
5. Visual inspection found a newly inserted spreadsheet string clipped in PDF despite the editable cell being correct: added wrapped PDF-only view and text presence checks. Original preview retained; corrected render is separately inspected.
6. Source filename `additional-0.pdf` collided with an internal extra-source ID. The independently asserted BETA page was replaced by an ALPHA page while the original observer agreed with the bad selection. `pdf-source-alias-red.tap` preserves the failure. Internal capture IDs are now allocated without collisions; real merge fixture includes this filename plus inherited/explicit rotation.
7. Regex `^$` matched phantom lines in an empty file and after a terminal newline: remove non-physical terminal split elements. `search-empty-line-red.json` and positive real-blank-line control retained.
8. Early broad runs caught stale documentation/generated catalogs after new tools/schema changes. Updated capability registry and regenerated the catalog; these are recorded as failed intermediate runs, not runtime successes.
9. After initial source checkpoint b28406e41276ae6c4edef12211612ad9015f6e52 passed its frozen 780-test run and isolated release preflight, an actual installed Windows `terminal.start` question failed: it inherited `-NonInteractive`, which explicitly rejects `Read-Host`. A generic Node stdin fixture had not exercised this route. Removing the flag enabled input, but ordinary redirected PowerShell still hid the host prompt. `-File -`, default CLI and `-NoExit` variants did not reliably expose that text either. The managed shell now mirrors Read-Host prompt text to stdout and delegates input/SecureString behavior to the original cmdlet. This is local session instrumentation, not a credential broker or automatic answer. Actual Mac shell and Windows PowerShell question/input/exit checks passed; full console/PTY and other native host UI remain unqualified. Original live-tool red receipts and alternate-mode probes are in windows-shell-red-receipts.json; green is an 11/11 real terminal regression on each OS. A monotonic per-session event counter also prevents same-millisecond input/output timestamps from hiding a new prompt.

## Current evidence scope

- Original complete Mac run: 778 tests, 758 pass, 2 fail (capability documentation drift), 18 skipped. This preceded final refinements.
- Second complete Mac run: 779 tests, 760 pass, 1 fail (stale generated schema), 18 skipped. This is intermediate, not final acceptance.
- Source checkpoint b28406e41276ae6c4edef12211612ad9015f6e52: frozen complete Mac suite 780 total, 762 pass, 0 fail, 18 skip; cloud 72 total, 63 pass, 0 fail, 9 skip. Its isolated release was staged and passed preflight, without switching the installed agent. Later real-shell correction is a separate checkpoint requiring a fresh full run before installation.
- Targeted Mac: 30/30 initially; 11/11 fresh document checks after PDF wrapping; search/terminal set 21/21 including authenticated owner revocation and physical empty-line cases. Additional real-shell/event-order tests are now 11/11 for the terminal set.
- Windows real Office/PDF/search/terminal: 30/30 initially; subsequent authenticated/layout set also passed before the final source-alias/read metadata refinements. Exact source synchronization and final installed acceptance remain to run.
- Cloud tests: 72 total, 63 pass, 0 fail, 9 skipped live-database opt-ins. No live database test or business-data modification implied.
- Source check: 340 JavaScript modules, exact pinned dependencies; roadmap check: 61 workstreams, 8 gates, 1,169 preserved fragments and 142 MCP entry points. Documentary integrity is not capability proof.

No Swift/native helper source changed in this slice. Newly executed native Office/PDF/OCR fixture work is distinct from the earlier native build records. No live owner Stop/Resume, permission changes or application-private Python probes were used.
