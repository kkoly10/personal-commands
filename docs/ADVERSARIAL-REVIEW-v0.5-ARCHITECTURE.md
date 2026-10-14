# Adversarial Review — v0.5 Human Remote Architecture

This pass attacks the proposed human remote-control design before implementation.

## Findings fixed in the architecture

### 1. Plain LAN transport was not acceptable
A one-time pairing token does not protect screen/video/input if the transport itself is plaintext. The architecture now requires encrypted viewer/control transport.

### 2. Mode switching had a race
Simply denying future AI calls is insufficient. AI input or result streams authorized just before PRIVATE_HUMAN could execute or reveal data afterward. Mode transitions now create a new policy/session epoch and act as a barrier.

### 3. Human takeover could still execute stale AI input
Queued events needed an authorization generation. Every input event now belongs to a control-lease epoch; old-epoch input is discarded.

### 4. Disconnect can leave modifier keys or drag state stuck
Browser disconnect/unload is not reliable. The agent/helper now must track held keys/buttons and synthesize releases on disconnect/revoke/takeover/kill switch.

### 5. Multi-monitor mapping was underspecified
macOS displays can have negative global origins, Retina scaling and rotation. The protocol now requires point/pixel sizes, origin, scale and rotation; viewer input remains normalized.

### 6. Pairing/session credentials could become persistent bearer secrets
Pairing tokens are now specified as high entropy, short-lived, single-use and rate-limited. Session credentials must not be persisted in localStorage.

### 7. Viewer endpoint could be abused cross-origin
The local viewer service must validate Host/Origin and session authorization for upgrades/requests.

### 8. Flooding could exhaust input/frame queues
Both input and frame paths require bounded queues, rate limits and backpressure.

### 9. Silent remote capture is a poor default
The Mac must visibly indicate an active remote-view session.

### 10. "No frame recording" needed to be explicit
Screen frames are memory-only by default. Debugging must not quietly write frames to disk.

## Risks intentionally deferred

### WebRTC
v0.5 may use an encrypted framed-JPEG/WebSocket transport to prove the control loop. WebRTC remains the target before public-cloud commercialization.

### TURN/cloud
Deferred until local control is reliable and then tested through a private network.

### Native iOS app
Deferred until PWA/browser limitations are observed in real use.

### Login/FileVault screen
The agent cannot be assumed to operate before the user's macOS session is available. Do not design around bypassing FileVault or OS authentication.

## Implementation attack list

After Codex implements v0.5, reproduce attacks against:
- missing/invalid/reused pairing token;
- stolen/replayed session credential;
- cross-origin requests/upgrades;
- unencrypted connection attempt;
- expired session;
- stale lease-epoch input;
- human takeover while AI input is queued;
- PRIVATE_HUMAN while AI stream/tool is already active;
- disconnect while Command/Option/Shift or mouse button is held;
- rapid resize and coordinate remapping;
- negative-origin second display;
- frame/input flood;
- reconnect after kill switch;
- capture persistence search on disk;
- AI reconnect attempt during PRIVATE_HUMAN.

Every reproduced issue gets a regression test before the architecture is considered ready for v0.6.
