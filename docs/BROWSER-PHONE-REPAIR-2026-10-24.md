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

The new event-handler regression suite run against the original UI module fails all eight test cases, including the exact `Invalid URL` reproduction. Its bounded DOM/relay fixture proves handler wiring and races, not live media or Safari. Raw local TAP remains ignored under `output/browser-cloud/phone-exact-baseline-red.tap`.

## Implementation and second adversarial pass

One address parser is shared by Open and Go/Enter. It normalizes hostnames and ports, supports explicit HTTP(S), Unicode domains and loopback addresses, and gives readable errors. Unsupported schemes, embedded credentials, whitespace and backslashes are rejected before dispatch. Go opens a browser when the selected computer has no binding. New controls distinguish that state from a disconnected existing browser.

Restored tool results request fresh hidden viewer metadata for their exact session; persisted page restores renew that same binding. Manual reconnects are serialized and generation fenced. A disconnected peer is not automatically reclaimed. Existing operation IDs remain stable for uncertain opening retries, and no input or opening is replayed during view renewal.

Touch taps map to the remote viewport, swipes scroll that viewport, compatibility clicks are suppressed, and touch input is fenced by the original session generation and lease. The typing field exposes the phone keyboard and an explicit Enter button. Controls are at least 44 CSS pixels high and phone fields use 16px text. A WebKit check caught a white native select with unreadable text; explicit appearance/arrow styling fixes it. The profile pattern was also corrected for the current HTML regular-expression mode.

The MCP resource advances to `ui://personal-commands/browser/v3.html`, retaining v1/v2 aliases. Refreshing the plugin's tool metadata and opening a fresh panel is needed for a host that has cached the old iframe. Source deployment alone does not replace an already running iframe.

## Verification checkpoint

Windows connection suite: 123 tests, 112 passed, zero failures, 11 explicit skips. Focused UI/MCP tests: 14 passed. The exact baseline was re-attacked with the same event-handler tests. Additional cases cover unsafe addresses, duplicate opening taps, stable uncertain retries, late renewal after switching computers, peer disconnect without a reconnect fight, bfcache restoration, touch input after handback, Unicode addresses and host keyboard shortcuts.

Actual WebKit 26.6 with Playwright iPhone 15 emulation on Windows opened bare `google.com` through the real Internet relay on the installed Mac. An independent native observation confirmed `https://www.google.com/`, title Google, session `fc949551-c2f0-472c-ab99-aa725503ce49`. This is emulation, not physical Safari or the ChatGPT iOS app. Viewport width and document scroll width both measured 393px; address text measured 16px. Further live checks and publication evidence follow this checkpoint.

No native installation, Full/privacy/Stop setting, account, billing, cloud worker source, relay service or development VM lifecycle is changed by this repair. Broader FS-0 through FS-9, commercial reliability, physical iPhone and Claude gates remain open. No native GitHub CI is used.

## Deployed acceptance

Code commit `4a37564a61feb7a19aea5143d2d872ed02959fd6` passed the full connection suite on Windows (112/123 passed, 11 skips), actual Mac (129/138 passed, 9 skips; local PostgreSQL exercised) and actual unprivileged Linux worker (112/123 passed, 11 skips). There are zero failures. The nine opt-in live database cases remain skipped everywhere; Windows/Linux additionally skip two disposable local PostgreSQL cases. Node versions are 24.15.0 on Windows/Linux and 26.7.0 on the Mac; the latter is outside the package's Node 24 engine, so the Node 24 runs are retained separately.

The iPhone-emulated WebKit panel opened the Windows executor with bare `example.com`; native observation independently verified its URL. On the Mac, a real WebKit touch tap selected the owned test form's Note field, the typing field relayed `Phone repair — café 日本語`, and the new Enter button submitted it once. A separate Mac HTTP read returned exactly one write and the exact text. Handback, reconnect and switching Windows back to Mac preserved that single write. The readable select, 393px layout without horizontal overflow, and real captured Mac viewport are shown in the [WebKit screenshot](evidence/2026-10-24/browser-phone/phone-webkit.png). Touch swiping is covered by the UI handler fixture; physical iPhone swiping is not claimed. The original emulated run logged inline-style CSP messages and the old pattern warning; no CSP preference was weakened, and rendering/input passed. The final HTML pattern has the required escaped dash.

Staged deployment `dpl_BSUWBMPpjYmTngxPgPBR7kNWbPno` was promoted to the permanent production address after source/resource/CSP/MCP/executor checks. Production served the exact v3 resource hash `704e68cf0781c94dcda3843cadfeddcc518829aa48cb67d2fbf5cb49867d18eb`. All three real executors reported online with media available; live WSS frames from the unchanged cloud owner session arrived in 529ms during the production check. That operator check alone is not a ChatGPT rendering claim.

The existing private plugin's Refresh tools button was used in signed-in Mac Chrome. A [fresh actual ChatGPT conversation](https://chatgpt.com/c/6adc1fc3-ac5c-83ea-93be-eea4439534b6) rendered v3, including the new Enter control. The actual conversation was reloaded, and the panel renewed the restored ticket and reconnected without another opening or navigation. Actual Take control and Return to agent succeeded after reload. Independent native status retained cloud session `1fa63609-64a8-4a56-859a-5c589ace7bc5`, PID 26084, original URL/document generation and agent control at lease 3. That clean owner browser remains available in the linked chat. A second phone viewer can disconnect the desktop viewer under the existing single-viewer transport; automatic peer-reclaim loops were deliberately avoided.

Mac/Windows trial sessions were closed. Mac browser PID 63601 and fixture PID 63716, plus Windows browser PID 15912, were independently absent afterward. Only the test fixture was stopped; the owner cloud session, development server, worker, relay, Caddy, enrollment and SSH key remain. A native focus request made during promotion had an unconfirmed response; a subsequent read-only snapshot confirmed the intended personal Chrome window before further UI actions. The fresh-chat link is the user handoff; an old cached iframe still requires a new panel.

Machine-readable source-bound results and explicit limitations: [acceptance.json](evidence/2026-10-24/browser-phone/acceptance.json). Physical iPhone/ChatGPT iOS qualification remains open.
