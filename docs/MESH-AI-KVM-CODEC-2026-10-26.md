# Mesh live desktop codec research — SCOPE-069

**State:** isolated source prototype. It is not an MCP tool, not deployed, not installed and not qualified on a live Mesh session. The existing MeshCentral web viewer is a separate human path.

## Requested outcome and observed source

The owner wants an AI agent to observe and control an enrolled Windows desktop through the DigitalOcean MeshCentral relay even when that PC's Personal Commands AgentRuntime worker is down. A connected human MeshCentral viewer already receives a live p=2 desktop feed. MeshCentral's [architecture](https://github.com/Ylianst/MeshAgent/blob/master/docs/Architecture.md) documents the WebSocket relay, and its [browser desktop module](https://github.com/Ylianst/MeshCentral/blob/master/public/scripts/agent-desktop-0.0.2.js) consumes binary screen-size and JPEG tile commands while encoding mouse/key packets. The [WebSocket transport](https://github.com/Ylianst/MeshCentral/blob/master/public/scripts/agent-redir-ws-0.1.1.js) describes the p=2 handshake, framing, fragmentation and optional WebRTC handoff. Both files were independently extracted from the published `meshcentral@1.3.1` npm tarball, the version observed on the DigitalOcean server; normalized line-ending SHA-256 hashes are `5d8537d9b877861a80eedab2deee99afdc6e4399c908a5800d02490c1ef0b137` (desktop) and `deba06f901e1ae1caf3d5739bd5b49e707573584bb95bb75439fcd5805071637` (transport), identical to the official repository files read for the design. This is versioned source evidence, not a live session test of our code.

Personal Commands currently exposes `mesh.recovery.call` through Mesh p=14 to the native AgentRuntime listener. That path applies fresh Stop, Private and Full Control checks and returns a native tool receipt, but it fails when the listener/worker is absent. Its dynamic device locator also uses that p=14 listener. The human p=2 viewer does not invoke Personal Commands' local policy or its exact-device proof. A cloud-only preliminary check would race a later Stop or Private action. Therefore the codec below is deliberately **not registered in MCP or connected to MeshCentral**.

## Proposed slice and design challenge

The narrow first slice parses Mesh p=2 WebSocket packets, reconstructs JPEG tiles in memory, refuses incomplete screens, and encodes named mouse/key actions. A future AI route would take bounded frame samples from this stream and return actual image content, then verify input effects by another fresh observation. The model does not automatically perceive an unbounded video stream: each tool result supplies discrete images, potentially several over time. A live human browser viewer can remain continuous independently.

Before implementation the design was challenged on: forged/trailing packets, partial/jumbo packets, stale tiles after resize, falsely claiming a partial screen is complete, corrupt JPEGs, high-resolution memory, image size to MCP, arbitrary raw input, duplicate effects after a lost reply, device-ID confusion, local Stop/Private changes after a cloud preflight, and simultaneous human input. The bounded codec handles the packet/image cases. The policy and session cases remain unresolved and prevent tool exposure.

## Implemented isolated source

- `cloud/connection/src/mesh-kvm-codec.mjs`: one-packet-per-WebSocket-message decoder with bounded fragmentation and jumbo-wrapper support; JPEG tile/frame assembler with exact pixel coverage, resizes, image validation, in-memory Sharp compositing and a 2 MiB sampled JPEG result cap; named mouse click/move and key packet encoders. No URL, credential, Mesh session or MCP registration is present.
- `cloud/connection/tests/mesh-kvm-codec.test.mjs`: synthetic source-shaped tile/framing tests, positive full image/readback, change and resize cases, incomplete and malformed input rejection, jumbo fragmentation, exact encoded input bytes, and high-entropy image output budget.
- `sharp` is pinned as an image codec, not a workflow framework.

The first executable run had two real defects: Sharp's blank-canvas constructor rejected an extra options argument; after that fix, `blend:'source'` cleared unrelated pixels and produced black images. Both were corrected, and pixel readback now checks both halves and later replacement of the frame. A second adversarial run found malformed jumbo wrappers could remain pending; that is now rejected immediately. A noisy 2048×2048 full frame over the result budget is refused instead of truncated.

Fresh isolated checks on Node 24.19.0: codec tests **6 passed / 0 failed**, complete cloud test **374 passed / 12 explicitly skipped / 0 failed**, roadmap integrity **passed**. The first cloud run had four module-load failures because the fresh worktree lacked pinned `agent/node_modules`; `npm ci` in `agent/` supplied its declared dependencies and the entire cloud suite then passed. The [source-bound acceptance record](evidence/2026-10-26/mesh-ai-kvm/acceptance.json) lists exact hashes and retains these original failures. No native Windows or actual p=2 AI transport test was run for this source-only slice.

## Still required before a worker-dead AI tool

1. An **independent target-local owner-control guard** must remain alive when AgentRuntime is down and check Stop, Private and Full Control for every forwarded frame and input. It must close the session immediately on Stop/Private, with tested fail-closed behavior under guard crash, race and stale state. This is not a new per-command owner approval. Cloud-only polling or MeshCentral account permission is insufficient.
2. Exact PC UUID→Mesh node binding must survive worker loss. Today's dynamic HMAC locator depends on p=14 AgentRuntime. The two static mappings are not a general solution. An independent signed enrollment record or equivalent attestation is required for new nodes, with clone/rebind/revocation tests.
3. A bounded authenticated p=2 transport must negotiate one target/session, verify Mesh scope and agent presence, reject session swap and stale frames, audit frame/input metadata without storing pixels or credentials, and reconcile uncertain input effects without blind replay.
   It must explicitly negotiate JPEG; the codec does not yet support PNG/WebP tile modes. Screens larger than 3840×2160 and sampled images over 2 MiB deliberately fail instead of silently truncating.
4. Native Windows and ChatGPT tests must show real frame decoding, policy transitions, connected/unconnected worker cases, input readback, loss/reconnect and human interaction. This commit has only disposable synthetic codec tests. It makes no worker-dead AI control or live-video-to-model claim.

**Source of truth:** `docs/ROADMAP-STATUS.json` keeps worker-dead AI KVM open. This slice does not change installed Windows agents, MeshCentral/DigitalOcean, credentials, permissions or production browser sessions.

## Independent source follow-up

An independent review of the first codec commit reproduced false completion from a directly submitted tile with `x=-1`: a 2×2 tile over a 2×2 screen returned `complete:true` and a JPEG snapshot despite leaving one column unseen. The packet decoder emits unsigned coordinates, but the public frame assembler accepted an event object without requiring nonnegative coordinates. The assembler now rejects negative `x` or `y` before touching the coverage map. A regression rejects both directions and confirms a failed frame cannot emit a snapshot. Focused tests pass 7/7; the complete cloud suite passes 375 with 12 declared skips; roadmap integrity passes. This is still source-only qualification; it does not imply live Mesh transport or AI control.
