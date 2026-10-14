# Personal Commands — Master Product Plan

## North star

Personal Commands is a local-first remote-computing platform that lets a user access and control their own computers in three independent ways:

1. **Human Remote** — private screen, keyboard, mouse, files and terminal with no AI required.
2. **AI Control** — optional MCP / agent access when the user chooses.
3. **Automation** — local or scheduled workflows that do not require conversational AI.

AI is an optional client of Personal Commands, not a dependency of the product.

## Core promise

> Your computer, accessible anywhere — by you, by automation, or by AI when you choose.

## Product modes

### PRIVATE_HUMAN
Human-only remote access. AI and automation are denied screen, Accessibility, files, terminal, browser/apps, clipboard and input for the private session.

### HUMAN_WITH_AI
Human owns control. AI can be granted explicit scopes for observation or assistance.

### AI_AGENT
AI controls approved surfaces while a human may observe and take over.

### SHARED_CONTROL
Human and AI are connected, but only one input owner is active at a time. Human takeover always wins.

## Architecture

```
                        Personal Commands
                                |
              +-----------------+-----------------+
              |                 |                 |
         Human Remote        AI / MCP        Automation
              |                 |                 |
              +-----------------+-----------------+
                                |
                         Local Mac Agent
                                |
       +-------------+----------+----------+-------------+
       |             |                     |             |
     Files        Terminal              Browser/Apps    Screen
                                                     Native Helper
```

### Local agent
Node-based policy/orchestration layer:
- files
- Git
- terminal/processes
- browsers
- Mail
- Settings
- credentials
- downloads
- app updates
- audit
- session control
- MCP

### Native helper
Swift/macOS-native layer:
- ScreenCaptureKit
- display/window discovery
- pointer/keyboard/scroll injection
- Accessibility status
- local IPC
- future audio capture

### Human viewer
Responsive browser client first:
- live desktop
- keyboard/mouse/touch
- session mode
- control ownership
- reconnect
- file/terminal surfaces later
- PWA after browser behavior is validated

### Cloud control plane
Thin cloud layer only after local remote control works:
- account/device identity
- presence
- session authorization
- WebRTC signaling
- STUN/TURN credentials
- revocation
- push notifications

The cloud does not record or inspect screen media by default.

## Version plan

### v0.4 — Whole-Mac Agent
Current live validation.

### v0.5 — Human Remote Foundation
LAN-only, encrypted:
- Swift ScreenCaptureKit helper
- local viewer
- pointer/keyboard/scroll
- display mapping
- one-time pairing
- session/control leases
- PRIVATE_HUMAN enforcement
- kill-switch integration

### v0.6 — Secure Personal Remote
Use private networking first:
- Tailscale remote test
- iPhone over cellular
- reconnect/background behavior
- PWA installability
- performance telemetry
- private file transfer

### v0.7 — Personal Commands Cloud
Replace Tailscale requirement for normal users:
- account/device registration
- device presence
- WebRTC signaling
- direct P2P preference
- TURN fallback
- ephemeral viewer tokens
- device/session revoke

### v0.8 — Human + AI Collaboration
- AI observe scope
- AI control lease
- human takeover
- hand back to AI
- AI request assistance
- privacy barrier transitions
- active controller indicator

### v0.9 — Productization
- signed/notarized Mac installer
- auto-update system
- onboarding wizard
- permissions health
- crash recovery
- structured logs
- device management UI
- pricing/plan enforcement only if commercial testing begins

### v1.0 — Personal Commands
Release candidate:
- human remote
- optional AI
- automation
- PWA/web viewer
- remote files
- remote terminal
- session history
- device list
- privacy modes
- secure cloud connection

## Post-v1 platform expansion

### Windows agent
- screen capture
- input
- process/files/browser
- installer/update
- Windows credential vault

### Native iOS/iPadOS viewer
Build only if PWA limitations materially harm real use.

### Local AI
Optional local model for private workflows:
- local file summarization
- routine computer tasks
- basic screen reasoning
- no mandatory cloud AI

### Automation engine
- schedules
- event triggers
- local workflows
- condition watches
- user-defined actions

### Enterprise/self-hosted
Only after personal/SMB product-market evidence:
- self-hosted signaling/TURN
- organizations
- RBAC
- SSO
- audit exports
- compliance controls

## Product principles

1. AI optional.
2. Local-first authority.
3. Human takeover always wins.
4. Privacy mode is technical enforcement, not a UI promise.
5. Semantic control before blind mouse automation.
6. Direct P2P media before relay.
7. Cloud as control plane, not surveillance plane.
8. No silent recording.
9. Build for personal use first; commercial infrastructure follows evidence.
10. Every implementation round gets a post-build adversarial pass.

## Hard stop gates

- No public cloud remote-control rollout until v0.5 local control is reliable.
- No paid commercialization until installer/update/recovery are dependable.
- No "private" marketing claim unless PRIVATE_HUMAN is verified at the agent boundary.
- No enterprise claims before security and operational controls are independently reviewed.
- No native mobile app until PWA/browser limitations are measured in real use.
