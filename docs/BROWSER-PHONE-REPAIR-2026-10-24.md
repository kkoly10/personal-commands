# Browser address and restored-chat repair — October 24, 2026

Continuation of SCOPE-041. The owner's iPhone screenshot shows `google.com` rejected by `new URL`, a disconnected view after selecting the Mac, and a disabled Go button. The previous actual acceptance qualified desktop ChatGPT only. Physical iPhone usability was not qualified by that acceptance.

## Before implementation

Baseline: `100fcb32dccc2c8f789296d3117330472357f72a`, clean worktree, installed native agents still `5167ad4`. All three executors were independently listed online. The actual Mac ChatGPT panel also reported a disconnected view. Source review reproduced these code defects:

- The Open and Go handlers require an absolute URL; `google.com` fails before any browser is opened.
- Go is disabled on a newly selected computer without a session, creating a misleading dead end.
- Reopening a chat attempts the original single-use, ten-minute viewer ticket. A ticket already consumed on another client cannot reconnect.
- `pagehide` stops rendering and clears bindings without a `pageshow` restore path.
- The canvas has mouse wheel/click handlers but no touch scroll handler. Phone typing has no explicit Enter button.

Expected behavior was fixed before implementation: accept ordinary addresses; Go/Enter may open only the explicitly selected computer; reconnect only the exact existing session; retain ownership; no action replay or cross-device migration; stale asynchronous replies cannot steal another selected computer; leave an ordinary disconnected peer alone to avoid competing reconnect loops. Touch input must retain fresh frame/lease/generation fencing and a desktop keyboard escape route.

The new event-handler regression suite run against the original UI module fails all eight assertions, including the exact `Invalid URL` reproduction. Its bounded DOM/relay fixture proves handler wiring and races, not live media or Safari. Raw local TAP remains ignored under `output/browser-cloud/phone-exact-baseline-red.tap`.

## Implementation and second adversarial pass

One address parser is shared by Open and Go/Enter. It normalizes hostnames and ports, supports explicit HTTP(S), Unicode domains and loopback addresses, and gives readable errors. Unsupported schemes, embedded credentials, whitespace and backslashes are rejected before dispatch. Go opens a browser when the selected computer has no binding. New controls distinguish that state from a disconnected existing browser.

Restored tool results request fresh hidden viewer metadata for their exact session; persisted page restores renew that same binding. Manual reconnects are serialized and generation fenced. A disconnected peer is not automatically reclaimed. Existing operation IDs remain stable for uncertain opening retries, and no input or opening is replayed during view renewal.

Touch taps map to the remote viewport, swipes scroll that viewport, compatibility clicks are suppressed, and touch input is fenced by the original session generation and lease. The typing field exposes the phone keyboard and an explicit Enter button. Controls are at least 44 CSS pixels high and phone fields use 16px text. A WebKit check caught a white native select with unreadable text; explicit appearance/arrow styling fixes it. The profile pattern was also corrected for the current HTML regular-expression mode.

The MCP resource advances to `ui://personal-commands/browser/v3.html`, retaining v1/v2 aliases. Refreshing the plugin's tool metadata and opening a fresh panel is needed for a host that has cached the old iframe. Source deployment alone does not replace an already running iframe.

## Verification checkpoint

Windows connection suite: 123 tests, 112 passed, zero failures, 11 explicit skips. Focused UI/MCP tests: 14 passed. The exact baseline was re-attacked with the same event-handler tests. Additional cases cover unsafe addresses, duplicate opening taps, stable uncertain retries, late renewal after switching computers, peer disconnect without a reconnect fight, bfcache restoration, touch input after handback, Unicode addresses and host keyboard shortcuts.

Actual WebKit 26.6 with Playwright iPhone 15 emulation on Windows opened bare `google.com` through the real Internet relay on the installed Mac. An independent native observation confirmed `https://www.google.com/`, title Google, session `fc949551-c2f0-472c-ab99-aa725503ce49`. This is emulation, not physical Safari or the ChatGPT iOS app. Viewport width and document scroll width both measured 393px; address text measured 16px. Further live checks and publication evidence follow this checkpoint.

No native installation, Full/privacy/Stop setting, account, billing, cloud worker source, relay service or development VM lifecycle is changed by this repair. Broader FS-0 through FS-9, commercial reliability, physical iPhone and Claude gates remain open. No native GitHub CI is used.
