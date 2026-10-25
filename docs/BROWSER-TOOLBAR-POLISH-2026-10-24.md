# Browser toolbar and address editing

SCOPE-045 follows the owner's report that human control lacks Back, the text
"More" wastes toolbar space, and long addresses require manual selection. Base
main is `4197e095e4e016dce36c86cdc7fd680ecd1b3117`. This follow-up preserves
SCOPE-044, the native rollout report, other worktrees and saved owner browsers.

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

Verification is in progress at this source checkpoint. Local Windows cloud
suite: 258 passed, 14 explicit platform skips. Focused native history, popup and
UI transaction regressions pass. The initial broad Windows native suite recorded
one adopted-fixture cleanup failure; its isolated recheck passes. Keep both
outcomes. The first Windows WebKit harness launch was unavailable; do not count
this as an iPhone pass. The reusable `verify-browser-toolbar.mjs` harness uses
disposable native Chromium, an authenticated real relay and emulated AppBridge;
it never attaches an owner browser or needs an owner credential.

Native installation, production publication, visual mobile acceptance and final
cleanup will be recorded separately after verification. A source commit is not
an installed update. Physical ChatGPT iOS, real provider authentication and
prior commercial acceptance gates remain open.
