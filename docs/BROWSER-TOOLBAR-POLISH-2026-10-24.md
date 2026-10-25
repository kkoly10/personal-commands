# Browser toolbar and address editing

SCOPE-045 follows the owner's report that human control lacks Back, the text
"More" wastes toolbar space, and long addresses require manual selection. Base
main is `4197e095e4e016dce36c86cdc7fd680ecd1b3117`. This follow-up preserves
SCOPE-044, the native rollout report, other worktrees and saved owner browsers.

**Result:** v11 is published at the permanent web/MCP address and installed on
the connected Mac, this Windows PC and the cloud worker. [PR 27](https://github.com/kkoly10/personal-commands/pull/27)
contains the source and evidence. Frozen browser qualification is `dac7ae2`;
reconciled installed source is `abf91f4`. Scope acceptance passes; physical
ChatGPT iOS and the original commercial gates remain open.

## Design and pre-implementation review

1. Put Back and Forward next to the address. Use the selected Chromium page's
   actual history entries, including same-document application routes. A list
   of previously entered URLs cannot reproduce browser history or redirects.
2. Replace the text More button with a labelled three-dot disclosure and a
   44-pixel touch target. Put Reload, Zoom and Advanced inside it. Escape closes
   the disclosure and returns focus. Outside interaction closes it too.
3. Select the entire address on initial pointer or keyboard focus, while later
   taps allow caret placement. Preserve unsent edits through page status updates;
   Escape restores the current page address. Go and keyboard Enter use one path.
4. Keep the address and history controls available in compact and enlarged
   layouts, including narrow widths, rotation and reduced usable height.

The [Chromium Page protocol](https://chromedevtools.github.io/devtools-protocol/tot/Page/)
provides native history entry IDs and reload. Address editing uses the browser's
[input selection API](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/select).
The options section follows the [WAI disclosure pattern](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/),
with ordinary buttons rather than an incomplete ARIA application menu.

Adversarial concerns: the history can change between observation and a tap;
double taps can skip pages; reconnect must not repeat a navigation/reload;
native status from a closed sign-in popup must still expose its opener; a page
update must not replace an unsent address; later taps must still position the
cursor; older agents must not receive unsupported input. Native history input
validates the exact adjacent entry and existing page/generation/controller
binding. The panel serializes navigation, disables unavailable directions and
checks the advertised navigation capability. History status exposes entry IDs
and availability only, without previous URLs, titles, cookies or credentials.

## Implementation and verification

The v11 panel includes the toolbar, address and disclosure repairs. Human and
agent browser contracts add typed `history` and `reload` actions. Native reload
and history read back the resulting page without retrying dispatched effects.
The existing same-browser human/agent handback remains in place.

New tests first reproduced absent navigation, missing selection and absent
Escape handling. A post-implementation popup regression exposed a dead-target
history read; status now retains the page catalog when the popup closes itself.
The existing popup authorization/return-to-opener test passes after that repair.

The first desktop selection test passed, but actual iPhone-emulated WebKit
collapsed the range after its native focus default. A deferred selection now
survives that default and is canceled by later gestures, typing or blur. A later
pass caught stale screenshot generations before Reload; navigation now reads
fresh status and uses semantic page bindings rather than old image coordinates.

The stricter relay pass then caught a failed acknowledgement even though history
had visibly changed. Async-context tracing identified `Page.getNavigationHistory`
failing during Chromium page restoration. The repair retries bounded verification
reads after the single dispatch. A deliberately injected read failure proves the
traversal count remains one. It never retries a browser action. The final WebKit
and desktop run has **zero input errors and zero relay errors**. The [red trace](evidence/2026-10-24/browser-toolbar/history-acknowledgement-red.json)
and [green acceptance](evidence/2026-10-24/browser-toolbar/phone-desktop.json) are retained.

Screenshot inspection also caught a raw capture error remaining after a healthy
frame and a collapsed webpage area when extra keyboard controls opened. A fresh
frame clears only its own temporary capture notice. The compact typing layout
retains a webpage area and scrolls secondary controls, with actual hit testing to
ensure sticky bars do not cover a button. Enlarge/close uses a labelled icon.

| Local verification | Final outcome |
| --- | --- |
| Windows managed-browser suite | 19 passed, zero failures/skips |
| Mac managed-browser suite | 19 passed, zero failures/skips |
| Windows cloud/web suite | 259 passed, 14 explicit platform skips |
| Mac cloud/web suite | 280 passed, 12 explicit platform skips |
| Linux worker checks as `pc-browser` | 18 passed, zero failures/skips |
| Reconciled restart/diagnostic tests | Windows: 11 passed; Mac: 4 passed, 7 Windows skips |
| WebKit iPhone 13 emulation | 320/390 widths, rotation, safe areas, reduced usable height, pointer/keyboard editing and hit targets pass |
| Installed Mac and Windows agents | Back/Forward and one-request Reload pass; stable operation replay cannot traverse or reload twice |

The initial Windows adopted-browser cleanup failure and its isolated passing
recheck are retained. The launcher now allows a just-closed adopted Windows
process up to ten seconds to exit, without signaling a persisted PID. Test cleanup
settles both fixtures even if one close fails. The final complete suite passes.
The two abandoned test directories were verified inactive and moved reversibly
to the Recycle Bin; fixture browsers and servers are closed. Windows WebKit could
not launch here, so WebKit acceptance ran on the Mac instead. No application
control setting, approval bypass or paid service was added.

## Installation, publication and reconciliation

During installation, a separate task updated the Mac from `e27670c` to `78cfbce`.
The expected-source guard stopped staging with `INSTALLED_SOURCE_CHANGED`.
The branch then merged `78cfbce`, preserving its Windows reconnect/retirement
repairs, before staging and installing `abf91f4`. This merge changes no browser
runtime, protocol, dependency or cloud/UI file relative to `dac7ae2`.
The new affected tests pass separately. See the preserved
[Windows investigation](WINDOWS-RECONNECT-DIAGNOSTICS-2026-10-25.md).

Windows uses a verified source overlay with its native executors retained. Mac
uses an immutable local release, verified preflight and a browser-preserving
launchd handoff, retaining the current 13 native artifacts and Full selection.
The cloud package has 2,134 inventoried files and a separately verified package
digest; its generic health release field is still unrecorded. Its temporary
process-only systemd handoff was removed and normal termination settings restored.
These are local integrity checks, not publisher attestation or general automatic
upgrade qualification.

Both Mac owner browsers and the cloud owner browser remain ready and human
controlled, with the same session, page and browser PIDs (87320, 29483, 55421).
No private page, cookie or authentication query was exported. The installed
fixture independently counted exactly one Reload request despite a repeated
native operation ID. [Installed results](evidence/2026-10-24/browser-toolbar/installed-acceptance.json),
[Mac rollout](evidence/2026-10-24/browser-toolbar/mac-installed.json),
[cloud rollout](evidence/2026-10-24/browser-toolbar/cloud-installed.json), and
[post-publication readback](evidence/2026-10-24/browser-toolbar/post-publication.json)
record the separate boundaries.

Production deployment `dpl_B9XQoVAvbRvJ1ALZZ7VgzxjnSJ1m` was staged and checked,
then promoted. HTML, JavaScript and CSS match the tested bytes at the permanent
address. `/mcp`, `/mcp/hub` and `/mcp/browser` advertise v11 and return the exact
resource. A fresh v10 resource read also returns the new code; already-loaded
chat panels can retain cached older code. Open a fresh browser panel to load v11.
[Publication receipt](evidence/2026-10-24/browser-toolbar/publication.json).

## Screenshots and practical limits

The captures below are exact, hash-verified pixels from the disposable WebKit
run. The host and phone are emulated; native Chromium and its authenticated
media relay are real. The empty top/bottom areas emulate the phone safe area and
chat composer. The reduced-height capture is scrolled to secondary keyboard
controls; scrolling returns to the typing field. A small fit-view picture can be
enlarged with Zoom or by hiding the keyboard.

![Enlarged browser with compact toolbar](evidence/2026-10-24/browser-toolbar/webkit-expanded.png)

![Reduced-height browser and scrollable keyboard controls](evidence/2026-10-24/browser-toolbar/webkit-keyboard-height.png)

This is not a new physical ChatGPT iPhone or provider-login acceptance run. The
separate Windows 10 desktop remains on its prior runtime; it was not updated in
this scope. Older agents do not receive unsupported history input. The frozen
public Windows installer is unchanged. Original full-stack, provisioning,
automatic upgrade, signing, iframe and commercial-load gates are not closed by
this toolbar repair. No GitHub-hosted CI or additional paid infrastructure was
used. Text evidence normalizes line endings and one terminating newline; transfer
receipts retain source hashes. PNG bytes are copied without editing.

## Adversarial closure index

Priorities below describe functional impact, not security certification.

| Finding | Classification / priority | Reproduction and closure | Owner |
| --- | --- | --- | --- |
| Missing native history and false/double traversal risk | CODE_DEFECT / P2 | `managed-browser-navigation.test.mjs`: true adjacent entries, stale target refusal, SPA history, stable-ID replay and injected verification failure with exactly one traversal | FS-3 / REMOTE-01 |
| iPhone first tap collapses address selection | CODE_DEFECT / P2 | WebKit first tap plus replacement of a long URL; later caret placement, dirty draft and Escape checks in `verify-browser-toolbar.mjs` | FS-7 / QA-02 |
| Successful traversal returns a protocol failure during restoration | CODE_DEFECT / P1 | Red async trace identifies `Page.getNavigationHistory`; green real relay run records no input errors and native injection verifies read-only retry | REMOTE-01 / QA-02 |
| Closed popup breaks status/history inspection | CODE_DEFECT / P2 | `managed-browser-pages.test.mjs` completes authorization, closes the popup and selects the opener successfully | FS-3 / FS-8 |
| Verbose controls, sticky overlap and persistent recovered notices | CODE_DEFECT / P2–P3 | Disclosure/Escape regressions, actual element hit tests and inspected portrait/landscape/reduced-height captures; healthy frame clears only its own notice | FS-7 / QA-02 |
| Adopted Windows process has not exited at the old cleanup deadline | CODE_DEFECT / P2 | Two retained red suite runs; bounded wait without PID signaling and independent fixture cleanup; final complete 19-test native suite passes | FS-9 / QA-02 |
| Concurrent release replacement between planning and staging | GUARANTEE_LIMITATION / P2 | Expected-source guard stops staging; reconcile the new branch, re-test affected code and retain all owner browser PIDs before installing | FS-9 / QA-02 |
