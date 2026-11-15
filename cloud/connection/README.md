# Personal Commands connection service and web workspace

The service retains the existing MCP/device routes and serves the public product page plus the direct-action workspace at `/app/`. The workspace uses the selected computer's current native catalog and the existing owner connection. It does not require an AI chat or provider key.

An isolated, read-only `mesh.recovery.inspect` source route is documented in [SCOPE-065](../../docs/MESH-AI-RECOVERY-2026-10-26.md). It requires server-side `PC_MESH_RECOVERY_CONFIG`, `PC_MESH_RECOVERY_USER` and `PC_MESH_RECOVERY_PASSWORD`; no production diagnostic credential is currently provisioned. The config has provider `meshcentral`, an HTTPS origin, one exact `mesh//` group ID, and a `devices` object keyed by Personal Commands UUID. An inspect-enabled entry contains the exact Mesh `nodeId`, Windows `stateDir` and `expectedUser`. A node-only entry is valid for the separate native RPC route but refuses `mesh.recovery.inspect`; this avoids guessing a Windows user/state directory. Do not publish the config or credential to the PWA.

The newer `mesh.recovery.call` route is documented in [the Mesh RPC checkpoint](../../docs/MESH-AI-RPC-2026-10-26.md). It uses `PC_MESH_RECOVERY_CONFIG` plus a server-only `PC_MESH_RECOVERY_SECRET` (fresh random base64url, at least 43 characters) and a dedicated `PC_MESH_RECOVERY_RELAY_USER` / `PC_MESH_RECOVERY_RELAY_PASSWORD`. The dedicated operator has relay rights and explicit prohibitions on desktop, terminal and file operations; do not reuse the Mesh owner credential. The native worker obtains a per-device credential through its existing token and current session at `/devices/:id/recovery-key`, then protects it with Windows DPAPI. After bootstrap, `mesh.recovery.call` selects the exact Mesh node from the server-side mapping without querying the device-dispatch database. A previously bound `devices.call` can use this route only after a database failure during read-only discovery, before command dispatch, and only with a stable requestId. The relay reaches only native loopback RPC port 48790 from this code. A disposable Windows 11 listener passed live system, image, filesystem and owned Notepad UI outcomes; deployed and installed acceptance remain open. Server-only production environment values are staged but not deployed.

SCOPE-068 adds automatic Mesh recovery discovery for **new owner-paired computers**. Keep the existing `PC_MESH_RECOVERY_CONFIG` origin, group ID, and two exact `devices` entries; no production value change is needed to add a newly paired Personal Commands computer whose current native worker and Mesh agent both joined that same owner group. The new listener answers a read-only device-derived HMAC locator, and the cloud requires one unique matching node before dispatch. `devices:{}` is valid for a future setup with only locator-capable workers. An optional `disabledDevices:["<device UUID>"]` list denies even a dynamically discovered target before any Mesh request. Supabase-only revocation does not disable this independent outage path; remove the node from the Mesh group or add its UUID to `disabledDevices` and redeploy. See [the dynamic enrollment checkpoint](../../docs/MESH-DYNAMIC-ENROLLMENT-2026-10-26.md) for installed and commercial limits.

SCOPE-076 adds explicit `mesh.kvm.observe`, `mesh.kvm.act` and `mesh.kvm.read_capture` MCP tools for an independently enrolled Windows Mesh listener on native loopback port 48791. Ordinary Mesh recovery remains on 48790. Observe returns a native UI snapshot and an original PNG only after digest-bound readback of a sidecar-generated capture. Without app/window selectors, an identity-verified native UIA timeout can instead return a verified screen-only observation with no accessibility targets; owner/policy denials, malformed replies and transport uncertainty stop before capture. A capture refusal suppresses the earlier snapshot. Oversized captures return a generated-path digest continuation that `read_capture` can page from the same sidecar without recapturing; each page remains read-only and is not a complete verified image. Act permits exact-window UI input only and does not cryptographically bind a prior observation receipt. The tools use existing Mesh authentication and current target owner controls; they never fall back through ordinary device dispatch or broaden to shell, administrator, or general file access. Source qualification and live installation are tracked in [the Mesh KVM cloud report](../../docs/MESH-KVM-CLOUD-TOOLS-2026-10-28.md) and the [snapshot-timeout follow-up](../../docs/MESH-KVM-SNAPSHOT-TIMEOUT-2026-10-29.md). Host connection metadata refresh is separate from cloud deployment.

## Development

### Existing-device cold adoption offer

An owner-authenticated `GET /admin/releases/exact-device-offer?channel=<channel>&deviceId=<uuid>&arch=<x64|arm64>` returns a freshly signed, exact-device envelope from the current approved `targeted-v1-` channel head. Send the existing owner Bearer token in the `Authorization` header; never put it in the URL. The route requires that the device is still an enrolled, nonrevoked member of this owner account and that its stored platform has the requested architecture in the head's artifacts. The device may be offline: this route never needs or changes its live session.

The response includes the current source commit, head digest, exact envelope digest and expiration. It does not renew the head, persist an offer, dispatch a command, or change device state. It refuses an expired or shared head, missing signer, unlisted or inactive device, and unsupported platform/architecture. Verify the signed envelope and hosted artifact bytes before using it with `agent/scripts/adopt-existing-fleet.mjs`; a response does not establish that an agent was installed or activated.

The source CLI `node cloud/connection/scripts/fetch-exact-device-offer.mjs --owner-file ABS --trust ABS --hub HTTPS_ORIGIN --channel ID --device-id UUID --platform darwin --arch arm64 --out NEW_ABS` reads the owner credential only from a private file, validates the hub against pinned public trust, verifies the exact signature/audience/source, and creates a new 0600 envelope in an existing owner-private output directory. It prints only digest and release metadata. It refuses to overwrite an existing output; use a fresh absolute path for each offer.

From the repository root:

```powershell
npm ci --ignore-scripts --prefix cloud/connection
npm run build --prefix cloud/connection
npm test --prefix cloud/connection
node cloud/connection/scripts/web-dev.mjs --live
```

The explicit live developer server listens on `http://127.0.0.1:4319/app/` and reaches the existing hub. On this enrolled Windows computer, `--live` reads the existing DPAPI owner vault in memory. Other development environments must supply the existing `PC_OWNER_TOKEN` privately. `PC_PUBLIC_URL` can select a clean HTTPS hub origin; its default is the current connection service. Never put keys in command arguments, URLs, screenshots, source or logs.

The local `/browser/` panel uses the same account session as `/app/`. Its four browser operations are delegated to the existing authenticated hub broker, which already holds relay-signing configuration and the cloud executor selection. Set the **public** `PC_BROWSER_RELAY_URL` to the configured `wss://` media URL for the page's exact-origin CSP. Do not copy the hub's private relay signing secret into a developer frontend. Local account sign-in additionally uses the public Auth values described below. A full cloud browser pool is a capacity refusal, not an authentication failure; existing unrelated sessions are preserved.

Open the online workspace at `/app/?app=1`. This entry and email returns load the current HTML with a complete immutable module group under `/app/releases/<content-id>/`, including when a legacy offline worker still controls old windows. The installable app keeps its original ID/scope; its start URL uses this entry. The new worker serves the same generic shell offline and never stores authenticated responses or queues commands. No forced worker activation, storage clearing or app-window closure is required for this online update path. An older bare `/app/` bookmark can retain an older cohort until its legacy windows close; the published homepage links and callback use the updated entry. Generated immutable groups are retained for existing clients and are never silently overwritten by the builder.

After app asset changes, regenerate the service-worker cohort with `npm run build --prefix cloud/connection`. Tests check that the cohort matches the assets. Only generic shell assets are cached. Device/API data and commands are not cached or queued offline.

## Preview configuration

The accepted preview uses the existing Vercel project and two Secret environment variables, scoped to Preview and `feat/standalone-pwa-20261023`:

- `PC_WEB_UPSTREAM_URL`: the canonical existing HTTPS connection hub origin.
- `PC_OWNER_TOKEN`: the existing owner connection key, supplied privately.

Redeploy after saving settings. This selects the fixed-hub adapter for `/app/api/` without copying database credentials into the preview. Existing direct-store MCP/worker routes retain their original configuration requirements. A deployment marked READY establishes build readiness; verify real browser/API/device effects separately.

The deployed owner-key entry remains available. The account implementation described below is awaiting real email and account/device acceptance before rollout. Independent customer workspace provisioning and a separate human execution identity remain later milestones. The full endpoint map, reference comparison, reconciliation decisions and scoped acceptance are in [the web app report](../../docs/STANDALONE-WEBAPP-2026-10-23.md). Its hosted evidence records actual Mac/Windows effects, offline recovery and reconnect without command replay. Physical iPhone, cloud browser and live desktop streaming remain open.

## Dedicated Supabase account configuration

Use a separate Auth project for Personal Commands. Project-wide email templates, sender settings and Auth users are shared within a Supabase project; a redirect allowlist cannot repair another application's hardcoded email links. The dedicated Crecy project is `bubpvvudboubngfyofhd`. The existing device transport database stays in place.

Apply `auth/supabase/migrations/20261023205840_personal_commands_workspace_accounts.sql` to that Auth project only. Provision its `pc_web.hubs` row with SHA-256 hashes of the existing canonical hub origin and existing owner connection key through an authorized database administration session. Never include the raw owner key in SQL, a migration, a browser URL or checked-in configuration. The application uses a narrow RPC and the public publishable key; it does not need a project-wide service role key.

Server environment variables:

- `PC_AUTH_SUPABASE_URL`: the dedicated project's clean HTTPS origin.
- `PC_AUTH_SUPABASE_KEY`: that project's public publishable key.
- `PC_PUBLIC_URL`: the existing canonical hub origin. Preserve it so native enrollment, MCP endpoints and workspace ownership retain their existing identity.
- `PC_WEB_ORIGIN`: optional separate primary web origin, such as a verified custom domain. It changes the sign-in destination without renaming the hub.
- `PC_OWNER_TOKEN`: the existing private hub owner key; keep its current server-side secret configuration.

Set the Supabase Site URL to the primary web origin followed by `/app/`. Allow the exact `/app/api/auth/callback` URL on that origin. For the local live preview, also allow `http://127.0.0.1:4319/app/api/auth/callback`; load the two public Auth values through an ignored local environment file. Request and open each PKCE email link in the same browser. A link forwarded to another browser cannot complete that sign-in.

Configure a verified Personal Commands SMTP sender, then use `auth/email/sign-in.html` for both Confirm signup and Magic link emails, with subject `Sign in to Personal Commands`. Preserve `{{ .ConfirmationURL }}` in the button and fallback link; the provider supplies the verification URL. Disable provider click tracking for these authentication links. Confirm real inbox branding, callback completion, owner-key linking, unrelated-account isolation, logout/revocation and actual Mac/Windows access before claiming account login is live.

The browser receives an opaque HttpOnly account cookie. Provider tokens are encrypted in the private database. A verified account without owner proof sees no computers. The original connection-key route remains a recovery path. Current setup and remaining acceptance are recorded in [the account implementation report](../../docs/SUPABASE-WORKSPACE-2026-10-23.md).

## Guided tasks and product media

`/app/#get-started` connects an existing owner workspace, verifies the selected online device/catalog and offers the first file task. `/app/#files` uses real native folder entries and source-bound reads. Common forms retain drafts only in memory for the same device/tool; optional fields and raw output are in Advanced/Technical details. Logout clears private previews, drafts and setup-dialog material.

`node cloud/connection/scripts/verify-web-journey.mjs --live` checks the owned Mac/Windows sample journey. Its explicit `--record` option exports reviewed app captures; it expects the dedicated sample-file fixtures described in the evidence. `verify-web-public.mjs` tests the public entry, images, actual MP4 decode/seek, captions and range delivery. Evidence destinations can be set with `PC_WEB_TEST_EVIDENCE` inside `docs/evidence/`; HTTPS preview origins use `PC_WEB_TEST_ORIGIN`.

The checked-in Mac encoder uses Chrome MediaRecorder with an exact owned input-part count and reviewed frame hashes. Public MP4/JPEG/VTT assets live under `public/media/`, outside the offline worker cache. See their provenance note and [the usability report](../../docs/WEBAPP-USABILITY-2026-10-23.md). Independent customer provisioning and a fresh Mac installer remain unfinished and are stated in the guide.
