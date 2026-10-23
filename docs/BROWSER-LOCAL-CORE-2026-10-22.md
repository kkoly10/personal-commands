# Managed browser local core

Status: **Local B0 privately installed on Mac and Windows; broader B1–B5 remain open.** Latest [October 23 installed repair and acceptance](OPEN-GAPS-REPAIR-2026-10-23.md) supersedes the activation-pending history below and qualifies a real cold visible-Windows input correction. The owner authorized implementation after the architecture review. DigitalOcean account does not yet exist. This report covers the native local implementation; actual chat UI, cloud execution/recovery and whole-desktop streaming remain separate B1–B5 gates.

## Implemented connection

Nine additive native tools: `browser.executors`, `browser.profiles`, `browser.session.open`, `browser.session.status`, `browser.session.recover`, `browser.session.observe`, `browser.session.act`, `browser.session.close`, `browser.artifact.read`. Existing seven browser tools keep their original contracts. On the multi-device hub, address a computer through `devices.call` and its actual advertised schema; a source catalog update does not install software or refresh host bindings.

The runtime launches a dedicated persistent Chromium profile, observes the exact page through CDP, and supports typed navigate/click/type/select/key/scroll/upload/download, viewport resize and physical window resize. Results distinguish delivered input from explicit page-state verification. A text match proves page text only; acceptance independently checks server state and file bytes.

Every action carries a stable operation ID and a fresh observation binding. Metadata-only receipts persist across manager restart. Old or unknown effects are returned without replay. An interrupted session reports recovery_required. The explicit browser.session.recover operation verifies the recorded process/profile, reconnects to the same owned page if present, and preserves human control and unknown website operations. A lost browser recovers to about:blank and requires fresh navigation. It never replays website actions or implements cloud migration. Closed profiles and artifacts remain retained. Current bounds are four active sessions, 256 retained sessions and 2,000 operation records per session; long-duration retention/capacity management and commercial load qualification remain open.

Visible browser writes retain the foreground lock. Isolated headless actions use session locks plus the browser controller epoch. Existing runtime privacy, stop, revocation and owner-policy checks run before effect segments and before results. The established sensitive-surface detector also applies to the new AI observations/capture. Human routes use the existing client registry; no actor field supplied by a model grants human authority.

## Viewer and input

The canonical [HTML](../agent/src/browser/viewer.html) and [client](../agent/src/browser/browser-client.mjs) reside under agent/src so installers retain their assets. The isolated development host displays ephemeral JPEG frames, supports Unicode input, exact viewport coordinates, Take control/Return to agent and address navigation. It retains no frame recording. Its fixture identity is a development harness, not production human authentication or proof of real chat/mobile support.

Production local HTTP additions under the existing authenticated runner: `GET /personal/browser/status`, `GET /personal/browser/frame`, `POST /personal/browser/control`, `POST /personal/browser/input`. The same existing human credential is required; an AI credential is rejected. Input uses [v2](../shared/protocol/browser-input.v2.schema.json), with identical agent/shared copies, sequence/deadline, page/document/viewport generations and control epoch. Existing v1 remote-session schemas are unchanged. These routes do not grant a chat iframe access to laptop localhost.

For an owned local app, from the repository root:

```powershell
node agent/scripts/browser-dev.mjs --url http://127.0.0.1:YOUR_APP_PORT
```

The process prints its local viewer URL. Stop the development host to close its owned browser; profiles remain in the ignored output directory. This does not change the installed personal agent.

## Evidence and remaining work

- [Serial review](BROWSER-IMPLEMENTATION-REVIEW-2026-10-22.md) retains failing cases and corrections.
- [Real viewer](evidence/2026-10-22/browser-viewer-local.json): Unicode text saved once on the owned server and control returned. Actual ChatGPT/Claude/iPhone acceptance remains false.
- [Visible windows](evidence/2026-10-22/browser-physical-windows.json): two actual Chrome windows, exact 640×480 and 1200×850 outer bounds; selected-window text effect, other window unchanged and cleanup.
- [Native prerequisites](evidence/2026-10-22/browser-native-prerequisites.json): copied the existing installed executor bytes into the test worktree, with identical hashes and successful launch preflight. No native build, signing or permission change.
- [Windows qualification](evidence/2026-10-22/browser-local-core.json): complete B0 suite 667 passed, 132 skipped, zero failed; ten browser checks plus three worker/package checks passed after local recovery, controller epochs and bounded artifact reads. Skips include platform-specific and explicit pinned document-runtime requirements; they are not passes. Mac complete B0 suite: 718 passed, 81 skipped, zero failed. Installed source and the subsequent artifact correction are recorded separately.

Main-frame semantics are implemented. Cross-origin frames, browser-native dialogs, arbitrary modifier/drag sequences, mobile IME behavior, autonomous recovery, media bandwidth/CPU limits and long soaks are not qualified. No new cloud database, provider server or MCP App resource was deployed in B0. Original full-stack FS-7/8/9, privacy and whole-computer requirements stay open.

The final review replaced whole-file artifact buffering with a 1 MiB hash buffer and at most 64 KiB response chunks, file-version checks and stop fences. A 40 MiB fixture independently verifies its hash, changed-file rejection and cancellation. A browser-only worker and private source packager are prepared in cloud/browser/README.md; their Linux/DigitalOcean/chat acceptance remains false pending actual execution. No provider resources or production schema were changed.
