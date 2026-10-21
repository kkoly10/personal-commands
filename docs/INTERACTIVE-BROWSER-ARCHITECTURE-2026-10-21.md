# One interactive browser, local and cloud execution

Research/design revision: October 21, 2026, America/New_York. SCOPE-025.
Source inspected: `4b2156628a1d13d149a7f21b06bccbfb41204b4f`.
This is an implementation specification, not a deployed browser feature,
provider benchmark, subscription purchase, or commercial readiness claim.
The [October 20 research](BROWSER-SESSIONS-AND-TINYFISH-2026-10-20.md) remains
the baseline. This revision incorporates the owner's subsequent decision:
one interactive interface, two execution modes, and automatic task recovery
from an unavailable Mac/Windows executor into a prepared cloud browser.

## Findings that change the design

**A local browser can be transmitted and operated remotely.** Stream its page
or window, send input back to the same target, and keep the browser on the
computer. CDP supplies page screencasting and input; native capture supplies
browser chrome and ordinary desktop windows. This does not work while that
computer is asleep/offline. Cloud execution supplies a different running
browser. [Chromium Page protocol](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl),
[Chromium Input protocol](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Input.pdl),
[Apple window capture](https://developer.apple.com/documentation/screencapturekit/scwindow),
[Windows window capture](https://learn.microsoft.com/en-us/windows/win32/api/windows.graphics.capture.interop/nf-windows-graphics-capture-interop-igraphicscaptureiteminterop-createforwindow).

**In-chat interaction has a supported integration path.** ChatGPT implements
MCP Apps: a tool can return an interactive HTML resource displayed in the
conversation. Claude also documents interactive connectors. The standard
defines a UI bridge, not a remote-browser engine or a guarantee that every
host/version supports our chosen streaming transport. Real host tests must
precede a large UI build. [OpenAI quickstart](https://developers.openai.com/plugins/build/app-quickstart),
[MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html),
[Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude).

**TinyFish is a useful product reference, not proof of every desired behavior.**
Its preview documentation describes an embeddable stream. Its profile API
separately describes setup and saving authentication state. The preview page
alone does not establish unrestricted human control during every agent run.
Direct Browser API sessions do not persist state by themselves. Qualify those
interfaces separately if selecting TinyFish. [Preview](https://docs.tinyfish.ai/live-preview),
[profile setup](https://docs.tinyfish.ai/agent-api/browser-context-profiles),
[Browser API](https://docs.tinyfish.ai/browser-api).

**Failover is task recovery, not browser-process migration.** URLs, task facts,
artifacts and verified progress can be portable. An offline computer's heap,
unsaved form, hardware passkey and live sockets are not available to a new
cloud browser. Even saved login state may expire. A provider's reconnect
feature preserves an existing session only within its actual lifetime.
[Browserless reconnect](https://docs.browserless.io/browserql/session-management/reconnect-to-browserless).

Authentication forwarding is a separate possible capability: some remote-browser
products document WebAuthn redirection to a local device. That does not make a
passkey exportable or prove it works inside our chat panel. Treat supported
authentication forwarding as a later optional adapter and qualify the real
host/site combination. The cited WorkSpaces Secure Browser page also carries
an upcoming new-customer closure notice; it is architectural evidence, not
our recommended provider.
[WebAuthn redirection](https://docs.aws.amazon.com/fr_fr/workspaces-web/latest/adminguide/configure-local-browser-policy.html).

## Research coverage and confidence

The [source register](INTERACTIVE-BROWSER-SOURCES-2026-10-21.md) records actual
queries in ten languages: English, French, German, Spanish, Portuguese,
Arabic, Chinese, Japanese, Korean and Hindi. It samples North America, South
America, Europe, Africa, Asia and Oceania through regional availability checks,
regional queries, official localized documentation and open-source projects.
It does not claim every country/vendor was examined. Translated documentation
is not evidence that a product is locally hosted. No relevant Antarctic
commercial browser offering was established; no Antarctic availability claim
is made.

The regional check produced a useful counterexample: AWS lists built-in tools
in Sydney and São Paulo, but its inspected AgentCore table does not list Cape
Town. Separate WorkSpaces documentation mentions Cape Town and protocol-specific
Web Access exclusions. General cloud presence therefore cannot qualify a
browser product, protocol or latency in that region.
[AgentCore regions](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html),
[French WorkSpaces network regions](https://docs.aws.amazon.com/fr_fr/workspaces/latest/adminguide/workspaces-port-requirements.html),
[French Web Access limitations](https://docs.aws.amazon.com/fr_fr/workspaces/latest/userguide/amazon-workspaces-web-access.html).

Confidence: high that remote interaction and an MCP Apps presentation are
technically feasible; medium on provider fit until real host/mobile tests;
unproven on our latency, uptime, cloud login continuity and failure recovery.
All performance thresholds below are our proposed targets, not observed data.

## Product contract

The user opens **Personal Commands Browser** inside chat. The same panel has:

- Execution: **My computer** (specific Mac or Windows device) or **Cloud**.
- Named profile and site account, tabs, address/navigation controls, live page,
  connection status, and task progress.
- **Take control**, **Return to agent**, pause, resume, cancel and the existing
  privacy/stop behavior. No added per-click approval workflow.
- A task-level **Continue in cloud if this computer disconnects** policy,
  authorized by the owner's current request. Show any actual executor change.
- Files/downloads, text entry, keyboard shortcuts and mobile controls.
- Fullscreen where supported; a normal browser viewer opens the same session
  when the chat host lacks a needed capability. An external link alone does
  not pass the requested in-chat acceptance.

Example: start a Vercel investigation on ASUS; close its lid; the panel shows
the loss of the local executor and recovery into the prepared Cloud profile;
the agent checks the same account/team/project and continues from the last
verified step. If the last action's effect is unknown, investigate its result
before issuing another write. The user can take over the cloud browser in
the same panel and later explicitly return control.

Keep four contracts separate: **live viewing**, **human input**, **agent page
actions**, and **saved authentication/task recovery**. A video is not input,
a click delivery is not a successful task, and an online hub is not a browser.

## Architecture and existing assets

```mermaid
flowchart TD
  Chat[ChatGPT or Claude] --> Tools[Personal Commands MCP and browser session API]
  Chat --> Panel[One MCP Apps browser panel]
  Tools --> State[Durable sessions, operations and task checkpoints]
  Tools --> Coordinator[Browser coordinator and optional durable worker]
  Coordinator --> Local[Local executor: explicit Mac or Windows ID]
  Coordinator --> Cloud[Cloud executor: managed Chromium session]
  Panel <--> Media[Stream and input transport]
  Media <--> Local
  Media <--> Cloud
```

| Repository asset | Reuse and missing work |
| --- | --- |
| `cloud/connection/src/mcp.mjs`, `src/store.mjs` | Reuse explicit routing/receipt concepts. Add a browser resource service; never repoint legacy Mac tools or change `devices.call` fallback behavior. |
| `cloud/connection/vercel.json`, `relay/start.sh` | Existing configuration includes a 120-second API and two connector daemon instances. The relay runs the OpenAI tunnel client; it does not run Chromium or stream desktops. Do not enable a flag and claim a viewer exists. |
| `agent/src/platform/windows-browser.mjs` | Managed Chrome/Edge profile and CDP connection foundation; seven browser operations. Add page observation/actions and streaming behind a reusable adapter. |
| `agent/src/tools/browser.mjs` | Existing Mac Apple Events/native support stays compatible. Add managed Chromium for the common local/cloud page contract; do not claim Safari CDP parity. |
| `agent/src/remote/session-manager.mjs`, `session-protocol.mjs` | Existing session modes, control/privacy epochs and takeover hooks. Integrate browser ownership here rather than invent a second arbiter. |
| `shared/protocol/input-events.schema.json` and agent protocol copy | Existing display-oriented messages need a versioned browser/window target, viewport generation, sequence and input deadline. Change both copies through the existing protocol workflow. |
| `viewer/README.md`, `docs/HUMAN_REMOTE_ARCHITECTURE.md` | Existing human remote intent already includes continuous capture, native input, mobile/IME, takeover and WebRTC. Viewer source is not a qualified live implementation. |
| `JOBS-01`, task journals and device receipts | Reuse durable work/reconciliation primitives. Existing 24-hour device receipts alone cannot guarantee a longer browser run never repeats an effect. |

### Control, execution and media lifetimes

Keep MCP/session APIs and the viewer distribution in the current Vercel
project. Store browser metadata, checkpoints, operation outcomes and fencing
generations in isolated Personal Commands database objects in the existing
Supabase rental project. Retain backend-only access to transport/provider
credentials; no rental application schema changes are required by this plan.
Use database transactions as the source of truth. Realtime notifications can
wake a UI, which reloads authoritative state after a gap; media is not a
database change log. [Supabase Broadcast](https://supabase.com/docs/guides/realtime/broadcast).

Use a separate browser coordinator/worker lifecycle: a managed browser
provider owns Chromium; a worker dispatches bounded actions. Vercel Daemons
are a candidate for that worker, subject to account/region/resource checks.
The current tunnel daemon remains independently deployed/configured.
Self-hosted browser fleets or TURN would be separate workloads, not accidental
children of the MCP handler. [Vercel Daemons](https://vercel.com/docs/daemons).

Current Vercel supports WebSockets and container-based Functions. It would be
incorrect to reject it because of older platform limitations. WebSockets still
close at function maximum duration and reconnects may reach a different
instance. Neither a WebSocket nor a container image creates persistent browser
state. Test planned drain, connection rotation and state reload.
[WebSocket lifecycle](https://vercel.com/docs/functions/websockets),
[container runtime](https://vercel.com/docs/functions/runtimes/container),
[Function limits](https://vercel.com/docs/functions/limitations).

Do not require WebRTC for every backend. A page-canvas over WSS can be a useful
first compatible transport; native continuous capture can use WebRTC video and
a data channel. WebRTC needs signaling and a tested relay fallback on networks
where direct peers cannot connect. WebSocket fallback must use the same
target/ownership protocol. [TURN](https://webrtc.org/getting-started/turn-server).

Bound the media queue to the latest useful frame and negotiate quality/frame
rate against bandwidth. Put reliable key/button/control messages on a channel
that cannot sit behind a backlog of video frames. Track first decoded frame,
frame age, dropped frames, input receipt and input-to-visible latency separately;
a connected signaling socket is insufficient. Sample frames only when the
current privacy/output rules allow them; apply the same rules after a reconnect.

### Chat presentation

Use a versioned MCP Apps UI resource and the standard bridge. Render the
Personal Commands viewer itself in the component where possible, consuming
pixels/video plus our input channel. Do not embed the target website DOM in
chat, proxy its HTML, disable its frame policy, or expose arbitrary CDP/eval to
the model. The website runs inside the selected remote/local browser.

If a provider viewer is nested instead, declare and qualify its actual origins
and required capabilities. OpenAI's iframe policy distinguishes owned domains
from third-party and shared-host tenants; a vendor's ordinary website iframe
demo is not ChatGPT acceptance. Prefer the standard component to avoid an
unnecessary nested frame. Publish changed UI with a new resource version.
[OpenAI UI guide](https://developers.openai.com/plugins/build/chatgpt-ui),
[iframe requirements](https://developers.openai.com/plugins/plugin-guidelines).

Keep viewer grants/URLs in UI-only state, not model-visible tool text. Session,
tab and operation handles are necessary routing inputs; raw provider keys,
cookies and browser debugger URLs are not. Use capability detection for display
modes, file helpers and clipboard alternatives. A plain text paste box plus a
copy-result control can work when the host denies privileged clipboard access.
[OpenAI reference](https://developers.openai.com/plugins/reference).

Live frames and pointer events travel over the stream transport, not one MCP
model turn per pointer movement. The model receives bounded observations and
task progress. On mounting/unmounting a widget, reattach to the same browser
session rather than creating a new one. Do not render a new panel after every
click. Cached tool catalogs and UI resources must be tested in a new and an
existing chat; hub metadata refresh does not refresh the host's tool catalog.

## Execution and capture choices

| Path | Suitable for | Limits and decision |
| --- | --- | --- |
| Managed local Chromium + CDP screencast/input | First common Mac/Windows/cloud page experience | Capture web content, not all browser chrome/OS dialogs. Feature-detect experimental CDP methods against pinned browser versions; frame acknowledgement/backpressure is required. |
| Existing Chrome profile via extension | Optional attachment to a user's already open tab | Supported debugger/native-messaging attachment; handle detach and tab closure. Requires extension installation/browser-granted capabilities. Do not copy the profile's cookies. |
| Mac ScreenCaptureKit + existing native input | Exact browser window, menus and ordinary app windows | Match window ID and owning process; native permission/OS limitations remain. Benchmark obscured/minimized/moved windows. |
| Windows Graphics Capture + existing native input/UIA | Exact HWND/window surface and ordinary browser-owned dialogs | Match HWND, process and generation. Capture does not confer input access or access to secure desktop/system authentication. |
| Browser page `getDisplayMedia`/extension `tabCapture` | Optional user-initiated sharing path | Screen capture does not itself implement remote input. User activation/capture selection makes a pure webpage a poor unattended reconnect foundation. |
| VNC/RDP gateway through noVNC/Guacamole | Existing remote desktops, interoperability fallback | Requires a real reachable server/gateway. RDP may create a different desktop session; prove the intended physical user's browser is being controlled. |

Sources: [CDP capture](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl),
[extension debugger](https://developer.chrome.com/docs/extensions/reference/api/debugger),
[Chrome default-profile restriction](https://developer.chrome.com/blog/remote-debugging-port),
[tab capture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture),
[Screen Capture working draft](https://www.w3.org/TR/screen-capture/),
[Guacamole](https://guacamole.apache.org/doc/gug/introduction.html),
[noVNC](https://novnc.com/info.html). The W3C page is a working draft, not a
promise of implementation in every supported browser.

The first common executor should use Personal Commands managed Chromium on
both operating systems. Keep native window view as the route for browser chrome
and non-page UI, with an explicit surface indicator in the same panel. A tiny
dialog is an independently identified surface, not a click offset from the last
fullscreen screenshot. Existing normal Chrome/Safari workflows remain available.

### Exact targeting and human input

Each input carries a browser session ID, target ID, document/window generation,
control epoch, input sequence and deadline. A tab target and an OS window target
are different types. Reject stale targets rather than substituting a focused
window. Coalesce pointer moves only; preserve button/key transitions and reject
duplicate/reordered input. Never replay buffered clicks after reconnection.

Map the rendered content rectangle into the remote viewport; keep CSS pixels,
device pixels, browser zoom, screen DPI and letterboxing separate. Advance a
viewport generation on resize, crop or surface switch. Revalidate small dialogs,
multiple monitors, negative monitor coordinates, fullscreen, popup windows and
same-title windows. Show stale-frame age and disable input against an obsolete
surface until a fresh frame arrives.

Support key-down/up, modifiers, wheel, drag, right click, text insertion,
selection, IME composition and touch. Provide a real mobile text input so the
software keyboard opens, plus Escape/Tab/Control/Command/arrow controls. Test
French accents, Arabic RTL, Chinese/Japanese composition and emoji, not only
ASCII keystrokes. Release pressed keys/buttons on takeover, blur, disconnect,
lease loss and worker death, using executor-side cleanup as well as client
notifications. Browser unload is not reliable cleanup evidence.

Taking human control revokes the agent's pending input. Watching does not
transfer control. Return to agent is explicit; a dropped phone connection does
not hand control back. Existing Private Human/stop apply to the whole logical
run across executors, so cloud recovery cannot route around them. Do not
implement new public enrollment, RBAC, billing or a mandatory approval matrix
as prerequisites to this owner browser experience.

Route human and agent inputs through the same executor-side arbiter. A vendor
viewer URL that remains writable outside our gateway cannot enforce our
view/control lease merely by hiding buttons in the panel. Use our renderer and
input gateway, or a provider primitive that demonstrably enforces the required
input transition. A provider-native handoff can be qualified with the agent
paused and the viewer revoked/disabled before handback; do not advertise
enforced view-only access from CSS or a removable query parameter. If the
provider cannot supply the required stream/control contract, the candidate
fails that gate rather than weakening the product's ownership semantics.

## Session, profile and tool contract

All names below are **proposed**, not existing tools. Keep the public surface
small; registry naming must be reconciled with current device tools before
implementation.

| Proposed operation | Contract |
| --- | --- |
| `browser.sessions.list/create/get/close` | Exact executor, profile binding, capabilities, tabs, expiry and actual states. Creation uses a stable operation ID; repeated creation does not mint extra billed sessions. |
| `browser.profiles.list/setup/status` | Named logical account with separate device/cloud bindings; manual login or existing supported credential fill; verify observed site account. No password/cookie output. |
| `browser.pages.list/open/navigate/observe` | Stable target IDs; bounded accessibility/DOM snapshot, frames, document generation and screenshot; navigation reconciles uncertain delivery. |
| `browser.pages.act` | Typed click/fill/select/key/scroll with exact observation/target, expected context and operation ID. Internal fixed observation code is not a public arbitrary-JavaScript tool. |
| `browser.files.upload/download/status` | Explicit file artifact references, size/hash/transfer progress, completed file verification and cleanup. A Windows path is not a cloud artifact. |
| `browser.viewer.open/control` | Mount same-session UI; identify surface and controller; control/release/reconnect without opening another browser. |
| `browser.runs.start/get/cancel/resume` | Durable goal, checkpoint, executor policy, progress cursor, evidence and cancellation result. Status reads cannot accidentally retry work. |
| `browser.operations.get` | Resolve queued/running/completed/unknown effect with the same operation ID. Idempotency storage survives worker replacement. |

Browser lifecycle: `starting`, `ready`, `disconnected`, `expired`, `closed`,
`failed`. Authentication is separately per-site: `unknown`, `authenticated`,
`needs_login`, `expired`. Viewer is separately `connecting`, `playing`, `stale`,
`disconnected`. A successful socket handshake is not proof of rendered frames;
an authenticated website is not established by a browser title.

Run lifecycle: `queued`, `running`, `awaiting_user`, `recovering`,
`reconciling`, `completed`, `failed`, `cancelled`. `recovering` is not success.
Keep client identity, profile, logical run, physical browser session and control
lease separate. Bind element references to session, tab, frame and document
generation. SPA replacement and out-of-process frames invalidate observations
as appropriate; use fresh frame-aware locators rather than CSS selector guesses.

Store profile bindings such as `GitHub owner / ASUS` and `GitHub owner / Cloud`
under one named account. Do not assert that these share cookies or device-bound
authentication. Initialize and verify the cloud profile before promising an
unattended fallback. Serialize writes to a saved profile; readers/clones use
versioned snapshots where the selected provider supports that behavior. Never
let an older concurrent save replace newer credentials silently.

Artifacts can move through an explicitly declared run manifest. Sync selected
files before device loss if the task needs them; do not upload all browser/home
state. Scope download destinations separately on each executor. Close browser
processes and provider sessions independently from detaching a viewer. A janitor
must reconcile leaked sessions after create succeeded but its response was lost.

### Specialized browser worker

Support two controllers under the same lease: the conversation model calling
typed tools, and an optional durable specialized browser worker. The worker
gets the user's bounded task/target/checkpoint and the same typed browser
capabilities; it reports evidence, progress and next blockers. It may use a
provider's goal agent only if pause/cancel/session ownership and evidence meet
the common contract. Otherwise keep the plan/tool loop in Personal Commands.

An active ChatGPT/Claude conversation can drive either executor. Continuing
autonomously after the conversation stops requires a real worker with configured
model service access or a deterministic plan. A chat subscription/connector is
not proof of such API access. Keep model configuration optional for direct tools;
do not require a second paid model for basic browser control.

Cloud-browser execution does not supply a replacement for the laptop's terminal,
repository, databases or uncommitted files. A full-stack task that depends on
those resources requires a separately scoped cloud workspace or a deliberate
artifact/repository transfer. GitHub/Vercel web work can be browser-portable;
an unfinished localhost application is not automatically portable.

## Automatic local-to-cloud recovery

The owner has requested cloud fallback. Encode that as a persistent policy for
eligible browser runs, with the selected cloud provider/profile and allowed
target already known. Do not add a prompt for every disconnect. The executor
change must remain visible and recorded. Legacy `devices.call` continues to
target exactly its requested device without fallback.

| Condition | Behavior |
| --- | --- |
| Live viewer disconnects, local executor still healthy | Reattach viewer; keep executor and task. |
| One delayed heartbeat or slow page | Diagnose transport/page/browser separately; bounded retry, no immediate paid replacement. |
| Local executor unavailable; portable read-only task; cloud binding ready | Resume automatically from verified checkpoint in cloud; show mode change. |
| Local unavailable after a proven completed write | Re-observe effect in cloud, then continue after that checkpoint. |
| Submit dispatched, response lost | Mark effect unknown; use receipt/site/API evidence. Do not resubmit until outcome is resolved. |
| Cloud profile expired/wrong account | Continue useful unauthenticated checks, show login handoff for the exact session; do not claim seamless authenticated recovery. |
| Task uses localhost, device-only file, hardware auth or private network | Report the specific nonportable dependency; use predeclared artifact/tunnel alternative only if available. |
| Mac returns while cloud owns the run | It cannot resume old queued actions. Reattach as inactive; do not automatically move work back mid-task. |
| Existing Private Human, user cancel or emergency stop | Suspend/stop the run across both modes; no automatic cloud restart. |
| Cloud provider also unavailable | Bounded retry and durable status. Another provider requires an already configured compatible binding/policy; no undisclosed vendor/account switch. |

Recovery algorithm:

1. Confirm failure of the execution channel, independently of viewer playback.
   Read durable operation state and the last verified checkpoint.
2. Atomically reserve the recovery generation and next executor. Multiple
   coordinator instances compete through the database; only one wins.
3. Quiesce/fence the old action path. New browser runs use renewable execution
   leases checked locally before each queued action, plus run/control epochs.
   This is coordination for failover, not a new timeout on the owner's Full mode.
4. Recognize the limit: fencing cannot undo a click already delivered, stop a
   website's accepted request, or stop unrelated local human/browser activity.
   An epoch stored only in the cloud does not fence a partitioned local worker.
   Do not start competing writes while old outcomes are uncertain. Cloud can
   perform read-only reconciliation meanwhile.
5. Acquire/resume the prepared cloud session with an idempotent create operation;
   verify required capabilities, website account, team/project and environment.
6. Re-observe the current page and target state; rebuild locators. Restore only
   supported workflow context. Never replay an entire click history.
7. Resume after the last verified operation, publish executor-change progress,
   keep the viewer on the same logical run, and clean up the abandoned session
   when its status becomes known.

Do not promise generic exactly-once website effects. Our journal can prevent
our duplicate dispatch, but a third-party website needs its own idempotency or
observable effect identity to reconcile a lost response. Record this guarantee
limitation separately from implementation defects. Keep deduplication tombstones
for at least the run's supported resume horizon; an expired 24-hour receipt must
not turn an old operation into a fresh submission.

## Provider decision

**Current owner decision: self-host the cloud browser with development hosting
under $20/month.** Begin locally, then qualify one Hetzner CX33 in Europe
($10.59/month including IPv4 before tax/extras) with n.eko/Chromium and the PC
session adapter. The intended US/Canada market still needs regional latency
tests before production; Ashburn and DigitalOcean Toronto remain later
candidates. The [hosting and capacity supplement](SELF-HOSTED-BROWSER-CAPACITY-2026-10-21.md)
records regional prices, transfer units, relay costs, concurrency budgets and
adversarial review. This is a pilot recommendation, not a provisioned fleet
or an accepted production session limit.

The earlier managed-provider recommendation was **Browserbase**, with
**Kernel** and **Browserless** as comparison candidates. It is superseded by
the owner's self-hosting preference; retain the findings below as alternatives.
`vercel integration discover browser
--format=json` on the installed CLI returned Browserbase first and Kernel
second. This is discovery, not an installation or an endorsement of uptime.
[Browserbase marketplace listing](https://vercel.com/marketplace/browserbase/browserbase).

| Candidate | Documented fit | What must still be proven |
| --- | --- | --- |
| Browserbase | Interactive live view, CDP sessions, saved Contexts; native Vercel integration | Phone keyboard needs our implementation; iframe example's pointer blocking is not executor arbitration. Test real host embedding, account/profile lifecycle, cancellation, deadlines and cost. [Live view](https://docs.browserbase.com/platform/browser/observability/session-live-view), [Contexts](https://docs.browserbase.com/platform/browser/core-features/contexts). |
| Kernel | Interactive browser live view, embed support and connection/playback events; discovered marketplace alternative | Its documented viewer origin/port/CSP requirements need actual chat-host validation; verify profile concurrency and all timeout semantics. [Live view](https://www.kernel.sh/docs/browsers/live-view). The [profile concurrency reference](https://kernel.sh/docs/browsers/profiles/concurrency) was listed in its official index but could not be fetched; no detailed guarantee is adopted from it. |
| Browserless | Interactive LiveURL with click/type/touch, server-enforced view-only option; explicit handoff events | LiveURL lifetime does not extend the browser's absolute deadline. User Done is not verified task success; missed CDP events require status reconciliation. [Hybrid automation](https://docs.browserless.io/baas/monitor-sessions/hybrid-automation), [embedding](https://docs.browserless.io/baas/monitor-sessions/embedding-live-url), [CDP extensions](https://docs.browserless.io/api-reference/cdp-extensions). |
| TinyFish | Hosted goal agent/MCP, Browser API and separate saved-profile setup | Prove interactive takeover on the selected API/run type; do not equate preview with control or raw session with persisted profile. Retain as product reference/optional goal-worker candidate. [Previous research](BROWSER-SESSIONS-AND-TINYFISH-2026-10-20.md). |
| Browser Use | Hosted agent and browser APIs, CDP, interactive live URLs | Current V4 has different response shapes from old examples; documented read-only UI options do not remove underlying control authority. [Live preview](https://docs.browser-use.com/cloud/browser/live-preview), [developer interfaces](https://browser-use.com/developers). |
| AWS AgentCore Browser | Managed browser and interactive DCV Live View React component | AWS integration/account, session/profile behavior, mobile/chat embedding, actual per-feature region availability. [Live View](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/browser-dcv-integration.html). |
| Alibaba Agent Sandbox / AgentBay | Chinese primary guide describes desktop automation and noVNC human interaction | A desktop sandbox is a larger executor scope; region/network/client and browser profile behavior require independent qualification. [Migration/integration guide](https://help.aliyun.com/zh/agent-sandbox/agentbay-linux-desktop-migration-guide). |
| Steel | Apache-2.0 browser infrastructure source; hosted/self-hosted option | Operating it is not a managed reliability guarantee. Qualify viewer/input, saved state and fleet lifecycle separately. [Source](https://github.com/steel-dev/steel-browser). |
| n.eko / Selkies | Self-hosted streamed Linux browser/desktop and human input | n.eko is now the first cloud streaming candidate; qualify separate sessions/profiles, PC arbitration and real chat/mobile input. Selkies is an alternative benchmark. Neither replaces native Mac/Windows agents. n.eko is Apache-2.0; Selkies has component-level licensing to inspect before reuse. [n.eko](https://github.com/m1k1o/neko), [Selkies design](https://github.com/selkies-project/selkies/blob/main/docs/design.md). |
| noVNC / Guacamole | Existing browser-based remote-desktop foundations | Need a VNC/RDP server and transport; gateway integration is not a browser-session product. noVNC lists MPL-2.0; Guacamole lists Apache-2.0. [noVNC](https://novnc.com/info.html), [Guacamole](https://guacamole.apache.org/). |
| Kasm / BrowserBox | Established remote browser/application product approaches | Different product/operating and licensing commitments. Current BrowserBox repository explicitly requires a license even for evaluation; do not treat it as free reusable source from older descriptions. [Kasm](https://docs.kasm.com/docs/guide/browser_isolation), [BrowserBox](https://github.com/BrowserBox/BrowserBox). |

Do not build every provider adapter for version one. Choose one after the thin
real integration test; keep a small adapter contract and a qualification suite
so a later replacement is possible. Do not bundle anti-bot evasion/CAPTCHA
solving into the browser feature; existing provider-owned human authentication
continues to use the actual site's supported flow.

## Delivery plan and acceptance

All phases are **PLANNED / NOT LIVE VERIFIED**. Preserve BROWSE-01..06 and all
original gates; add the thin feasibility slice, recovery and qualification.
This owner-approved browser slice does not silently advance billing or every
deferred full-stack feature.

| Phase | Deliverable and dependent work | Evidence needed |
| --- | --- | --- |
| BROWSE-00 | Thin real integration: one PC panel, one local page and one actual self-hosted cloud page; FS-7, MULTI-05, REMOTE-03/06 | Real ChatGPT/Claude host and phone render/input; a tiny HTML fixture with server-observed actions. Prove embedding/media negotiation before a large UI investment. |
| BROWSE-01 | Named sessions/profiles and account binding; PERSONAL-01, QA-03 | Mac and Windows close/reopen/restart reuse; separate cloud binding; expired/wrong-account cases. |
| BROWSE-02 | Typed page actions, frames, popup targets, files; FS-7/8, EXP-01 | Positive and negative controls for stale DOM, dynamic duplicate buttons, cross-origin frames, upload/download and independently observed results. |
| BROWSE-03 | Interactive viewer/native window surface and takeover; REMOTE-03/05 | Exact small/large window tests on both OSes; phone keyboard, composition, pointer mapping, reconnect and explicit handback. |
| BROWSE-05 | First self-hosted cloud adapter, worker lifecycle and persistence; REMOTE-06, QA-02 | Both laptops offline; actual profile reuse and expiry; leak cleanup; worker/relay outage, drain and absolute session expiry. Measure exact US-region session density and transfer costs using the hosting supplement. |
| BROWSE-06 | Durable runs and optional specialized worker; JOBS-01, FS-8 | Continue after chat closes and worker restarts using real configured worker; cancel verified at executor; no invented API credentials or mock-agent acceptance. |
| BROWSE-07 | Automatic local-to-cloud recovery; CONN-03, FS-8, JOBS-01 | Partition during reads and just before/after writes; source returns; one active writer; unknown-effect reconciliation and no duplicate provider sessions. |
| BROWSE-04 | Actual multi-client acceptance; MULTI-01/05 | Distinct real ChatGPT/Claude clients and conflicting operations; same UI contract, exact targeting, no shared-token stand-in for identity evidence. |
| BROWSE-08 | Full-stack browser acceptance and reliability; FS-7/8/9, QA-02/03 | Disposable GitHub/Vercel/Supabase web workflows, faults, measurement and cleanup; original 100-task qualification remains open. |

BROWSE-00 establishes feasibility; it is not completion of later phases. During
implementation run the protocol again: research -> challenge -> implement ->
challenge -> fix -> verify. Unit/source proof cannot substitute for live browser,
phone, operating-system or cloud tests.

Minimum qualification matrix:

- Actual ChatGPT and Claude on web and iPhone; both native local executors and
  cloud; inline/fullscreen, fresh/old chat, widget reload, app switch/background.
- Website account login/logout/expiry; tabs, popups, iframes, SPA navigation,
  downloads, selected uploads, dialog/window size changes and multi-monitor DPI.
- Local process crash, machine reboot, physical sleep/wake, UDP blocked/TURN,
  WSS rotation, bandwidth loss, provider 429/5xx, session TTL, database restart,
  worker deployment/drain and cancelled work that finishes after cancellation.
- Two controllers; takeover during queued key input; duplicate/lost/reordered
  messages; old executor reconnect; delayed profile save; create-response loss;
  mutation-result loss; operation deduplication after receipt retention expiry.
- Browser-only developer scenario: correct GitHub owner/repo, Vercel team/project
  and isolated Supabase test object; create a disposable change, observe it
  independently, recover mid-flow and clean it up. Add local-code-dependent
  negative controls that must report nonportable dependencies honestly.

Proposed measured targets, recorded per host/device/provider/network:

| Metric | Qualification target (unmeasured) |
| --- | --- |
| Supported task outcomes | Original >=95% PASS or legitimate authentication handoff; report pure success and handoff rates separately, plus failure causes. |
| Wrong target / duplicate write / stuck key | Zero in the required acceptance matrix. Never round away a critical failure. |
| Interactive latency | Input-to-visible p95 <=350ms at <=50ms RTT and >=20Mbps; <=1000ms at 200ms RTT/1.5Mbps. Capture client timestamps and server receipt separately. |
| First usable frame | p95 <=5s warm, <=20s cold for the selected normal-region backend; publish measured exceptions rather than adopting provider marketing. |
| Viewer reconnect | p95 <=10s after network restoration, same live browser when still available; never replay old input. |
| Eligible task fallback | Detect/reconcile/start cloud within 45s target; report authentication/nonportable/unknown-effect waits separately rather than declaring success. |
| Cleanup and soak | 24-hour mixed session soak, crash cleanup within configured janitor interval (initial target 2 minutes), real reboot and physical sleep/wake tests. |
| Cost | Per completed task: browser time + worker/model + media/relay egress + storage + warm-idle time; show billed abandoned sessions and maximum concurrency. |

Choose provider region near the user and site before a run; do not move a logged-in
profile between regions to chase momentary latency. A proxy country is not the
browser's compute region. Measure a small regional sample across the six inhabited
continents before a worldwide claim. No uptime/SLA or price is established here;
fetch actual account limits, terms and charges before provisioning. Idle profile
state can remain without paying for a permanently warm Chromium where supported.

## Adversarial passes on this specification

Pass 1 occurred before writing the expanded plan. These are design findings,
not reproduced runtime vulnerabilities. Product closure remains open.

| ID / severity / owner | Counterexample and source | Specification correction |
| --- | --- | --- |
| BRD-01 / P0 / FS-8, JOBS-01 | Local submit accepted; reply lost; cloud repeats it. Existing receipt horizon in `mcp.mjs` is 24 hours. | Unknown-effect state, independent reconciliation and run-horizon deduplication. |
| BRD-02 / P0 / CONN-03 | Cloud epoch changes, partitioned Mac keeps typing. Remote session manager is device-local. | Local renewable execution lease + generations; account for already accepted site requests. No competing writes on unresolved outcomes. |
| BRD-03 / P1 / MULTI-05, REMOTE-03 | Vendor iframe demo works outside ChatGPT but nested origin is blocked. OpenAI UI/iframe docs. | Thin actual-host spike; direct component renderer first; external viewer remains same-session fallback, not in-chat completion. |
| BRD-04 / P1 / REMOTE-05 | iPhone sees stream but cannot enter text. Browserbase live-view docs. | Mobile input/IME path with live iPhone tests. |
| BRD-05 / P1 / PERSONAL-01 | Cloud browser exists but has wrong/expired login; raw TinyFish session is isolated. | Per-executor profile bindings and observed account checks. |
| BRD-06 / P1 / REMOTE-06 | A function deployment kills the only browser/agent process. Vercel WebSocket/daemon docs. | Separate lifetimes, persisted checkpoints and worker drain; preserve existing connector. |
| BRD-07 / P1 / REMOTE-03 | Read-only CSS disabled; direct provider URL still accepts input. Browser Use/Browserbase examples. | Executor-side control arbitration; a cosmetic viewer flag is not control ownership. |
| BRD-08 / P1 / FS-7/8 | Laptop fails with uncommitted app/files; cloud Chromium cannot reach them. | Explicit portability manifest; cloud workspace is separate scope. |

Pass 2 reviewed the written API, state machines, provider claims and roadmap
diff. It identified and corrected the following additional design gaps:

| ID / severity / owner | Challenge | Correction and remaining product work |
| --- | --- | --- |
| BRD-09 / P1 / REMOTE-03, MULTI-05 | An interactive vendor iframe bypasses our control gateway. | Explicit shared input arbiter requirement; direct renderer or demonstrated provider-side handoff enforcement. Provider qualification remains open. |
| BRD-10 / P1 / REMOTE-05, QA-02 | Video backlog delays key-up/stop; socket connected but frames stale. | Separate bounded media and reliable control handling; first-frame/frame-age measures; live tests remain open. |
| BRD-11 / P2 / PERSONAL-01 | A claim that all remote passkey use is impossible ignores documented WebAuthn redirection. | Distinguish forwarding from exporting; optional future capability, not existing PC behavior. |
| BRD-12 / P2 / GOV-01 | Unfetchable provider profile page might be mistaken for inspected semantics. | Label index-only reference and retain uncertainty; do not adopt its guarantees. |

The source register records documentary validation. Neither pass marks the
unbuilt browser feature verified. Runtime implementation and its own two
adversarial passes are still required.
