# Browser development worker and interactive transport

The [B1 continuation report](../../docs/BROWSER-CLOUD-RESUME-2026-10-23.md) records DigitalOcean, installed Windows/Mac outbound media and standard MCP Apps acceptance. The [actual ChatGPT continuation](../../docs/CHATGPT-BROWSER-ACCEPTANCE-2026-10-24.md) verifies all three executors through one in-chat panel, live input, handback, reconnect, switching and agent continuation. Both computers and the cloud worker remain at source 5167ad4; the relay origin fix is ede29f7 and the connection/UI candidate is 3d6e153. Source merges alone do not install desktop agents. Physical mobile, Claude, distributed recovery and commercial gates remain open.

## What connects

- The enrolled-device hub carries semantic tools and small receipts. The Linux worker advertises ten managed-browser tools plus health, with no shell, filesystem, task or arbitrary CDP dispatch.
- The MCP Apps resource is ui://personal-commands/browser/v2.html, with v1 retained for existing chats. browser.workspace is on /mcp and /mcp/hub; /mcp/browser provides the explicit local/cloud specialist interface. Original Mac and fixed-device contracts stay fixed. Shift+Tab leaves the browser's keyboard controls; host shortcuts remain local.
- The operator-configured HTTPS/WSS relay carries ephemeral viewport JPEG. Frames never enter SQL or device receipts. Separate agent/viewer tickets bind session/device/channel. Viewer authority stays in MCP _meta; no owner/provider credential reaches a widget or worker.
- For ChatGPT, include `https://*.web-sandbox.oaiusercontent.com` in the relay's `allowedOrigins`. This explicit rule accepts one generated HTTPS sandbox label, with no port or additional URL components. The base sandbox origin alone does not match the actual app subdomain. Other origins still require exact entries, and every connection still requires its signed session ticket. A successful `browser.workspace` result issues viewer metadata; actual client rendering and live input need separate verification.
- Native Mac/Windows source supports the same outbound relay. Updated installed source and PC_BROWSER_RELAY_URL are required. Existing B0 tools continue to work without media.
- Take control, Return to agent, Reconnect view and explicit same-device Recover browser share the existing runtime fences. Stale images are dimmed and input disabled. A dead browser recovers blank; only explicit Go navigates. No action replay, profile copying or automatic cross-device failover.

## Repeatable development setup

The owner approved keeping development Droplet 612072013 running after verification, superseding its original test-only deletion instruction. Its NYC1 Ubuntu 24.04 Basic/Regular 2 vCPU, 2 GB quote is $0.027/hour, capped at $18/month without add-ons. Power-off still bills. Re-check another creation's quote. No automatic provisioning adapter or hard account spending cap is implemented.

bootstrap-host.sh installs vendor-signed Chrome and checksum-verified Node 24.15.0. The actual test observed Ubuntu 24.04.5 and Chrome 156.0.8078.47. This is not a frozen production image. The owned renderer was non-root, with seccomp and no-new-privileges active; source never adds --no-sandbox.

From a clean committed checkout, node agent/scripts/package-browser-worker.mjs creates a private ignored archive and file-hash manifest. It contains agent source/protocol/locked dependencies and worker entry; no credentials, .env, private profiles, dependency folder, native executables or Git data. The relay/UI live in cloud/connection: deploy matching committed source/lockfile separately, or use a matching full archive for developer qualification. Run npm ci --ignore-scripts in each package.

Enroll through the existing one-use invitation transport with platform linux. An empty initial catalog is allowed; actual Chromium startup must pass before announcement publishes readiness and schemas. Retain only {url, deviceId, token} on the worker. Reconcile uncertain create/enrollment replies before retrying.

Prepare private files on the operator computer and transfer them into root-owned 0700 /root/pc-browser-bootstrap/ on the new VM. Never stage credentials in world-readable temporary files, arguments or URLs. install-development-services.sh <relay-hostname> consumes connection.private.json and relay.private.json, installs systemd supervision/Caddy HTTPS and removes staging files. Browser and relay use separate OS identities/private configs; code is operator-owned. This is a basic deployment boundary, not commercial tenant isolation.

Browser state: /var/lib/personal-commands-browser/runtime. Device credential: /var/lib/personal-commands-browser/device/connection.json. Relay config: /var/lib/personal-commands-relay/config.json. The new isolated cloud worker uses Full/browser policy and admits one active managed session on this development plan. Personal Full/privacy preferences are unchanged. Caddy exposes HTTPS 443; relay, CDP and owned fixture ports remain loopback.

For an installed personal computer, the operator can persist the public endpoint with `node agent/scripts/configure-browser-relay.mjs --state-dir <existing-native-state-directory> --url wss://<operator-relay>/browser/v1/media`, then perform a normal verified runtime update/restart. Windows uses `.personal-commands-device/runtime`; Mac uses its existing `AGENT_STATE_DIR`. This writes only `browser-relay.json` in the already protected state folder and does not change Full/privacy settings or credentials. An explicit `PC_BROWSER_RELAY_URL` environment setting takes precedence. The Windows runtime updater's `-InstallDependencies` option stages changed committed dependencies with `npm ci --ignore-scripts` before activation, preserving the installed native executables and the previous release for rollback.

## Local qualification

- npm test --prefix cloud/connection; npm test --prefix agent; npm run check --prefix agent; node agent/scripts/check-roadmap.mjs. Use Windows/Mac resources and the actual Linux VM; never wait for GitHub CI.
- owned-fixture.mjs serves a loopback disposable form/readback. qualify-internet.mjs uses private operator config/SSH to verify WSS Unicode, an independent write, handback and replay suppression. Private files remain in ignored output.
- acceptance-host.mjs is a loopback developer host for one pre-opened disposable session using the real SDK AppBridge. It is not production login or actual ChatGPT/Claude acceptance. Its restrictive iframe intentionally omits allow-forms.
- capture-panel.mjs captures that real page in a separate owned Chromium and checks visible inline controls. No image editing or personal browser profile is involved.
- probe-host.mjs verifies the worker manifest, exact profile/PID, actual renderer sandbox and service credential/code ownership. Renderer roles come from the verified browser process information; child command lines need not repeat profile/type flags.

## Remaining gates and limits

ChatGPT desktop web on macOS Chrome is verified in the linked actual-host report. Physical phone/cellular, Claude, both-laptops-offline acceptance, durable cloud profiles and fenced migration remain open. Original full-stack FS0-FS9 and whole-desktop gates are distinct. Browser-only cloud execution does not add host development tools.

The first media profile has 1.5 MB message bounds, latest-frame/backpressure handling, one active viewer per session and ten-minute tickets with explicit renewal. Complex full-resolution imagery, sustained latency/loss, reconnection soak and commercial concurrency/egress capacity remain unqualified. Stalled views disable input; a cached picture never proves live control. No audio/WebRTC claim follows from WSS.

Before deleting, settle effects/control, close exact fixture sessions, save bounded non-secret evidence, revoke only the disposable device and inspect final provider inventory. Storage/snapshots bill separately. Preserve personal computers, their profiles and unrelated resources.
