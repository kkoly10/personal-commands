# Browser address and view reliability follow-up

SCOPE-041 continuation after main `660fc63d3ebee04716b70ef815e5ba83f83733cd`. The owner's new iPhone screenshot shows a missing address row, a dimmed last picture and a disconnected view. The requested outcome is persistent navigation, more complete interaction testing and a TinyFish comparison. Preserve native releases, account configuration, owner sessions and the existing $18/month development server.

## Research and comparison

The installed TinyFish tool was attempted without profiles or Vault against its public documentation. The first request was rejected before starting because the optional step cap requires beta access. Removing that self-added option produced a wallet-out-of-funds response, also before starting. The owner explicitly chose no payment and asked for demos/publications instead. No paid run, profile, login or top-up was created. Its live ChatGPT/iPhone controls remain unobserved.

The official [preview demonstration](https://docs.tinyfish.ai/live-preview) shows a streamed browser and documents a watch-only iframe whose URL may stop working when the run ends. Its [profile setup guide](https://docs.tinyfish.ai/agent-api/browser-context-profiles) documents completing sign-in before saving browser state. The installed MCP setup tool separately advertises a human setup URL. The [profile publication](https://tinyfish.chat/blog/tinyfish-browser-context-profiles) describes reusable authenticated state, including isolated readers and one writer. The public [MCP repository](https://github.com/tinyfish-io/tinyfish-mcp-server) forwards the hosted service; it does not disclose that hosted widget implementation. These are published contracts, not a live mobile audit.

| Experience | TinyFish publication | Personal Commands follow-up |
| --- | --- | --- |
| Watch agent work | Streaming preview tied to a run | Current exact computer/session picture |
| Human sign-in | Dedicated setup browser, then save completed state | Take control in the same browser, then explicit Done |
| Continue later | Restore a saved Browser Context Profile | Retain the native profile on its computer and resume the same session |
| Mobile controls | Live phone controls unverified in this comparison | Address row remains present with the Type tray open |
| Interrupted viewing | Preview lifetime is documented; automatic mobile recovery unverified | Bounded same-view reconnect and proactive ticket renewal |

The useful pattern is clear ownership and continuity: show the browser, let the person finish the manual step, and resume verified authenticated state. This pass retains per-computer profiles. It does not transfer Mac cookies to Windows/cloud or build TinyFish's parallel profile writer model.

## Serial adversarial findings and fixes

1. ADDRESS-A01 — CODE_DEFECT. V8 deliberately hid `#address` for compact fullscreen height, including typing. A rendered 393×500 reproduction returned `display:none` with More closed. That rule is removed. Navigation precedes Advanced options; Send shares a row with the draft so the primary controls fit without hiding the address.
2. ADDRESS-A02 — INTEGRATION_GAP. Relay tickets expire after ten minutes and the UI did not renew them proactively. The client now renews the exact viewer one minute before expiry. A live composition/input transaction can finish first; no browser opening, navigation, controller transfer or credential export is added.
3. ADDRESS-A03 — INTEGRATION_GAP. Interrupted sockets, stale pictures and returning visibility lacked bounded automatic recovery. Recovery now targets the same executor/session, allows at most three automatic attempts per minute and stops for hidden/offline views, account changes, definite closure or target changes. Unknown input is never replayed. Automatic reconnection clears unsent drafts and says so. The native human lease remains authoritative.
4. ADDRESS-A04 — CODE_DEFECT found after implementation. The first 852×393 typing render still overflowed by 12 px because the page stage retained padding despite zero minimum height. Removing that compact-stage padding makes scroll height equal 393, with Go ending at y=174, Done at y=226 and Send at y=276, above the y=281 composer boundary. The 320×393 rerun also fits with the address visible.
5. ADDRESS-A05 — CODE_DEFECT found in the second lifecycle review. A hidden `pageshow` could reconnect immediately, while a viewer stopped by `pagehide` could remain stopped on a later visibility return without `pageshow`. The failing regression now passes: hidden restoration stays quiet, visible restoration resets only the viewer lifecycle and renews the same binding through its bounded retry policy.
6. ADDRESS-A06 — CODE_DEFECT found in the concurrency review. Two active panels could fight for one native media attachment if both automatically reclaimed an executor-disconnected connection. The failing regression now passes: close code 1012 pauses automatic recovery, including later online/visibility events, until an explicit Reconnect. Transient code 1006 and ticket expiry retain bounded recovery. The current protocol cannot distinguish every backend interruption from a superseded view, so this case deliberately remains manual and is explained visibly.

Sanitized relay logs in the owner's screenshot time window show two iPhone connections authenticating, then closing with code 1006 after about 82 and 31 seconds. This establishes interruption, not its network/OS cause; it does not establish ticket expiry as the screenshot's cause. No service restart or change to ticket lifetime is part of this repair.

## Flow checks

1. **Enlarge and navigate — corrected.** The address stays rendered in short, narrow and landscape views. Go normalizes and dispatches the chosen address. Header/menu and footer secondary controls scroll inside the host's protected rectangle.
2. **Type and keys — verified in the controlled host.** Send, Next, Enter, Show/Clear, More/Advanced, Zoom/Fit and Hide keyboard were clicked. Clearing and closing enlargement send no website input; Close retains ownership and an unsent draft. The source regression also checks exact draft preservation. One first click immediately after a viewport change was unconfirmed; inspection found a visible enabled target and no script error, and the settled control passed. This is retained as a rendering/tool-timing limit, not silently classified as a fixed application bug.
3. **Renew/reconnect — verified in the real AppBridge fixture.** A near-expiry synthetic ticket caused an additional renewal with no input/control calls. Terminating the owned test socket caused exactly one further renewal; input count remained one and no continuation was sent. The view returned under human control with its address present.
4. **Done — verified.** Exactly one explicit Done continuation returned the same controlled session to the agent and restored inline presentation. Reconnection and closing enlargement sent no continuation.
5. **Installed Mac and Windows relay paths — verified with owned forms.** Separate profiles on each installed device received real Internet frames, saved a Unicode note once with independent server readback, retained human control through disconnect, denied premature agent input, accepted explicit handback and allowed semantic continuation. Only those two owned sessions were closed. Existing workspace and cloud profiles remain preserved. These checks exercise the current relay/native path, not the new phone widget or real third-party sign-in.
6. **TinyFish — publication comparison completed; live plugin test not started.** Accepted captures show its published preview and profile save guide. No live mobile interaction claim is made.

Final application source is `299e76cb700569aa2c5ef8906f87a3152717240e`. Both generated-asset checks and complete local serial suites pass: Windows 251/265 with 14 skips, Mac 272/284 with 12 skips, Linux 250/265 with 15 skips; zero failures. Environment/platform-gated database, companion and Windows trust/NSIS checks remain explicit skips. [The source-bound receipt](evidence/2026-10-24/browser-address/acceptance.json) retains log hashes, geometry, controlled events, native Mac/Windows receipts and cleanup. GitHub CI is neither used nor awaited.

Deployment `dpl_CsqK24eyhTDhiFdoaUcWWjqK5cy2` was staged, verified and promoted. At 2026-10-24T16:34:14Z the [permanent service](https://personal-commands-connection.vercel.app) returned v9 with SHA-256 `156c4499176c7108913bb01faa1e30763aa2676a18493e2b1e3001a283b802ef` on `/mcp`, `/mcp/hub` and `/mcp/browser`. V7/v8 aliases returned the same current resource; all v1–v8 aliases pass the local MCP test. All three existing executors reported ready. The saved cloud browser, Supabase email entry, account mismatch/closed-viewer guards and current 0622e00860d5 Windows download were preserved. These probes attached no owner viewer and dispatched no browser opening, navigation or third-party login. Existing rendered panels can keep old JavaScript; a fresh panel loads v9.

The two owned native test profiles were independently read back as closed, while both existing workspace profiles remained ready. Their local fixture servers exited, the preview listener was stopped, temporary viewport override was reset and owned browser tabs were closed. Logs and owned remote source worktrees are retained. The paid development server and owner cloud profile were not restarted or closed.

![Final local mobile layout fixture with a persistent address row](evidence/2026-10-24/browser-address/mobile-layout.jpg)

This accepted image is a local AppBridge layout fixture using a captured owned test page, not a physical phone or a currently attached native browser. Recovery/handback transitions are backed by DOM/event receipts; not every transient state has a screenshot. TinyFish publication captures and a step-by-step local report are retained with the task artifacts.

## Remaining acceptance boundaries

Physical iPhone v9 keyboard/host geometry, independent customer onboarding, real third-party authentication, native full-stack/commercial gates, coordinate-aware scroll and native viewport resizing remain open. Synthetic host rendering is not iOS WebView acceptance. Native relay tests are not actual ChatGPT/iPhone button tests. No new authentication provider, permission gate, signing claim, native installation or paid infrastructure is introduced.
