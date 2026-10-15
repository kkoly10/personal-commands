# Personal Commands — Next Layer Implementation

## Decision

The next major layer is **v0.5 Human Remote Foundation**.

Do not provision commercial cloud infrastructure yet. First prove the complete human-control loop locally on the real Mac:

```
Mac screen -> browser viewer -> human input -> Mac
```

The existing v0.4 agent remains the control/automation core. v0.5 adds a human remote-control surface beside MCP rather than making remote viewing an AI-only feature.

## Version sequence

### v0.4 — Whole-Mac agent
Status: current implementation / live Mac validation by Codex.

Core:
- filesystem
- Git
- terminal/processes
- Safari/Chrome
- Mail
- Settings
- Keychain-backed credential fill
- downloads/app management
- macOS Accessibility/UI control
- MCP
- kill switch / audit / policy

### v0.5 — Human Remote Foundation
No external cloud dependency.

Build:
- native macOS screen-capture helper
- display/window discovery
- local browser viewer
- low-latency frame transport abstraction
- pointer / scroll / keyboard input
- session controller / takeover rules
- Private Human mode
- local one-time pairing token
- connection health / reconnect
- local-only audit metadata

Goal:
> From another device on the same LAN, view and control the Mac reliably without exposing the session to AI.

### v0.6 — Secure Personal Remote
Use a private network first (Tailscale recommended for development) before building our own public control plane.

Goal:
> Control the Mac from an iPhone over cellular with no router configuration.

### v0.7 — Personal Commands Cloud
Build the commercial-grade connection layer:
- device registration
- presence
- session signaling
- ephemeral viewer tokens
- WebRTC ICE
- STUN
- TURN fallback
- device revocation

The cloud is a **thin control plane**. It must not store screen video by default.

### v0.8 — Human + AI Collaboration
Add:
- AI watches a human session only when explicitly allowed
- human can pause/preempt AI
- AI can request takeover
- human can hand work back to AI
- AI access can be revoked without terminating the human session

### v1.0 — Personal Commands
Human remote control + optional AI + automation as separate clients of the same computer agent.

## v0.5 implementation rule

Separate the capture source from the transport from day one:

```
ScreenCaptureKit -> FrameSource -> Transport -> Viewer
```

The first LAN build may use a simple framed-JPEG/WebSocket transport to accelerate real-device validation. The interfaces must allow the transport to be replaced by WebRTC without rewriting capture or input.

Do not couple the product to a particular AI provider or to MCP.

## Definition of done for v0.5

- Another browser on the same LAN can connect using a short-lived pairing token.
- Viewer shows a selected Mac display with acceptable interactive latency.
- Mouse movement/click, scrolling, keyboard, modifier keys and text entry work.
- Coordinate mapping remains correct when the viewer is resized.
- Session survives transient network loss and reconnects.
- Multiple-display metadata is correct.
- Human can enter Private Human mode and the Mac agent rejects AI screen/files/terminal/UI access for that session.
- Human takeover preempts any AI control lease.
- No screen frames are written to disk by default.
- Kill switch immediately stops remote input and capture.
- Post-implementation adversarial review is completed and regression tests cover reproduced failures.


## v0.5 security/reliability corrections from architecture adversarial pass

- No plaintext remote desktop session is acceptable, even on LAN. Use HTTPS/WSS with a development certificate or another encrypted private-network path. If secure transport is not established, remote view does not start.
- Pairing tokens must be high entropy, short lived, single use, rate limited, and never stored in browser localStorage.
- Viewer session credentials remain in memory and are revoked on disconnect/expiry.
- A visible Mac-side indicator must show when screen sharing is active.
- Every input event carries the current control-lease epoch. Events from an older lease are discarded immediately.
- On disconnect/revoke/takeover, synthesize key-up/mouse-up for held inputs so Command/Option/Shift or mouse buttons cannot remain stuck.
- Private Human transition is a barrier: revoke AI capabilities, invalidate queued AI input, close AI screen/AX streams, and prevent in-flight responses from exposing new private-session data.
- Input/frame queues must be bounded with rate limits/backpressure.
- ScreenCaptureKit display metadata must include macOS global origin, point size, pixel size, scale factor, and rotation so Retina/multi-monitor/negative-origin layouts map correctly.
