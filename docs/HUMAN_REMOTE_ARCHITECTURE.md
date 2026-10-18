# Human Remote Architecture — v0.5+

> **Roadmap authority — 2026-10-15:** This is a target architecture, not deployed behavior. F08/F09 show privacy lifecycle gaps; PRIV-01/02 and REMOTE-01..06 track the remaining work. See [current gates](ROADMAP-REALIGNMENT-2026-10-15.md) and [status](ROADMAP-STATUS.json).

## Product principle

Personal Commands is a remote-computing platform with three optional clients:

```
Human UI        AI/MCP        Automation
    \             |             /
     \            |            /
             Mac Agent
```

AI is optional. Human remote access must continue to work with AI disabled.

## v0.5 local architecture

```
┌──────────────────────────── Mac ─────────────────────────────┐
│                                                              │
│  Komlan Agent (Node)                                         │
│  ├─ policy/session arbiter                                    │
│  ├─ viewer session server                                    │
│  ├─ audit metadata                                           │
│  ├─ filesystem / terminal / apps / MCP                       │
│  └─ IPC client                                               │
│          │                                                    │
│          ▼                                                    │
│  PersonalCommandsMacHelper (Swift)                           │
│  ├─ ScreenCaptureKit                                         │
│  ├─ display/window discovery                                 │
│  ├─ CGEvent input                                            │
│  ├─ Accessibility permission status                          │
│  └─ optional frame encoder                                   │
│                                                              │
└─────────────────────┬────────────────────────────────────────┘
                      │ LAN viewer session
                      ▼
                Browser / PWA
                ├─ live desktop
                ├─ pointer
                ├─ keyboard
                ├─ scroll
                ├─ session controls
                └─ AI privacy state
```

## Process boundaries

The existing Node agent remains the policy authority.

The Swift helper does not decide whether an operation is authorized. It exposes narrow native capabilities over local IPC.

Preferred helper IPC:
- Unix domain socket under protected local state, or
- child-process framed protocol over stdin/stdout for earliest prototype.

No native helper port should listen on the LAN.

## Capture

Use ScreenCaptureKit for:
- display enumeration
- window enumeration
- continuous display capture
- cursor inclusion configuration
- frame metadata

Capture output should be represented internally as a `FrameSource`.

`FrameSource` must not know whether frames are delivered by:
- JPEG/WebSocket
- WebRTC
- future native client

This prevents the v0.5 LAN transport from becoming an architectural dependency.

## Input

Viewer emits normalized input events rather than raw Mac pixel assumptions.

Examples:

```json
{"type":"pointer.move","x":0.52,"y":0.41,"display_id":"..."}
{"type":"pointer.button","button":"left","state":"down","x":0.52,"y":0.41}
{"type":"scroll","dx":0,"dy":-44,"unit":"pixel"}
{"type":"key","code":"KeyA","state":"down","modifiers":["meta"]}
```

The agent validates the active control lease and forwards accepted events to the Swift helper.

The helper converts normalized coordinates to the selected display's real coordinate space.

## Viewer authentication in v0.5

Even on LAN, never expose an unauthenticated remote desktop.

Flow:

1. User enables Remote View locally.
2. Agent creates a cryptographically random short-lived session token.
3. UI displays pairing URL / QR code.
4. Viewer presents token once.
5. Agent exchanges it for an in-memory session credential.
6. Pairing token becomes unusable.
7. Session expires or can be revoked immediately.

No permanent password is required for the personal prototype.

## Session arbiter

Only one actor owns the control lease at a time:

```
none
human
ai
automation
```

Rules:
- Human takeover always wins.
- Entering Private Human mode immediately revokes AI/automation leases.
- AI cannot silently regain control after human takeover.
- Returning control to AI requires an explicit transition.
- Viewer loss does not automatically grant control to AI.

## Cloud evolution

v0.7 adds:

```
Mac ── outbound WSS ──> Personal Commands Cloud
                           │
                           ├─ device presence
                           ├─ auth/session tokens
                           ├─ signaling
                           └─ TURN credentials
                                  │
                   WebRTC P2P when possible
                                  │
                               Viewer
```

The signaling service does not receive decrypted media in the normal P2P path.

TURN is fallback transport, not video storage.

## Explicit non-goals for v0.5

- multi-user organizations
- billing
- public account system
- screen recording
- cloud video storage
- microphone/camera
- unattended OS-login/FileVault bypass
- commercial TURN deployment
- native iOS client


## Transport security requirements

v0.5 is local-first, not plaintext-first.

The viewer/control connection must use an encrypted channel. Acceptable development paths include HTTPS/WSS with a locally trusted development certificate or an encrypted private network. Never send screen frames, pairing tokens, session credentials, keyboard events, or clipboard data over plain HTTP/WebSocket.

Validate:
- Host
- Origin
- session credential
- session expiry
- control-lease epoch

Reject cross-origin WebSocket upgrades by default.

The viewer must not persist the session credential in localStorage. Prefer an in-memory credential or a Secure/HttpOnly/SameSite session cookie where the deployment shape supports it.

## Lease epoch

Each control lease has a monotonically increasing `lease_epoch`.

Every input event includes the epoch that authorized it.

When ownership changes or a session is revoked:
1. increment the epoch;
2. discard all queued events from the previous epoch;
3. send synthetic releases for held keys/buttons;
4. only then allow the new owner to inject input.

This prevents delayed AI or stale viewer input from executing after a human takeover.

## Private Human transition barrier

Switching to PRIVATE_HUMAN must do more than block future MCP calls.

The agent must:
- revoke AI/automation control leases;
- invalidate queued AI input;
- terminate AI screen/Accessibility observation streams;
- stop delivery of new filesystem/terminal/browser/app results to AI for the private session;
- reject new AI tool executions until the mode changes again.

Long-running local processes do not need to be killed automatically, but their output must not continue streaming to AI while Private Human mode is active.

## Display coordinate model

For each display, report:
- stable display identifier for the session;
- global macOS origin in points;
- width/height in points;
- width/height in capture pixels;
- backing scale factor;
- rotation.

Viewer pointer coordinates remain normalized 0..1. The native helper resolves them against the selected display metadata immediately before injection.

## Disconnect hygiene

On viewer disconnect, expiry, kill switch, or takeover:
- release every held modifier key;
- release every held mouse button;
- clear pending text composition;
- discard queued input;
- end capture unless another authorized viewer still needs it.

## Local visibility

While a remote viewer is connected, the Mac should display an obvious local status indicator. A later native menu-bar item is preferred; the first prototype may use a persistent agent status surface, but silent capture is not an acceptable default.

## Privacy persistence clarification — 2026-10-15

A transport session expiring, disconnecting or being revoked must not implicitly end Private Human. Store the privacy latch independently and require an explicit authenticated owner handback. Local marker changes and remote mode changes must converge on one privacy generation. Human requests require their own authenticated actor path; a human client ID string alone cannot bypass AI denial. These are OPEN acceptance requirements, not present guarantees.
