# Agent-first developer browser workflows

> Subsequent installed rollout is verified on the connected Windows PC, Mac and cloud worker at `9a1c158`; see the [installed report](NATIVE-ADDITIONS-ROLLOUT-2026-10-24.md). Native-open statements below describe the earlier source/publication checkpoint. Physical iOS/provider and commercial gates remain open.

SCOPE-044. Base: `6f4ced8b9d4150cacb8ec8e4d08310f3f1bca1e1` on the separate
`fix/developer-browser-workflows-20261024` branch. This follows SCOPE-043;
historical acceptance and the original product gates remain unchanged.

## What the comparison supports

TinyFish documents reusable authenticated [Browser Context Profiles](https://docs.tinyfish.ai/agent-api/browser-context-profiles),
explicit [run lifecycle and step results](https://docs.tinyfish.ai/key-concepts/runs),
and a [Browser API with CDP and DevTools inspection](https://docs.tinyfish.ai/browser-api/reference).
Its general [live-preview iframe is read-only](https://docs.tinyfish.ai/live-preview);
that is distinct from profile setup and the owner's interactive plugin experience.
No paid TinyFish run or physical-phone comparison was performed here.

The useful lesson is continuity: choose the intended execution environment, reuse
its authenticated browser, expose progress and diagnose failures, involve the
person only for a necessary interaction, then verify the result independently.
Personal Commands additionally has native filesystem, process, Git and local
development tools. Its engineering advantage must be demonstrated as a complete
task, not inferred from a longer tool list.

## Design review before implementation

1. Agent control remains primary. The viewer is a window into the same browser;
   showing it must not require the person to drive routine navigation.
2. A popup must be discoverable without silently changing the selected page.
   Selection must use the actual owned browser's page ID, preserve receipts,
   invalidate old element references and retain human ownership rules.
3. Input delivery and website success are different. Text plus Enter is one
   submission transaction; no duplicate click or submission is a recovery method.
4. Diagnostics must make a broken preview actionable, with bounded memory and
   explicit scope. Headers, URL queries and request/response bodies are unnecessary.
5. Source reads must distinguish original-file hashes from returned-text hashes.
   A filter must not silently turn valid code into an apparently exact source copy.
6. Keep the existing cloud owner profile and all other worktrees intact. Native
   source, installed releases, cloud connection code and host-cached panels are
   separate rollout surfaces.

## Implemented candidate

- `browser.session.status` and `observe` list real page IDs, titles, selection and
  opener IDs (up to 32, with explicit truncation). `browser.session.select_page`
  explicitly changes pages with a stable operation ID, without creating a new
  browser or automatically following a popup. Closing a provider popup can be
  reconciled by selecting the original page even when the selected popup is gone.
- Tab rebinding removes old protocol listeners and detaches the previous protocol
  session. An attachment failure marks recovery required rather than reporting a
  misleading healthy binding. Explicit recovery does not replay authorization.
- `browser.session.diagnostics` returns the selected page's in-memory console
  warnings/errors, uncaught exceptions and failed HTTP/network metadata. The
  session ring holds at most 200 entries and 256 pending request identities.
  Diagnostics are untrusted page data, not a complete network trace or proof of
  persistent application state. Bodies, headers and URL queries are not collected.
- The panel keeps Send/Enter/Next and Done busy through the complete text/key
  acknowledgment. An unconfirmed text response clears the local draft, reports
  uncertainty and does not dispatch Enter or repeat text. The fresh resource is
  v10; prior resource addresses remain readable. The tool description now clearly
  explains agent-first operation and optional human takeover.
- Human text requires an actually focused editable field. No selection or a
  read-only field produces an explicit error and preserves the unsent draft.
  Closed-shadow editable fields use native accessibility flags; semantic clicks
  follow the composed shadow-root hit path while still rejecting an outer overlay.
- Complete JavaScript reads recognize a narrow set of nonliteral credential
  references using pinned Acorn 8.19.0. Recognized credential patterns and literal
  credential values remain filtered. Other languages, partial files and complex
  expressions retain conservative filtering. Each filesystem text read has a returned-text
  SHA-256, encoding and explicit transformation metadata. This survives runtime,
  device worker and MCP presentation; original-file hashes keep their own meaning.
  The complete Release Board server that failed SCOPE-043 now survives repeated
  runtime/transport filtering unchanged. The scanner distinguishes reference/call
  syntax and empty cookie-header construction from embedded credential values.

**Exact source transfer still uses Git or a verified file transport.** Complex
source may legitimately be transformed; `outputTransformed: true` means it must
not be pasted elsewhere as an exact executable copy. A returned-text hash alone
does not equal a raw-file hash after decoding or line-ending normalization.
Check transformation flags on containing responses too: arbitrary composite task
results still use conservative filtering. For source work, directly re-read the
file through `filesystem.read`/`read_multiple`, or use Git for an exact transfer;
composite-task source fidelity is not certified by the direct-read regression.

## Adversarial findings and closure requirements

| Finding | Reproduction | Candidate response |
| --- | --- | --- |
| DW-01 CODE_DEFECT: unmarked source changes | SCOPE-043 qualifier and new source tests; original output corrupts benign credential references | Syntax-aware narrow handling; explicit returned-text integrity across all known transport passes; real credential negative controls retained |
| DW-02 CODE_DEFECT: duplicate Enter / early Done | Hold key ACK; current panel enables another Enter and Done | One typing transaction owns both acknowledgments; duplicate invocation and early handback regression |
| DW-03 CODE_DEFECT: ambiguous text can be resent | Drop text ACK; local draft remains | Clear uncertain draft, do not submit Enter, ignore late acknowledgment for replay |
| DW-04 INTEGRATION_GAP: popup invisible to agent | Actual Chromium opens provider fixture but status lists only the original page | Real page catalog, explicit selection, stale-target and wrong-owner rejection, independent single-write verification |
| DW-05 INTEGRATION_GAP: preview failures lack browser cause | Actual page throws JS exception and fetches a 404 | Bounded selected-page diagnostics with independent negative controls for headers/query/body |
| DW-06 review finding: partial tab attachment can leave a false ready state | Inject attach failure after old protocol session is detached | Recovery-required state; reconnect same process, retain page outcome and single authorization effect |
| DW-07 CODE_DEFECT: integrity metadata overflows a large batch | Read 50 small files under a 64 KiB output budget | Reserve per-file metadata before pagination; verify final returned size and continuation |
| DW-08 CODE_DEFECT: text ACK with no selected field | Actual Internet-relay phone emulation starts with no focused field; delivered text changes no input | Native editable-target check, including closed-shadow focus; explicit error and retained unsent draft |
| DW-09 CODE_DEFECT: closed-shadow field appears obscured | Actual Chromium semantic click sees the host instead of its inner input | Walk the composed hit path; positive closed-shadow test plus real overlay negative control |
| DW-10 implementation-review regression: cyclic provider result breaks transformation reporting | A circular synthetic provider object reaches the new metadata comparison | Track transformations during bounded traversal; never JSON-stringify the original cyclic value; frozen cross-platform regressions pass |

The preliminary AF-02 WebKit stall remains an unexplained historical event. The
newly reproduced DW-02/DW-03 defects do not establish its cause. No physical
iPhone, arbitrary provider MFA or commercial reliability gate is closed by these
regressions.

## Developer workflows worth using

| Painful workflow and example request | Agent's path | Evidence required before calling it done |
| --- | --- | --- |
| Broken preview: “Find why this branch shows a blank screen and fix it.” | Inspect selected browser diagnostics; correlate failed route/exception with source and server output; reproduce, fix, run local tests and reload the same preview | Browser behavior plus API/data readback and exact Git revision; not merely a successful build |
| Authentication interrupts a task: “Test the signed-in dashboard and continue after my one-time code.” | Reuse the intended profile; agent does routine navigation; select a provider popup explicitly; show the same session for the necessary human step; inspect it after Done | Original session/profile, actual signed-in page and independent application result; no cookies copied into the conversation |
| Cross-platform reproduction: “It works on the Mac but fails on Windows—repair and compare both.” | Explicit device IDs; native Git checkout of the same revision; local tests on each computer; managed browsers bound to exact pages | Matching source hashes, platform-specific results and explicit skips; never copy transformed source or silently substitute another computer |
| Response lost after a write: “Finish the release even if the connection drops.” | Stable operation IDs; inspect the existing operation and application state; reconnect the same browser; continue only after reconciling the previous effect | Exactly one durable record/release; a network timeout is not a reason to click again |
| Upload/export regression: “Verify the CSV import and downloaded report match the database.” | Produce synthetic fixture; upload through the scoped browser tool; inspect UI; read the resulting artifact with its digest; compare against backend state | Byte/content checks and expected row counts, with cleanup; scope excludes arbitrary unsupported download/auth behavior |
| Dashboard-only setup: “Check the preview configuration, fix the callback and prove sign-in works.” | Inspect authenticated dashboard/browser, use the existing CLI/API for precise changes, compare localhost/preview origins and redirects, test the exact environment | Correct project/environment, actual callback flow and final application state; production mutations stay within the owner's stated task |

These are concrete recipes, not six newly certified external-service workflows.
The existing Release Board acceptance supplies full-stack/recovery evidence;
this candidate adds actual popup and diagnostics regressions. Provider-specific
flows must still be qualified against their actual targets.

## Verification and rollout

Final frozen application candidate: `53abdaf375cb9c7beaf6d74a73931bc64f782bd2`.
The UI bytes are unchanged from the real-relay operator run at `41b7925`; the
additional bounded-output repair is included in the final native baselines.
[Acceptance](evidence/2026-10-24/developer-workflows/acceptance.json) and the raw
reporters bind these results to a clean checkout and matching source hashes:

| Local baseline | Passed | Failed | Explicit skips |
| --- | ---: | ---: | ---: |
| Windows native/browser/output, Node 24.15 | 62 | 0 | 3 |
| Mac native/browser/output, Node 26.7 | 65 | 0 | 0 |
| Windows complete connection suite, Node 24.15 | 255 | 0 | 14 |
| Mac complete connection suite, Node 26.7 | 276 | 0 | 12 |
| Linux focused actual browser/output/recovery, Node 24.15 | 24 | 0 | 0 |

The Mac's Node 26 run is a compatibility baseline; Windows tests the connection
package's declared Node 24.x. The Linux browser candidate also ran on Node 24.15.
No GitHub CI established these results. Linux used a temporary source copy and an
unprivileged process on the existing VM; that copy was removed afterward.

The final real-Internet-relay run used v10 candidate UI, the **existing installed
Windows native runtime**, and a synthetic AppBridge host with WebKit 26.6/iPhone
13 touch emulation. It is not physical ChatGPT iOS. The viewer closed offline and
reopened against the same browser/PID, retaining human ownership. Synthetic
verification happened once; Done produced one accepted host callback. The agent
then inspected the same authenticated session, created and read back a high
priority item, marked it ready and saved one release. Independent HTTP and
read-only SQLite checks agree on exactly one verification, creation, update and
release. The address and Done remained inside the emulated safe areas.

An earlier operator run did not select a webpage field; the input receipt arrived
but the field stayed empty and verification did not occur. Its timeout is retained
as negative evidence, not erased or relabeled a successful sign-in. The final run
explicitly selected that field before takeover. The newly added native focus check
is qualified separately by the frozen Windows/Mac/Linux regressions, including
read-only and closed-shadow fields; it has **not** been installed into the owner
agents by this task. This does not establish the cause of the historical AF-02 stall.

The v10 panel is merged through [PR 25](https://github.com/kkoly10/personal-commands/pull/25)
at `2e91f9e` and published to the permanent web app. The production browser MCP
tool metadata identifies v10, exposes the new native tool schemas, and serves the
exact tested HTML/JavaScript bytes. [Publication receipt](evidence/2026-10-24/developer-workflows/publication.json)
records deployment `dpl_ANXQsQQipv8FbR7FiRSfePZr2JKY` and both artifact hashes.
Publishing server schemas does not update a device. Native
updates remain open: the two new tools and native output/input repairs require a
controlled installed-runtime rollout. No owner service or cloud worker was
restarted; the original cloud owner browser stayed ready at PID 55421. All owned
operator hosts, Windows fixture servers and browsers were closed and checked
absent. The earlier hosted acceptance demo remains on the existing development VM.

The reusable local command is `node agent/scripts/verify-developer-browser.mjs
agent` (or `cloud`). It records exact source hashes, Node/platform, complete TAP
and explicit skips under ignored `output/developer-workflows/`. Native helper
binaries are separate prerequisites. The Windows process-backed checks initially
failed because this new worktree lacked `ProcessHost.exe`; copying the existing
helper into this owned test worktree resolved that prerequisite without changing
installed agents. Its SHA-256 was
`c6f8c3fd8c5b9e9fd18eebb46d7d9db7213b72267fe5ca9572ce29c9ad84e259`.

Remaining product work includes actual ChatGPT iOS input/handback, third-party
authentication, cross-origin iframe controls, a human tab picker for popups opened
while the human owns control, durable unified task progress, customer onboarding,
and wider capacity/load/reboot qualification, plus phone-friendly remote viewport
sizing. The single-session development
cloud worker is preserved; this work does not claim TinyFish-scale parallelism.
