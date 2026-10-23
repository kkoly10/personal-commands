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

## Installed acceptance and final checkpoint

Runtime/source checkpoint: **c82d1c60cb715c8db1666a9338e737e48e5718db**, parent b7055332c90cedf2ca976b31f9993bde31d20951; branch fix/chat-scope-findings-20261022, isolated worktree /Users/komlankouhikocrecyolympe/Documents/PC-Chat-Scope-Repair-20261022/source. The first implementation checkpoint b705533 is based on a89d734 and preserves the newer browser work. c82d1c6 changes only the test harness; shipping product code is byte-identical to the real ChatGPT trial's b705533 runtime. Both actual installed computers now report c82d1c6, healthy, Full, and no emergency stop/hold. Main is unchanged. Source and evidence are pushed to the existing repair branch; the final documentation checkpoint follows this runtime commit.

| Finding | Correction and demonstrated outcome |
| --- | --- |
| CHAT-01: stale bindings/discovery | Same-device discovery/recovery guidance is returned through an older search response; current device schemas remain callable. Old-host actual MCP protocol controls pass. The fresh uncoached ChatGPT request used native search_start and real cursor pages at offsets 0 and 2, without owner discovery coaching or Refresh in this turn. Three expected matches and context were correct. Host-owned automatic metadata reload remains unqualified. |
| CHAT-02: structural readback | includeStructure reads captured, source-hashed XLSX formats/comments/widths/freeze panes, source Word paragraph styles and selected PDF geometry. Fresh ChatGPT document reads expose those fields. Actual files from both installed platforms pass the separate frozen-oracle package, formula, page-vector, geometry and render checks. |
| CHAT-03: heading inheritance | Explicit source style choice, deliberate inheritStyle, and a valid declared next-style default are supported. Both native backends independently produced a Normal body insertion, preserved all other Word ZIP parts, and exported actual PDFs. Incorrect/ambiguous styles refuse; actual mutated style is rejected. |
| CHAT-04: interactive EOF | endInput explicitly ends the same authenticated pipe. Actual Mac-through-ChatGPT and installed Windows sessions accepted two observed prompts, wrote one correct result, flushed EOF, and exited naturally 0 with no termination signal or rerun. |

Fresh native cancellation also returned workerStopped:true, terminationFailed:false, cancelled and no retained rows, then confirmed the same state on a later read.

### Final regressions and adversarial corrections

Latest complete runs: **Mac 820 total / 802 passed / 0 failed / 18 skipped; Windows 820 / 750 / 0 / 70; cloud 74 / 65 / 0 / 9**. These are separate platform runs; focused results are included, not extra unique tests to add. Cloud skips require live database opt-in; platform/license/historical-fixture skips are explicit in the logs. Mac and cloud source tests used Node 26.7.0, Windows used 24.15.0, and the deployed Vercel project uses Node 24.x. Source check covers 364 JS modules with pinned dependencies. Roadmap validation preserves 61 workstreams, 8 gates, 1169 fragments and all 50 research requests. R&D tests were not rerun or their worktree changed.

- Original seven red reproductions, the default-style red case, the first four process readback regressions, and the full Windows two-failure run remain retained.
- Windows showed that closing only the inner child's fd 0 does not close the job host's inherited reader. The test now explicitly injects a stream error on Windows to qualify the error-listener boundary; POSIX still exercises real EPIPE. Separate actual Windows EOF/Unicode/file/exit checks remain mandatory and pass. No native-handle behavior was silently redefined as EPIPE.
- A test selected any Normal-style job, including a deliberately rejected Normal+inheritStyle control. It now asserts and selects the unique valid published control before corrupting the output. The corruption must still reject with WORD_PATCH_PRESERVATION.
- The installed Windows driver initially inspected only completed output lines and missed the already-returned partial prompt in activity.partialOutput. Its red log and original driver are retained. The corrected continuation read the existing prompt and resumed the exact existing process; one process.start, three same-session inputs and zero terminate calls are independently counted. Documents were not regenerated.
- An initial ChatGPT search answer displayed “This response couldn’t load.” Reload did not restore that answer. Native audit proves the actual search calls succeeded; a fresh plain-text request then returned the correct visible result. This is retained as a host response-display failure; its internal cause is unknown.

### Actual artifacts and platform changes

Each OS produced five editable/exported files: one XLSX, one DOCX and three PDFs. A separate checker uses pre-run expected values, opens actual packages, checks formula identities/caches 154 and 60, verifies body style Normal and untouched Word parts, compares all three composed pages to source-vector pixels, and checks exported PDF text/bounds. Both runs pass; both PDF exports were rendered and visually inspected. All nine source files on each OS remain hash-identical. The 45 original trial artifacts also remain unchanged.

The Mac immutable release has tree digest 70e7295b8c52c5d675a9dacb80595d44b4b2f4740bb3b2b517d4fdc18c2077fe and 1863 inventory files. Staging, isolated preflight and detached rollback-protected rollout passed. Windows preserved its 23 native files and verified its 249-file source composition using the established detached updater; it is a local source/native composition record, not a publisher-authenticated immutable release. No Swift/C# source changed or new native compilation is claimed. The preserved Windows native source matches after ordinary LF/CRLF normalization, and native preflight passes.

Private Vercel deployment dpl_ECcedW7LhcjUzCumT3yQiYw6knQp was staged without moving the alias, passed authenticated readiness and exact SDK-normalized comparisons of all 145 native schemas, then promoted. The live endpoint returns 151 total tools and the recovery guidance. Its source is b705533; c82d1c6 changes only tests. Existing private plugin **1.0.8** was updated in place. A new exported ZIP has byte-identical binding, four assets and both skills; platform normalization only changes skills ./skills/ to ./skills and adds empty keywords. This is not a logo/support-case resolution.

### Cleanup, preservation and open gaps

- Mac has zero live process sessions. Windows retains 17 completed session records and zero running sessions. The disposable Windows update task is absent. Exact installer preflight canaries clean themselves; immutable prior releases remain for rollback.
- Owned test checkouts, fixtures, outputs, red/green receipts and frozen oracles are retained for review. Windows test logs were moved out of its source checkout before installation, and that checkout is clean. The interrupted initial clone is retained, not broadly deleted. Other source/research worktrees remain clean and unchanged. No permission changes, live owner-control actions, real third-party messages, main merge or business-data writes occurred.
- One old Windows worker PID changed before the update; historical cause is not proven. Internal supervisor-log access through filesystem tools returned PATH_PROTECTED and was not bypassed. The final installed health and functional acceptance pass; no long-run connection/restart guarantee follows from that.
- Host metadata freshness/display reliability, G2, clean-machine signing/distribution, broad Office object editing, PTY/full-screen behavior and all-fifty/100-task reliability remain open. No 10/10 reliability or full commercialization acceptance is claimed.

Evidence: [installed-results.json](evidence/2026-10-22/chat-scope-repair/installed-results.json), the retained full logs, and final committed source hashes alongside it. Full local artifacts, checker code, source/output hashes, actual invocation receipts and screenshots are under ~/Documents/PC-Chat-Scope-Repair-20261022/. Real chat: https://chatgpt.com/c/6adaacf6-0e00-83ea-b0b2-a7ed5fae101b. UI snapshots may be virtualized; they are not represented as raw complete tool transcripts.

Local retained-artifact snapshot: FINAL-EVIDENCE-MANIFEST.json hashes 1342 files; manifest SHA-256 928562763a42843e80796a51316b82dddac19759b81138d692caa6f059d09941. It is a local review manifest, not publisher attestation.
