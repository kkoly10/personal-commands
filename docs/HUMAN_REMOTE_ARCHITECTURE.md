# Human Remote Architecture — v0.5+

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
