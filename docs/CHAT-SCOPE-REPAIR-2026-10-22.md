# Chat scope findings: source correction and installed qualification

Owner authorization: “Fix all your findings.” Initial baseline: 3e4a79ef0cbf8aafbda0c9817da4c4f6b11340b3. Before freezing, fast-forwarded to a89d73432646bb9030208c80bdfefcd7702905d5 to preserve newer managed-browser work. Work is isolated on fix/chat-scope-findings-20261022. Original trial artifacts and their frozen oracle remain unchanged under ~/Documents/PC-Chat-Scope-Trial-20261022-8d61e3.

## Research and proposed correction

- Custom ChatGPT connections refresh metadata through the connection settings and a new conversation. The agent cannot promise host cache invalidation. Published plugins follow a separate continuous-review path. Preserve compatibility and make existing search results advertise current native discovery/routing instead of silently reinterpreting a literal pattern. [Official refresh procedure](https://developers.openai.com/plugins/deploy/connect-chatgpt), [versioned published definitions](https://developers.openai.com/plugins/deploy/app-review).
- Add optional source-hashed structural readback to documents.read: selected-cell comments/number formats, authored column widths/freeze panes, actual Word paragraph style IDs and available paragraph styles, and PDF media/crop boxes and rotation. Keep content-only reads compatible. A crop is a view boundary, not redaction. [pypdf geometry](https://pypdf.readthedocs.io/en/stable/user/cropping-and-transforming.html).
- Add an explicit existing-source paragraph style ID for Word insertion; follow a valid source-declared next paragraph style by default and preserve deliberate inheritance with inheritStyle:true. Resolve paragraph styles from the actual source package, without regenerating untouched parts. [python-docx styles](https://python-docx.readthedocs.io/en/latest/user/styles-using.html).
- Add endInput to the existing authenticated process/terminal input operations. End the existing pipe; never encode Ctrl-D as a substitute, rerun the command, or kill unrelated work. Report requested versus flushed stdin separately from process exit. [Node writable end/finish](https://nodejs.org/api/stream.html#writableendchunk-encoding-callback).

## Adversarial design pass before implementation

1. Do not guess that regex punctuation changes literal intent. Recovery information must preserve literal semantics and exact selected device. A missing host binding is not an offline-computer claim.
2. Do not advertise server-driven automatic host refresh as a guarantee. Test an older argument shape and fresh real ChatGPT prompts against a fixed installed release.
3. Structural observations must come from the captured source bytes, stay range/page bounded and identify unsupported comment kinds. Do not fetch external OOXML relationships or load the complete sparse worksheet just to inspect its metadata.
4. A chosen paragraph style must exist and be a paragraph style. Do not retain anchor direct properties that override the selected style; do not manufacture absent source headers during observation. Test missing/wrong-type style IDs before publication and mutate actual outputs to challenge verification.
5. Ending stdin must be explicit, owner-bound, repeat safe and visible. Never add a newline to an empty EOF-only request by default. Handle a child's closed pipe without an unhandled EPIPE or a false successful-exit claim. Existing stop/privacy and session ownership remain enforced.
6. Preserve literal/Unicode cases, comments and formula identity, other OOXML parts, historical immutable verification, normal terminal input, and browser changes. Keep all-fifty requirements and broader gates unchanged.

## Actual source correction and adversarial results

- Seven original red regressions reproduced; retained unchanged. Source fixes cover current-device recovery, structural readback, style selection/default next-style, explicit EOF and observed search-worker cancellation.
- A second real red case proved explicit style control alone left the ordinary insertion default wrong. Fixed by following actual source-declared next paragraph style, with explicit inheritance available. Invalid/character styles refuse before publication; mutated actual output styles fail verification.
- The first full suite found four readback regressions from assuming every session retained a child. Corrected optional child access; a retained-output-only session now exposes unavailable stdin and refuses input. Added regression without changing the old tests.
- One intermediate adversarial assertion incorrectly expected an exact repeated sensitive result. Existing idempotency deliberately reports replay/priorResultUnavailable. Corrected the assertion to require that replay marker plus actual single payload/output/exit; runtime idempotency was preserved.
- Latest complete Mac suite: **820 total, 802 passed, 0 failed, 18 skipped**. Latest cloud suite: **74 total, 65 passed, 0 failed, 9 skipped**. The cloud skips require live database opt-in; Mac skips are platform/fixture-specific. Source check: 364 modules with pinned dependencies. Roadmap check: 61 workstreams, 8 gates, 1169 retained fragments, 151 MCP tools.
- Actual older-host wire tests use an old search argument shape, real owned files and actual SearchManager cursor pages. They preserve literal semantics and same-device routing; privacy refusals remain refusals. This is protocol evidence, not a model-behavior claim.
- All 45 original trial artifact hashes were verified unchanged. The independent Python and supported renderer were used; no private LibreOffice interpreter or mixed UNO runtime. Native source is unchanged; existing native composition is verified, not described as newly compiled.

Source evidence: [source-results.json](evidence/2026-10-22/chat-scope-repair/source-results.json) and the retained red/full logs alongside it. Tested-source hashes were recorded after suite launch, with every source mtime preceding final full-run log creation; no claim of a pre-run hash capture is made.

## Installed acceptance

Pending at this source checkpoint. No claim of installed closure, automatic ChatGPT metadata freshness, unrestricted Office/PTY support, all-fifty completion or a 10/10 reliability score. Existing broader gates remain unchanged.
