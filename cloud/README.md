# Personal Commands Cloud — deferred until v0.7

Do not provision production cloud infrastructure during v0.5.

## Why the cloud exists

A commercial user should install the Mac agent and click Connect without configuring:
- router port forwarding
- dynamic DNS
- SSH tunnels
- local IP addresses

The cloud eventually provides:
- account/device identity
- device presence
- session creation
- short-lived viewer authorization
- WebRTC signaling
- ICE server configuration
- TURN credentials
- device/session revocation

## What the cloud should NOT do by default

- record screen video
- retain screenshots
- OCR remote sessions
- inspect documents
- forward screen content to AI
- become the normal media path when direct P2P is available

## Media path

Preferred:

```
Mac <──────── WebRTC encrypted P2P ────────> Viewer
  \                                         /
   +------ signaling via cloud control -----+
```

Fallback:

```
Mac <──────────── TURN relay ────────────> Viewer
```

TURN forwards media; it does not become a recording service.

## Development progression

v0.5: LAN only.

v0.6: remote personal testing through a private network such as Tailscale.

v0.7: our own signaling/auth/TURN control plane.

This sequencing lets us debug screen capture and input separately from public networking.
