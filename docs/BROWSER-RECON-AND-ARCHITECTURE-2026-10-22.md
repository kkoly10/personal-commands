# Personal Commands Browser: recon and architecture

October 22, 2026. **Current decision: local development plus DigitalOcean for short cloud test sessions.** This supersedes the provider/development assumptions in the retained [October 21 architecture](INTERACTIVE-BROWSER-ARCHITECTURE-2026-10-21.md) and [hosting study](SELF-HOSTED-BROWSER-CAPACITY-2026-10-21.md). It preserves their interaction, failover and whole-computer roadmap requirements.

This checkpoint establishes architecture and implementation contracts. New browser sessions, an interactive chat panel, media streaming and DigitalOcean provisioning are **not implemented or live-qualified**. No paid resource, production service, installed agent, database schema or permission setting was changed. The owner already selected this direction; the design adds no enrollment, per-click approval, certificate broker or commercial permission matrix.

The [implementation contract](BROWSER-IMPLEMENTATION-CONTRACT-2026-10-22.md) defines proposed tools, worker ports, state and acceptance cases. The [serial review](BROWSER-SERIAL-REVIEW-2026-10-22.md) records both adversarial passes and the corrections made before this checkpoint.

## 1. Source and deployed ground truth

| Surface | Observed state |
| --- | --- |
| Reviewed source | Audit started at `e754bd04d48b5e0cc5015303f729a81562ffafc6`; publication synced to `675156987b2761e241f85d87b29c629410d087fc` after upstream search/terminal work advanced. [Final 44-file snapshot](evidence/2026-10-22/browser-source-snapshot.json), [initial snapshot](evidence/2026-10-22/browser-source-snapshot-initial.json). Current browser/transport route implementations were unchanged by that update. |
| Earlier browser plan | `dca2fe9`, separate Windows branch. Six planning/evidence files imported unchanged; [import hashes](evidence/2026-10-22/browser-planning-imports.json). Scope IDs from divergent branches must not overwrite the current ledger. |
| Windows installed | Online, Full, local verified overlay source `dfb8c49b45876ac64a2eec88b8dd13bf1d5c3960`; 112 advertised native tools. |
| Mac installed | Online, Full, versioned release `dfb8c49b45876ac64a2eec88b8dd13bf1d5c3960`; 133 advertised native tools. Native versus overlay provenance remains distinct. |
| Local development resources | Windows Node 24.15.0; 8,483,565,568 bytes total OS-visible RAM and roughly 1.8 GiB unused at observation. WSL reports not installed; Docker/Podman/doctl absent from PATH. The earlier 32 GB assumption was incorrect for this connected runtime. |
| Cloud | Vercel team `komlan-kouhikos-projects`, project `prj_gHQGcOPRiz9dcxW76TVRDvOJiDdI`, READY production deployment `dpl_BZ18X89N5wpawQrMHAutk4W4ZTAc`, `iad1`. Deployment source is CLI with no returned Git SHA: exact deployed source identity is unverified. |
| Database | Existing rental project `gotyqamdmjxadntkvhkk`, us-east-1; four private `pc_connection` tables and narrow RPC confirmed by metadata-only SQL. Browser schema not present. No rental business rows read or changed. |

The [live/source evidence](evidence/2026-10-22/browser-recon.json) records probe times and limitations. Advertised schemas, enabled tools, successful health and an independently verified browser task are different levels of evidence.

## 2. Existing endpoints and what connects to them

Production origin: `https://personal-commands-connection.vercel.app`. Its current [rewrite configuration](../cloud/connection/vercel.json) forwards the following routes to [the HTTP handler](../cloud/connection/api/index.mjs). The [machine-readable contract](evidence/2026-10-22/browser-endpoint-contract.json) separates current routes from proposed ones.

| Existing route | Consumer / contract | Use in the browser system |
| --- | --- | --- |
| `GET /health` | Public liveness; source currently does not restrict the method | Retain cheap liveness. HTTP 200 does not establish DB, device or browser readiness. |
| `GET /ready` | Existing owner credential; DB listing only | Control-plane readiness. Browser readiness must additionally check worker, browser, profile, capture and input capabilities. |
| `/mcp` | MCP transport; original native tools target the Mac | Add a cloud-owned browser tool/resource registrar alongside unchanged legacy tools. Preserve structuredContent and UI metadata on this new path. |
| `/mcp/hub` | MCP discovery and explicit device routing | Register the same browser extension here; never silently change an existing devices.call target. |
| `/mcp/device/{uuid}` | Fixed-device native schemas, optional presentation filter, receipt tool | Specialist device work; remains fixed to that device. A filter is not a permission boundary. |
| `POST /enroll` | Existing one-use invitation | Reuse for a browser-only Linux worker; public devices.add currently offers Mac/Windows only, so cloud bootstrap uses the trusted provisioning adapter. |
| `GET /devices/{uuid}/poll?session=...` | Authenticated device outbound polling | Reuse for bounded browser commands and signaling, not media frames. |
| `POST /devices/{uuid}/result` | Authenticated device completion | Existing request receipt. Browser outcome confirmation and longer resume records are additional state. |
| `POST /devices/{uuid}/announce` / `heartbeat` | Device schema announcement / presence | Retain capability/presence wiring. An on-demand cloud executor may be dormant without being a failed personal computer. |
| `GET /admin/devices`; `POST /admin/receipt` | Owner discovery / reconciliation | Reuse internally with existing authority. |
| `POST /admin/invite`, `/admin/revoke`, `/admin/call` | Existing owner control | Keep authority and pairing semantics. Do not put owner/provisioning credentials into the viewer. |
| Static setup pages/manifests under `/setup*` | Existing companion installation | Retain. A Linux browser-worker image/bootstrap is a separate artifact; existing Windows setup is not that artifact. |

Authenticated MCP operations travel over the route's negotiated transport; `resources/read` is a JSON-RPC method, not a new HTTP `/resources` endpoint. Likewise a `ui://` resource URI is an identifier, not a website URL.

The Mac/CLI local HTTP implementation binds loopback, default port **8790** in [config](../agent/src/config.mjs). When started, it exposes `/health`, `/mcp` and human-only `/personal/status`, `/personal/workflow`, `/personal/routines`, `/personal/download-status`, `/personal/privacy` through [client-http](../agent/src/client-http.mjs). The installed Windows cloud runtime is a DeviceWorker adapter; this recon does not establish a Windows listener on that port. There is no live-view/input socket in that HTTP implementation. [The older HTTPS device hub](../agent/src/devices/hub-server.mjs) is a different Mac-hosted transport with loopback-only admin routes; it is not the current independent production hub.

Unauthenticated live probes returned `/health` 200, existing protected paths 401, `/mcp/browser` 401 and `/browser/v1/sessions` 404. **The 401 on /mcp/browser does not prove that route exists**: owner authentication happens before route matching. The source-bound authenticated synthetic probe documents the actual missing route.

## 3. Capability recon: reuse, adapt, build

| Capability | Current implementation and limit | Connection required |
| --- | --- | --- |
| Device routing and reconnect | Cloud ConnectionStore + DeviceWorker; explicit device IDs, fingerprints, receipts, concurrent dispatch and heartbeat. No device fallback. | Reuse for control; bind logical browser executor to concrete device/instance generation. |
| Windows browser | Managed Edge/Chrome profile, process identity, CDP, target IDs, navigation/readback and verification detection. Seven public operations. | Extend event subscriptions, page actions/observations and viewport capture. BrowserConnection currently ignores event notifications. |
| Mac browser | Apple Events for supported browsers, window/tab binding, Safari index/URL fallback. | Preserve legacy adapter. Add a managed Chromium/CDP adapter for common session behavior; capability-report native Safari differences. |
| UI and screenshots | Native UI targeting, keyboard/text and one-shot capture; current OS permissions apply. | Reuse as explicit native fallbacks/whole-computer foundations. One screenshot is not an implemented media stream. |
| Control/privacy | RemoteSessionManager, privacy epochs and ResourceArbiter; existing stop hooks and human takeover. State is local/in-memory; all browser.* currently locks device foreground. | Add a browser-session authority adapter and durable coordinator. Preserve local enforcement. Use session/page/profile locks for managed browsers; keep foreground locks where native UI is involved. |
| Tasks/retries | Local TaskJournal, step hashes, completion checks, uncertain outcomes. task.run does not accept async start steps. | Reuse invariants. Store portable browser checkpoints/operation receipts in the cloud; no assumption that a lost laptop journal is readable elsewhere. |
| Files and development | Filesystem, Git, process/terminal, downloads, archives, documents and dev.http_probe exist. Latest source adds cancellable streaming regex search, partial-output/prompt observations and broader typed document edits; [qualification limits](CAPABILITY-GAPS-2026-10-22.md). These source additions are not inferred to be in the earlier installed-device snapshots. | Keep using the selected device for coding. Explicitly transfer browser uploads/downloads via an artifact contract. A cloud browser's localhost is the cloud worker, not the laptop's dev server. Prompt detection is heuristic; piped shells are not PTYs. |
| Profiles/accounts | Windows managed profile persists locally; OS/default-profile login is not cloud login. | Per-executor profile binding, one profile writer, actual account/team/project observation and cloud preparation through the same viewer. No blanket cookie/passkey migration promise. |
| MCP panel | Current cloud/local/bound servers expose tools; no browser UI resource registration. content helpers serialize results and do not provide an Apps resource bridge. | New UI resource registrar, schema discovery, structured envelopes, viewer bridge and actual host acceptance. |
| Viewer/media | viewer/ contains README only. Shared v1 input schema lacks page target, viewport generation, sequence and deadline. | Build the viewer, capture/media adapters and v2 browser-input envelope. Retain v1 compatibility and update both shared and agent schema copies together. |
| Cloud persistence | pc_connection config/devices/invitations/requests; 24-hour request retention. | Add browser-specific metadata/operation tables in private `pc_browser_dev`, later equivalent production namespace. No business table changes and no frame/profile blobs in SQL. |
| DigitalOcean | No worker provisioned by this work; CLI absent from local PATH. | Implement provider lifecycle adapter and image/bootstrap. No WSL or DO account setup requirement for the first native-local milestone. |

## 4. Architecture

```mermaid
flowchart TD
  Chat[ChatGPT or Claude] --> MCP[Existing MCP connection plus browser extension]
  Chat --> UI[Personal Commands Browser MCP App]
  MCP --> Session[BrowserSessionService on Vercel]
  UI -->|host tool bridge: control and signaling| Session
  Session <--> State[Private browser session and operation metadata in existing Supabase]
  Session --> Queue[Existing explicit device command transport]
  Queue --> Local[Native local Chromium adapter on Windows or Mac]
  Queue --> Worker[Browser-only Linux worker on DigitalOcean]
  Session --> Provision[DigitalOcean lifecycle adapter]
  Provision --> Worker
  Local --> LocalMedia[Local development viewer and capture adapter]
  Worker --> Neko[n.eko video plus Chromium and PC input adapter]
  UI <-->|WebRTC or worker WSS media; no SQL frames| Neko
  UI <-->|qualified relay transport later| LocalMedia
  Local --> Authority[Existing stop/privacy hooks plus browser ownership adapter]
  Worker --> Authority
```

### A. One logical browser session; explicit execution

The panel shows My computer with its exact device, or Cloud; live connection/profile state; tabs/address; Take control/Return to agent; files; and the current run. `execution=local` requires deviceId. `execution=cloud` resolves a stable logical cloud executor, which can cold-start a concrete VM. The browser session ID survives a controlled change of executor; page/CDP IDs and connection handles do not.

New cloud-owned model tools form a separate `browser.session.*` family. Existing browser.* native arguments and devices.call behavior remain compatible. Browser recovery is enabled only by the run's explicit fallback policy, and always reports its selected executor. It does not change the legacy connection's default Mac.

Both `/mcp` and `/mcp/hub` get the same browser registrar and UI resource. Optional `/mcp/browser` is a lean specialist surface sharing that service. New tools need real server deployment and host tool-list refresh; metadata refresh alone cannot reload ChatGPT's tool registry.

### B. Keep control, persistent metadata and media separate

BrowserSessionService owns identity binding, durable run state, operation receipts and executor selection. DeviceWorker remains the delivery path for small requests. Media adapters carry frames outside the SQL queue; persistent records contain only frame metadata/hashes where required for an operation's verification.

Opening a cold cloud executor first commits the session/provision intent and returns `opening` with a status handle. Provision progress is reconciled through provider actions and worker registration. Do not keep a device job or Vercel request open until VM boot finishes: current device calls return pending around 55 seconds and the configured function lifetime is 120 seconds. A repeated open with the same operation ID returns that same intent.

The initial $0 local milestone uses native CDP and a local development viewer/test host. It does **not** poll live frames through persisted devices.call receipts or claim that a localhost viewer is already an accepted chat panel. The first real in-chat media milestone uses a short DO session. Signaling may use the authenticated MCP bridge; WebRTC carries the media separately.

The DO image contains Chromium, n.eko capture, the PC browser worker and its input adapter. They share a private display/network namespace so CDP stays worker-local. Pin the image digest, browser/driver versions and Node dependencies. CPU encoding, one session and a few tabs are the initial measured development target; no GPU purchase is assumed.

Use n.eko as a video provider. Viewer membership is server-side view-only (`can_watch=true`, `can_host=false`); **all input goes through the PC worker's ownership/epoch checks**. Cloud human input uses a display-coordinate X11 adapter, matching the streamed virtual display. Agent actions use page/CDP semantics. Native-local CDP frames use page-viewport coordinates. Never mix the two coordinate spaces.

The final UI is our own HTML video/canvas/controls resource, not an iframe of each target website or an unmodified n.eko control page. The media port exposes WebRTC UDP with matching host/container ports and a qualified TURN/fallback path. A worker WSS transport on HTTPS 443 is the intended low-friction fallback for networks/hosts without working UDP; stable HTTPS origin, exact host CSP and certificate operation remain deployment acceptance items. An owned custom domain is not established by a historical availability claim.

### C. One input authority and existing local enforcement

BrowserSessionAuthority bridges the existing control/privacy kernel into each browser worker. Broker state alone does not stop a partitioned local process. Before each input/effect, the worker checks the active execution generation, current owner, operation/sequence and local stop/privacy state. Takeover cancels queued agent input, releases held keys/buttons and confirms the old controller is quiescent before new writes.

Human viewer proof is issued through the existing owner/pairing primitives into the UI channel. It never appears as a model-visible owner token. A caller-supplied `actor=human`, a filtered tool list or UI-only visibility is not proof of human authority. Model tools cannot acquire a human lease. The real UI Take control route authenticates the viewer handle; ordinary permitted agent operations continue under existing Full mode without approval prompts.

The model's long-lived owner preference is separate from short connection/control leases. Renew/reconnect those leases without inventing a mandatory Full timeout. Shared/private sessions retain existing explicit handback and privacy semantics. Host shell remains owner authority, not a newly claimed sandbox.

Recovery must receive the old worker's quiescence acknowledgement or wait out its maximum outstanding lease plus the declared timing margin before granting another writer. The old worker stops effects at its monotonic deadline if renewal fails. A website request already in flight can outlive that deadline: its uncertain outcome still needs reconciliation before a replacement write. Presence going offline is not a fencing acknowledgement.

### D. Recovery preserves task intent, not browser RAM

Persist a logical run, current executor/generation, last verified operation, source/target account binding and required profile/artifact IDs. Each action has a stable logical operation ID separate from a device request UUID. A completed operation is observed before it becomes a checkpoint.

When a device disappears, atomically reserve one recovery generation, fence the old action path, reconcile in-flight effects, start/resume the prepared cloud profile, verify the actual account/team/project and re-observe page targets. Resume from the verified checkpoint. A stale or unknown website write is not replayed. Keep browser operation tombstones through the declared resume horizon, beyond the current 24-hour device receipt where necessary.

The cloud browser does not restore a closed laptop's memory, active passkey challenge, local network or unsaved website form automatically. Cloud profile readiness is separate from VM readiness. If authentication is required, the user uses Take control in the same viewer, then returns to the agent under existing policy.

No paid model loop is required for the first version: the specialist in the chat drives semantic actions. Persisting checkpoints enables recovery but does not by itself create an autonomous model agent when the chat model stops. Optional background inference is a separate costed workstream.

### E. Provider lifecycle and cost

Use one temporary Basic DO worker: start by measuring 2 vCPU/4 GiB, with 4 vCPU/8 GiB as a fallback sizing experiment. At 100 hours, current compute list prices imply about **$3.57** or **$7.14** respectively. Retained volumes are separately billed; the published rate is $10/100 GiB-month, so a supported 10 GiB profile volume would add about $1/month. Taxes, transfer overage, snapshots, model use and existing Vercel/Supabase use are separate. These are estimates, not a live account quote or measured capacity. [Droplet prices](https://www.digitalocean.com/pricing/droplets), [volume prices](https://www.digitalocean.com/pricing/volumes).

Create/destroy the worker around actual development sessions. Power-off still bills. Before destruction: stop accepting work, settle/reconcile operations, flush browser state, verify durable profile/artifact storage, detach the volume where applicable, and reconcile the provider resource ID until deletion is confirmed. A lost create ACK is investigated through the recorded intent/tag/resource ID; it is not a reason to blindly create another VM. Do not automatically delete retained profiles. [Billing](https://docs.digitalocean.com/products/droplets/details/pricing/), [provider API definition](https://github.com/digitalocean/openapi).

A lifecycle reconciler runs independently of the chat model: compare durable provision intents with provider inventory/actions, advance interrupted creation/deletion, and apply the development session's declared idle/lifetime policy. B1 starts with explicit CLI create/test/destroy and a final inventory check. Before unattended B2 recovery, qualify a scheduled invocation on the existing control plane; the account's scheduling cadence/plan is not yet verified and no new subscription is assumed. Session close, worker process exit or a power-off acknowledgement is never recorded as stopped billing. Active human control, pending website effects and profile-save failure require explicit reconciliation before idle cleanup. The cost estimate is not a hard spend cap, especially during coordinator/provider outages.

Existing Vercel/Supabase services remain the control plane. Vercel Functions now support WebSockets, but connections are duration-bound and reconnects can land on another instance; keeping all media on one DO worker is our cost/routing choice, not a claimed Vercel impossibility. [Vercel WebSockets](https://vercel.com/docs/functions/websockets).

## 5. Implementation order and actual pass gates

| Stage | Deliverable | Required observed acceptance |
| --- | --- | --- |
| B0 — local browser core | New session contract, target/event registry, page actions, native capture, local viewer harness; retain old tools | Owned local test app; exact page/window; independent DOM/file effect; deliberate stale target, failing assertion, Unicode/resize, release of held input, cleanup. No native helper rebuild is necessary for CDP work. |
| B1 — actual chat UI and cloud worker | MCP resource/bridge, same browser-session API, pinned Linux/n.eko image on short DO run | Actual ChatGPT and Claude host support tested separately; human input and return-to-agent on the same live browser; model/video see the same page; no unmodified n.eko input bypass. External link alone fails this gate. |
| B2 — durable profiles and cloud recovery | Private browser metadata, profile volume, action receipts and fenced recovery | Both personal computers unavailable while the cloud browser completes an owned task; wrong-account and expired-profile cases; response lost after a website write does not duplicate it; restart and concurrent recovery controllers. |
| B3 — native-local remote media | Media adapter for native Windows/Mac, configured worker relay/fallback | Work across LAN, another network and iPhone; blocked UDP/relay fallback; late input, viewport changes, tab/window replacement, background/resume and no recording by default. Native/OS restrictions remain explicit. |
| B4 — original full-stack usefulness | Integrate browser actions with existing filesystem/process/Git/Vercel/Supabase capabilities | Disposable app feature -> meaningful failing test -> repair -> local run -> authorized preview -> browser/API/DB independent readback -> logs -> cleanup. Preserve FS-0..9 scope and every unqualified gate. |
| B5 — third capability | Whole-computer display/input adapter behind the same viewer concepts | Separate actual Mac/Windows screen, target, privacy and OS-surface acceptance; not inferred from a Linux browser container. |

For B1/B2, distinguish ordinary laptop outage from hub/database outage. A powered cloud browser may remain available while the coordinator cannot dispatch; cloud placement alone does not make the whole system outage-proof. No cloud resource or DNS/account setup is needed to implement B0.

## 6. Verification boundary

This turn validates source/installed reconnaissance, endpoint contracts, retained requirements and the architecture's two serial review passes. Existing portable contract tests establish the foundations' baseline only. All B0..B5 feature gates remain **implementation/acceptance pending**. The [review log](BROWSER-SERIAL-REVIEW-2026-10-22.md) records corrections, residual risks and exact checks.

Primary platform sources: [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview), [OpenAI MCP UI quickstart](https://developers.openai.com/plugins/build/app-quickstart), [OpenAI widget networking](https://developers.openai.com/plugins/guides/security-privacy), [host-dependent UI permissions](https://apps.extensions.modelcontextprotocol.io/api/interfaces/app.McpUiResourcePermissions.html), [n.eko WebRTC](https://neko.m1k1o.net/docs/v3/configuration/webrtc), [n.eko membership profiles](https://neko.m1k1o.net/docs/v3/configuration/authentication), [Chrome managed-profile requirement](https://developer.chrome.com/blog/remote-debugging-port). Supabase's current TLS deprecation was reviewed; current maintained Node runtimes are the design baseline, not obsolete cipher support: [notice](https://supabase.com/changelog/cbc-tls-ciphers-deprecated).
