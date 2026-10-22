# Browser sessions in chat — TinyFish research and Personal Commands plan

Date: October 20, 2026, America/New_York. Source inspected:
`49a23c7334e9251ba802ce35aba3016eefdf41da`. SCOPE-025. Research and design,
not an installed browser feature or a cloud-provider subscription.

**October 21 expansion:** The owner selected one interactive interface with
local and cloud execution plus automatic recovery for eligible tasks. The
[expanded architecture](INTERACTIVE-BROWSER-ARCHITECTURE-2026-10-21.md) and
[multilingual source register](INTERACTIVE-BROWSER-SOURCES-2026-10-21.md)
supersede this document's tentative cloud choice and failover wording. Local
browser streaming with remote input is feasible; it is not implemented here.

## What TinyFish supplies

TinyFish exposes web operations through a hosted MCP server, with plugins and
skills for supported chat clients. The assistant calls tools; TinyFish supplies
the execution environment and returns results/progress. Its public MCP package
is a proxy to the hosted service, rather than the browser engine itself.
Sources: [MCP integration](https://docs.tinyfish.ai/mcp-integration),
[public MCP source](https://github.com/tinyfish-io/tinyfish-mcp-server).

There are two relevant interfaces: the Agent API accepts a URL and an outcome
in natural language; the Browser API creates remote Chromium and returns a CDP
connection for a controller such as Playwright. Browser execution therefore does
not depend on the user's laptop being awake. The direct Browser API's sessions
are isolated and do not themselves persist cookies or storage. Its documentation
separately points to Browser Context Profiles for reusable login state.
Source: [Browser API](https://docs.tinyfish.ai/browser-api).

Profile setup opens a live browser for the user to finish sign-in, then saves
its cookies/storage for later runs. A newly created browser is not automatically
authenticated, and sites can still expire a saved session or require MFA again.
Sources: [profile API](https://docs.tinyfish.ai/agent-api/browser-context-profiles),
[profile setup tools](https://github.com/tinyfish-io/tinyfish-mcp-server/blob/main/docs/tools.md),
[profile explanation](https://www.tinyfish.ai/blog/tinyfish-browser-context-profiles).
A [live preview](https://docs.tinyfish.ai/live-preview) is a separate part of the
experience; MCP alone does not guarantee an embedded browser in every chat UI.

## What the repository already has

| Area | Evidence | Actual state |
| --- | --- | --- |
| Browser control from chat | `cloud/connection/src/mcp.mjs`, `agent/src/platform/windows-browser.mjs`, `agent/src/tools/browser.mjs` | Existing MCP/device routing; seven browser operations plus native UI actions. Windows uses CDP for browser lifecycle/tabs/navigation; Mac uses Apple Events plus native UI. |
| Persistent Windows browser | `WindowsBrowser.directory`, `existing`, `connect`; `docs/WINDOWS-BROWSER-2026-10-18.md` | A separate on-disk Personal Commands Chrome/Edge profile; validated process/endpoint reconnection and stable tab IDs. Cookies belong to that profile, not the user's ordinary Chrome profile. |
| Developer website workflows | `docs/PERSONAL-FULLSTACK-CAPABILITY-BENCHMARK.md`, FS-7 | Already requires semantic GitHub/Vercel/Supabase navigation, account/project verification, authentication handoff and resume. |
| Authentication recovery | `PERSONAL-01`, `FS-8`, `QA-03` in `docs/ROADMAP-STATUS.json` | Existing workstreams cover credential brokerage, expired sessions and browser recovery; all remain open for broader acceptance. |
| Other chat clients | `MULTI-01`, `MULTI-05` | Client identity and actual ChatGPT/Claude qualification are already requirements. A new client is not proven by sharing an owner token or renaming a mock. |
| Live viewer / takeover | `REMOTE-03`, `REMOTE-05`; `docs/HUMAN_REMOTE_ARCHITECTURE.md` | Viewer/PWA work exists, but the full remote human experience is not qualified. |
| Independent cloud control | `REMOTE-06`; `cloud/connection` | A working device hub is present. A hub that queues commands to laptops is different from a cloud-hosted Chromium executor. |
| TinyFish-style combined service | Scoped source/roadmap search | No complete named browser-session/profile/live-view/cloud-execution product contract or implemented cloud browser provider was found. |

The Chrome work immediately preceding this research used Personal Commands to
open GitHub and Vercel, inspect both pages and fill the known GitHub username.
The current state is an authentication step in the dedicated browser profile.
That is not evidence that Personal Commands cannot operate a browser. It does
show the missing session-setup and resume experience.

Chrome 136+ does not honor remote-debugging switches for its default data
directory; the separate profile is deliberate. An optional existing-tab bridge
would require a supported extension/attachment path, rather than copying the
user's cookies or weakening Chrome configuration. Source:
[Chrome's documented behavior](https://developer.chrome.com/blog/remote-debugging-port).

## Proposed Personal Commands design

Keep the current hub and existing tool compatibility. Add a browser-session
service with explicit execution selection:

```text
ChatGPT / Claude
        |
Personal Commands MCP + session/run records
        |
        +-- device browser: explicit Mac/Windows device ID
        |       persistent profile, local sites/files, native UI fallback
        |
        +-- cloud browser: separate provider and session ID
                available when laptops are offline, separate saved profile
```

Cloud sessions are browser resources, not fake computer IDs. The October 21
owner decision authorizes automatic browser-task recovery into a configured
cloud executor, with a visible mode change, account/target checks and effect
reconciliation. Existing device calls and unqualified Mac tools keep their
current target; browser-run recovery is a separate contract.

1. **Named sessions and profiles.** Discover/create/resume/close a browser
   session and report its executor, profile, tabs and current state. Expose an
   explicit `needs_login` / `awaiting_user` / `ready` / `expired` / `disconnected`
   lifecycle. A ready browser and an authenticated website account are separate
   observations.
2. **Browser-native page tools.** Add bounded page snapshots, frame-aware
   element references, click/fill/select/key, screenshot, upload/download and
   explicit wait/effect checks. Bind references to session, tab, frame and
   document generation. Retain native UI as a fallback for browser-owned windows.
3. **Sign-in and human continuation.** Let the owner open the same session,
   finish sign-in using available ordinary credential tools or the site's human
   authentication flow, then continue the original task without another browser
   being created. Reuse valid sessions; detect expiry. Keep password/cookie/CDP
   secrets out of model-visible results. No new mandatory approval matrix.
4. **Pluggable cloud executor.** Use the same session operations with a separate
   cloud browser backend. TinyFish is a possible adapter, not a required vendor.
   Browser lifetime belongs to the executor, not the lifetime of a chat HTTP
   request. Cloud profiles have their own login state and site access; localhost
   on a laptop is not localhost in a cloud browser.
5. **Durable runs and progress.** Reuse existing task receipts/checkpoints for
   status, continuation and cancellation. First let the chat's model drive the
   typed tools; an optional goal-oriented browser worker can follow. Do not
   require an extra model service for ordinary browser control.
6. **Client presentation.** Expose consistent MCP tools to ChatGPT and Claude.
   Provide a live session link; add an embedded panel only where that client
   supports one. A link/viewer must remain usable without a proprietary chat UI.

The existing cloud `/mcp` handler is owner-Bearer authenticated, with principal
derived from that token (`cloud/connection/api/index.mjs`, `src/mcp.mjs`). This
is not evidence of a completed Claude account-linking flow or independently
identified ChatGPT/Claude clients. Qualify the real adapters and reuse existing
identity contracts; do not add public enrollment or new security-product gates
ahead of the requested browser utility.

## Delivery order and acceptance

| Phase | Existing owners | Required proof before marking delivered |
| --- | --- | --- |
| BROWSE-01: session/profile discovery and resume on device | FS-7, PERSONAL-01, QA-03 | GitHub/Vercel sign-in in one named profile; close/reopen or worker restart; same expected account and target; honest expired-session state. Mac and Windows separately. |
| BROWSE-02: page-native controls | FS-7, FS-8, EXP-01 | Dynamic forms, duplicates, frames, popups, stale document IDs and downloads; independent server/file effects, not merely delivered clicks. |
| BROWSE-03: user sign-in/viewer handoff | PERSONAL-01, REMOTE-03, REMOTE-05 | User finishes authentication in the exact session; original task resumes. Test wrong profile, expired viewer, reconnect and return from phone app switching. |
| BROWSE-04: both chat clients | MULTI-01, MULTI-05 | Actual ChatGPT and Claude calls; exact session targeting, distinct verified client ownership, reconnect and conflicting operations. No pasted shared secret counted as client identity qualification. |
| BROWSE-05: cloud browser | REMOTE-06, FS-7, QA-02 | Browser task completes with both laptops offline; cold-start/latency/cost measurements; profile continuity. October 21 adds authorized visible task recovery under BROWSE-07. |
| BROWSE-06: durable browser tasks | JOBS-01, FS-8, QA-02 | Lost response after submit is reconciled without duplicate submission; progress/status survives client disconnect; cancellation and session cleanup independently verified. |

Start with the existing local browser executor, then add cloud execution behind
the same interface. This advances the owner's requested browser slice; it does
not silently resume every deferred full-stack task or displace earlier scope.

## Adversarial design review

| Weak design | Counterexample | Planned correction / acceptance |
| --- | --- | --- |
| Treat a cloud hub as a cloud browser | Both laptops are asleep; queued calls have no executor. | Distinct cloud-browser provider; offline-laptops live test. |
| Treat a new tab as signed in | Fresh Windows profile reaches GitHub's password step. | Explicit session setup/account observation; no claim of inherited login. |
| Assume persistence from any remote session | TinyFish's raw Browser API is isolated despite profile-related product descriptions. | Separate browser lifetime and saved-context APIs; test each backend's actual semantics. |
| Use one global active tab/profile | Claude changes the page while ChatGPT fills a form. | Exact session/tab/document references and existing resource leases across a complete interaction. |
| Reuse stale element references | SPA navigation or an iframe replaces the intended input. | Document generation/frame binding and independent effect verification. |
| Retry a timed-out submit | Site accepted the change but the result was lost. | Stable operation receipt; reconcile unknown outcome before another effect. |
| Depend on a chat-specific embedded panel | Another MCP client has no such UI. | MCP plus a live viewer link; optional UI adapters. |
| Persist every screenshot/credential by default | Routine history stores secrets or large private pages. | Metadata-first progress; reuse current output/privacy rules and explicit artifact choices. No default recording expansion. |
| Trust provider speed/reliability marketing | Cold starts and authenticated site flows differ from a demo. | Measure real supported tasks, cold start and p95 latency; keep handoffs separate from failures. |

Post-write review: distinguishes present device browser code from planned cloud
execution; keeps raw Browser API sessions separate from saved profiles; marks
all proposed APIs as unbuilt; preserves existing roadmap IDs/gates and user
authorization choices. This research makes no runtime, deployment, subscription
or new authentication-permission change. The GitHub/Vercel sign-in remains at
the user authentication step in the already opened Chrome session.
