# Managed browser local core

Status: **B0 privately installed and locally qualified on Mac and Windows; broader B1–B5 remain open.** The initial `a89d73432646bb9030208c80bdfefcd7702905d5` installation is retained below. The latest [October 23 installed repair and acceptance](OPEN-GAPS-REPAIR-2026-10-23.md) records the subsequent `f6ed05ca04ed94df37879e2525d634ef79934a6c` release and the cold visible-Windows input correction, with existing Full preferences, native executables and privacy/stop controls preserved. [Implementation PR #8](https://github.com/kkoly10/personal-commands/pull/8). Actual chat UI, DigitalOcean execution/recovery, mobile acceptance and whole-desktop streaming remain separate B1–B5 gates; this is not commercial certification.

## Native capabilities

Nine additive tools: `browser.executors`, `browser.profiles`, `browser.session.open`, `browser.session.status`, `browser.session.recover`, `browser.session.observe`, `browser.session.act`, `browser.session.close`, `browser.artifact.read`. The existing seven browser tools retain their contracts. Discover the selected computer with devices.capabilities and address it through devices.call. Installed software, hub metadata and ChatGPT's cached tool definitions are separate; the actual hub calls below worked without assuming a host refresh installed anything.

The runtime uses a dedicated persistent Chromium profile, exact page/window/process identity and fresh accessibility references. Actions cover navigate, click, type, select, keys, scroll, uploads, downloads, viewport size and physical window size. Input delivery and declared page-text verification are distinct from website persistence. Page contents remain untrusted task data.

Stable operation IDs and metadata-only journals prevent blind replay. Explicit local recovery verifies the profile command line and browser PID before reconnecting, preserves human control, invalidates old targets and retains uncertain effects. If Chromium is gone, recovery opens a blank page and reports needsNavigation. Closing an already exited browser settles its resources; a disconnected process that remains alive is reported unconfirmed rather than blindly signaled. This does not migrate a laptop session to cloud.

Downloads use a reused 1 MiB hash buffer and at most 64 KiB response chunks, with file-version checks, independent SHA256, bounded caching and existing stop fences. Uploads retain the selected computer's path checks. Current bounds are four active sessions, 256 retained sessions and 2,000 operation records per session. Retention management, memory/CPU admission, commercial capacity and long soaks remain unqualified.

## Local viewer and human input

Canonical [viewer HTML](../agent/src/browser/viewer.html) and [client](../agent/src/browser/browser-client.mjs) ship under agent/src. The development viewer renders ephemeral JPEG frames, supports Unicode input, coordinate mapping, address navigation and Take control/Return to agent. It makes no recording and uses no SQL frame stream. Its fixture identity does not prove production human authentication or chat/mobile support.

The existing authenticated local HTTP runner adds GET /personal/browser/status, GET /personal/browser/frame, POST /personal/browser/control and POST /personal/browser/input. Real ClientRegistry fixtures verify that human credentials work, AI credentials cannot acquire human authority, revocation applies, and malformed/duplicate/stale input fails. Input uses identical [v2 protocol](../shared/protocol/browser-input.v2.schema.json) copies in shared and agent; v1 contracts remain unchanged. Existing privacy/stop checks actively suspend input and release held keys/buttons. These routes do not make laptop localhost reachable from a chat iframe.

For an owned local app, from the repository root:

```powershell
node agent/scripts/browser-dev.mjs --url http://127.0.0.1:YOUR_APP_PORT
```

The process prints the development viewer URL. Stop it to close its owned browser; its private profile remains in ignored output. This harness does not replace the installed agent.

## Qualification

| Surface | Observed result |
| --- | --- |
| Final Windows suite at a89d734 | 803 tests: 671 passed, 132 skipped, zero failed. [Log](evidence/2026-10-22/browser-shutdown-final-windows.tap). |
| Final Mac suite at a89d734 | 803 tests: 722 passed, 81 skipped, zero failed. [Log](evidence/2026-10-22/browser-shutdown-final-mac.tap). |
| Focused browser/worker/package re-attack | 13 passed, zero failed or skipped. Includes real Chromium, hard process crash, human ownership, unknown effects, stale targets, files, authentication and cleanup. [Log](evidence/2026-10-22/browser-close-gone-green.tap). |
| Actual installed hub operations | Both computers saved Unicode in an owned app; independent server files show exactly one write after duplicate replay and a refused stale action. Native outer bounds changed from 900×650 to 640×480. Browsers and server processes were closed. [Evidence](evidence/2026-10-22/browser-installed-acceptance.json). Effects were exercised at 3e4a79e; the final shutdown-only correction a89d734 has complete platform suites and fresh installed health/profile readback. |
| Physical independent windows | Windows: 640×480 and 1200×850; Mac: 640×480 and 1200×805 within its available display. Distinct PIDs/targets; changing the selected window left the other unchanged. [Windows](evidence/2026-10-22/browser-physical-windows.json), [Mac](evidence/2026-10-22/browser-mac-physical-windows.json). |
| Viewer | Actual local Chromium rendered the viewer, saved Unicode once on its owned server and returned control on both computers. [Windows](evidence/2026-10-22/browser-viewer-local.json), [Mac](evidence/2026-10-22/browser-mac-viewer.json). |
| Hub contracts | 46 passed; actual installed devices.call discovery and operations additionally verified. [Log](evidence/2026-10-22/browser-recovery-connection.tap). |

Skipped tests include platform-specific and explicit pinned document-runtime cases; they are not passes. Earlier failed setup, focus, digest, key delivery, mutex and cleanup evidence is retained in the [serial review](BROWSER-IMPLEMENTATION-REVIEW-2026-10-22.md). The Windows focus obstruction was an existing Device Setup notification; dismissing it restored the exact-window menu check. An earlier Mac run hit DEVICE_AUTHORITY_BUSY in an existing mutex test; its isolated re-attack and subsequent complete suites passed without weakening the mutex.

## Cloud preparation and remaining stages

A browser-only worker, startup canary, source packager and Linux qualification workflow are prepared in [cloud/browser](../cloud/browser/README.md). The private archive contains the pinned dependency lock, source, viewer and protocol with per-file hashes, excluding local profiles, .env, credentials, binaries and installed dependencies. Portable worker/package tests pass; Linux/DigitalOcean/chat acceptance remains false.

The owner subsequently created a DigitalOcean account. Google sign-in reached the actual dashboard on October 22, and Billing reported no saved payment method and resource activation still required. Its $5 credit is labeled Inference Cloud Trial and is not counted toward Droplet compute. The Billing page was left open on the Mac for the owner to complete privately. [Account checkpoint](evidence/2026-10-22/browser-digitalocean-account.json). GitHub still did not execute its Linux job: its annotation reports failed payments or a spending-limit issue. [Recorded annotation](evidence/2026-10-22/browser-linux-ci-blocked.json). No DigitalOcean resource, production connection deployment or browser database schema was changed by these flows.

B1 still requires actual MCP App resource/bridge, provider lifecycle, a pinned Linux/media image and real ChatGPT/Claude interaction. B2 adds durable profiles, execution fencing, a verified reconciler and both-laptops-offline recovery. B3 qualifies native media relay and mobile/network fallback. B4 retains the original full-stack preview/API/database acceptance; B5 retains whole-computer display/input. Cross-origin frames, browser-native dialogs, arbitrary modifier/drag sequences, mobile IME, automatic recovery and media/load qualification remain open. No original roadmap requirement or commercial gate is silently closed.
