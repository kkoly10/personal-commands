# Browser implementation contract

All interfaces in this document are **proposed**, not installed tools or routes. The [recon/architecture](BROWSER-RECON-AND-ARCHITECTURE-2026-10-22.md), [endpoint inventory](evidence/2026-10-22/browser-endpoint-contract.json) and [serial review](BROWSER-SERIAL-REVIEW-2026-10-22.md) define authority and qualification. Preserve existing browser.*, devices.* and task.* compatibility.

## MCP surface

Register one `ui://personal-commands/browser/v1.html` resource using the current MCP Apps helpers and `text/html;profile=mcp-app`, plus `_meta.ui.resourceUri` on the opening tool. Register it on the existing `/mcp` and `/mcp/hub` surfaces, with optional `/mcp/browser` for specialists. Updating a tool result into a JSON string is insufficient; preserve content, structuredContent and UI-specific metadata as separate protocol fields. Update the private plugin connection/catalog workflow as part of implementation, then verify the actual host's discovery. Do not repoint a fixed-device connection at the cloud.

| Model-facing proposed tool | Contract |
| --- | --- |
| `browser.executors` | Read available local devices and logical cloud executor; distinguish ready, dormant, provisioning and unavailable. Include actual capability profiles. |
| `browser.profiles` | Read prepared profiles and account/team/project binding metadata for the requested executor. No raw cookies, keyrings or browser passwords. |
| `browser.session.open` | Stable operationId; execution local/cloud; exact deviceId for local; profileId; desired URL; explicit recovery policy; create logical session/run or return the existing matching outcome. |
| `browser.session.status` | Current session/run/generation, actual worker, controller, pending/unknown operations, capability/readiness and last verified checkpoint. |
| `browser.session.observe` | Fresh page/DOM/accessibility observation with pageId, document/target generation, observationId, completeness and selected URL. Page content is untrusted task data. |
| `browser.session.act` | One typed navigate/click/type/select/key/scroll/upload/download operation with stable operationId and fresh target/observation binding. Return dispatch/effect evidence separately. No arbitrary protocol command supplied by webpage content. |
| `browser.session.recover` | Idempotent explicit local/cloud transition under the run's policy; reserve generation, reconcile old effect, rebind prepared profile/account and return new targets/status. Never replay a whole action list. |
| `browser.session.close` | Stop this session's work and viewer connections, release held input/profile ownership and settle artifacts. Preserve retained profile and uncertain receipts. VM cleanup is reconciled separately. |
| `browser.artifact.read` | Bounded owner-bound artifact metadata/chunks with file digest and continuation. Explicitly requested transfers only; keep existing filesystem/download tools for local-device destinations. |

UI bridge operations: `browser.viewer.connect`, `browser.viewer.signal`, `browser.viewer.input`, `browser.viewer.control`. They use app visibility to avoid model clutter **and authenticate actual viewer proof**; visibility/presentation is not authority. They share the same service/ownership checks as the HTTP equivalents. Do not provide a model-facing `actor=human` switch.

Viewer proof is returned in UI-specific metadata through existing owner/pairing primitives; model-visible content contains session IDs/status only. The broker does not forward the global owner token, DigitalOcean token or DB transport key into a widget or worker. There is no new manual approval or computer enrollment flow for ordinary browser actions.

## Proposed HTTP and provider endpoints

Add `/browser/:path*` to the cloud rewrite configuration; the existing `/mcp/:path*` rewrite already forwards an optional browser MCP path, but a handler must still implement that path. Preserve query-capture validation for rewritten paths.

| Proposed endpoint | Binding / outcome |
| --- | --- |
| `GET /browser/v1/executors` | Existing owner identity -> logical executors plus underlying devices/capabilities. |
| `GET /browser/v1/profiles` | Owner + requested executor -> prepared profile metadata only. |
| `POST /browser/v1/sessions` | Owner + operationId + execution/device/profile/recovery policy -> sessionId, runId, generation and opening/ready state. |
| `GET /browser/v1/sessions/{sessionId}` | Owner-bound current state, no cached completion presented as a fresh target observation. |
| `POST /browser/v1/sessions/{sessionId}/observations` | Read-only operation despite POST body; selected page target and requested bounded observation. |
| `POST /browser/v1/sessions/{sessionId}/operations` | Stable logical operation, target binding, typed action and optional bounded outcome predicates. May return pending. |
| `GET /browser/v1/sessions/{sessionId}/operations/{operationId}` | Durable browser receipt; not an execution/retry route. |
| `POST /browser/v1/sessions/{sessionId}/recover` | Same run policy, stable transition operation and compare-and-set execution generation. |
| `DELETE /browser/v1/sessions/{sessionId}` | Idempotent close operation; not profile deletion or general VM deletion. |
| `GET /browser/v1/artifacts/{artifactId}` | Owner/run-bound metadata or bounded bytes, expected digest/offset. |
| `POST /browser/v1/viewers` | Existing owner/pairing proof -> short viewer connection for the exact session and UI, no model-readable authority upgrade. |
| `POST /browser/v1/viewers/{viewerId}/signal` | Viewer/session generation -> bounded offer/answer/ICE messages. Not browser screenshots or full CDP transport. |
| `POST /browser/v1/viewers/{viewerId}/input` | Authenticated viewer + current control lease + v2 input envelope. Actor assigned by the server. |
| `POST /browser/v1/viewers/{viewerId}/control` | Real Take control / Return to agent intent with prior lease binding; acknowledge cleanup before ownership change completes. |
| `POST /browser/v1/workers/register` | Already enrolled browser worker + one provision intent -> bind concrete worker to logical executor/generation; verify version/readiness. |
| `POST /browser/v1/workers/{workerId}/heartbeat` | Existing worker proof -> execution-lease renewal and bounded progress/checkpoint metadata. Not proof of website success. |
| Worker-local `GET /healthz`, `/readyz` | Supervisor liveness versus browser/profile/capture/input readiness. Control API/CDP stay private to the worker. |
| Worker `WSS /browser/v1/media/{viewerId}` | Optional qualified HTTPS-443 frame/input fallback; exact origin, viewer/epoch validation and bounded latest-frame buffers. Frames are not persisted into Supabase or device receipts. |
| `POST /browser/v1/internal/reconcile` | Existing operator/service authority; bounded lifecycle sweep independent of chat inference. Reconcile recorded provision intents/provider IDs and idle policy; model/browser viewers cannot invoke it. |

MCP over existing HTTPS is the default control/signaling entry. The local development viewer connects directly to its owned loopback worker through a development host. A real chat iframe is not assumed to reach arbitrary laptop localhost; chat/mobile networking gets its own observed acceptance.

DigitalOcean lifecycle adapter uses the official API: GET/POST `/v2/droplets`, GET/DELETE `/v2/droplets/{id}`, GET `/v2/actions/{id}`, and volume list/create/attach/detach endpoints as needed. Use the provider's current OpenAPI definitions when implementing. Do not assume a universal idempotency header. Persist intent and returned resource IDs; investigate an uncertain POST before another create. Tag/name search is diagnostic, not authority to delete an unrelated resource.

## Worker and adapter ports

```text
BrowserRuntime
  capabilities() -> version, backend, actions, observation and media profiles
  open(binding, operationId) -> browserSession, concrete page targets
  observe(binding, request) -> observation + target/document generation
  act(binding, operationId, action) -> dispatch and observed-effect evidence
  subscribe(binding, listener) -> target, navigation, download, disconnect events
  capture(binding) -> ephemeral frame + exact coordinate-space metadata
  dispatchInput(binding, lease, event) -> delivery receipt, not website success
  releaseInputs(binding) -> held buttons/modifiers cleared
  checkpointProfile(binding) -> durable profile/artifact manifest
  close(binding) -> resources closed, uncertain operations retained
```

NativeWindowsAdapter extends the current managed Chromium/process-identity foundation. NativeMacAdapter adds managed Chromium while retaining the Apple Events legacy profile. LinuxBrowserAdapter shares the same semantic contract with Chromium in the DO image. BrowserMediaAdapter and BrowserProfileStore are separate ports; image encoding or profile persistence must not own controller selection.

Cloud n.eko viewers cannot host input. PC-gated X11 input uses virtual-display coordinates. Native CDP capture/input uses page-viewport coordinates. Each frame declares its space, bounds, scale, target and generation. Switching page, browser process, viewport, display, device scale or executor invalidates old references. Native/full-desktop capture is not substituted for a page viewport without an explicit capability/profile change.

Subscribe to CDP target/navigation/download events; the current BrowserConnection command-response map must be extended rather than assumed to handle events. Keep rendering queues bounded to the latest frame(s), coalesce pointer movement, and release keys/buttons after takeover, disconnect, stop and worker replacement.

## State, operations and profiles

Proposed private schema `pc_browser_dev`: executors/leases, sessions, runs/checkpoints, operations, profiles/locks, artifacts/manifests, provisions and viewer connection metadata. No DDL is applied by this turn. Follow the existing private-schema/narrow-RPC pattern; keep rental tables and broad project credentials untouched. Only metadata and necessary run inputs belong in SQL; continuous frames, browser profile directories and keyrings do not.

The session state machine includes opening, ready, agent_controlling, human_controlling, recovering, needs_login, uncertain, paused, closing, closed and failed. Operational effect state is separate: not_started, dispatched, observed, unknown or reconciled. Returning a key event receipt does not mean a form submitted or deployment succeeded.

Every durable browser operation binds owner, session/run, logical operationId, canonical request fingerprint, intended account/environment, execution generation and dispatch attempt ID. The device request UUID is a transport receipt, not that logical identity. Different arguments with the same operationId conflict. After executor migration, obtain fresh target observations; resolve a proven-not-started old attempt inside the coordinator before issuing an appropriate new attempt. Completed/unknown effects are never made fresh by expiring a transport receipt.

Initial design target: resume metadata for seven days with operation tombstones at least through that horizon. Retention is configurable and separate from the owner's Full preference. Actual privacy/product retention behavior must be documented at implementation; do not silently extend the current device request retention.

Each worker checks execution generation and a renewable lease before effects; do not infer lease validity from the 45-second online presence window. Use a monotonic local deadline with safety margin after acknowledged renewals, and test delay/clock-skew/partition cases. A lease cannot undo a request a website already accepted. Recovery reserves one winner atomically and reconciles that outcome before issuing another write.

Begin the worker's renewal deadline before sending the request and subtract the declared safety margin; a delayed reply cannot extend a stale generation. Recovery waits for old-worker quiescence or the maximum old grant's expiry plus timing margin. A possibly in-flight website effect stays unknown even after that wait. Cold start commits its durable provision/session intent and returns `opening` before waiting on a device; status polling reconciles provider actions and later worker registration instead of holding a 55-second device call or 120-second function until boot.

Cloud profiles are prepared independently. Persist the relevant browser home/keyring plus artifacts, not just assume a copied cookie JSON preserves login. A profile has one writer per executor. Before deleting a VM, stop the browser, verify profile/checkpoint persistence, detach retained storage and confirm the provider deletion. Keep an independent restore test with a fresh VM; preserve the old copy until it passes. DigitalOcean volume region/size/attach limits and actual account availability are provisioning inputs, not assumed live facts.

Lifecycle reconciliation is deterministic service work, not a paid model loop. Initial B1 tests use explicit CLI lifecycle and final provider inventory readback. B2 requires a verified scheduler/cadence on the existing control plane, with declared idle/lifetime policy and durable progress. Sweep only resources linked to recorded intents; a matching tag alone is insufficient. Do not destroy active human control, unknown writes or unflushed profiles by interpreting a missing chat heartbeat as an idle browser. Record provider deletion separately from session closure. A coordinator/provider outage can delay cleanup and accrue compute charges; this architecture does not promise a hard dollar cap.

## Acceptance cases inherited from the original roadmap

- FS-7: real account/project selection on an owned developer service, login takeover and return, semantic navigation and independent outcome signal.
- FS-8: expired login, browser crash, stale target, wrong profile, corrupted checkpoint, duplicate logical operation, network partition and lost website ACK.
- FS-9: an owned app/repo, meaningful failing test and repair, process/Git evidence, authorized non-production preview, browser/API/DB verification, logs and cleanup. A cloud browser uses a reachable preview/tunnel, not the laptop's localhost.
- REMOTE-01..06: exact targets, fresh input generations, one human/agent controller, stop/private transitions, no stale result delivery, mobile/browser reconnection and real media transport.
- Cost/lifecycle: tagged development VM create ACK lost, duplicate launch race, save/detach failure, active human/task at idle deadline, delete ACK lost, and continued storage charges. Test against owned disposable resources only when that implementation stage is run.
- Actual hosts: resource discovery/render, tool-to-UI metadata, media/playback, human click/type, mobile IME/resize, Take control/Return to agent and blocked-UDP fallback. Plain links or test-host emulation alone do not satisfy in-chat acceptance.
