# Personal Commands standalone web app and PWA

## Reconciliation and source selection

The owner requested a Desktop Commander comparison, reconciliation of the current repository/GitHub, and a similar Personal Commands web app that begins standalone PWA use. The ambiguous spoken word “remove” is not treated as permission to uninstall a product while clarification is pending.

GitHub main is 4686b38, the older Windows branch is dca2fe9, the browser branch is 39a962b, and the latest repair branch is 52f017affd685132af98f1de408d1640ef46e2c2. Both installed computers independently report 52f017a in Full mode with no Stop. The current Vercel project is personal-commands-connection, prj_gHQGcOPRiz9dcxW76TVRDvOJiDdI, under team_A3Dv2lg1siA9CtVB7BKdhkOi. Its latest ready preview is built from 52f017a. Existing PRs #3–#8 remain open; no automatic main merge or runtime installation is implied.

The isolated feat/standalone-pwa-20261023 branch starts at 52f017a and merges 39a962b as 2e96f2e. Resolution retains the chat-scope/recovery records and the later browser installation/account evidence. Original worktrees and installed native components remain unchanged. The existing public index is a placeholder; viewer/README.md is a specification, not an implemented standalone control app.

## Reference review

1. The captured public homepage clearly explains files, terminal, processes, device access and AI-client installation, with separate Install and Manage devices actions. Its direct task entry is useful, but its public journey remains centered on chat.
2. Opening mcp.desktopcommander.app redirects to the captured auth.desktopcommander.app sign-in screen. Its Google/email controls are visible. The authenticated dashboard was not inspected; no private screen or accessibility claim is invented.
3. The vendor's official setup documentation describes Your Devices, online/last-seen status, Add a device and Connect an AI assistant. Its remote implementation is not public source. These are behavioral references, not copied proprietary implementation or brand assets.

Sources: https://desktopcommander.app/, https://github.com/desktop-commander/remote-desktop-commander, https://github.com/desktop-commander/remote-desktop-commander/blob/main/docs/SETUP.md. Captures are in evidence/2026-10-23/webapp/01-desktop-commander-sign-in.png and 02-desktop-commander-public.png; both saved files were opened and inspected. They show the actual 945-pixel Chrome window within the full Windows desktop, not a fabricated private dashboard. The screenshots do not establish full WCAG conformance or mobile behavior.

## Architecture and first adversarial pass

Build on the current Vercel connection service, approved Personal Commands brand and existing enrolled devices. Add a public product page, /app/ responsive workspace, and /app/api/ routes. No new database, paid host, AI subscription, permission prompts or approval product is needed for this step. The existing owner connection key establishes an HttpOnly browser session; keys never enter URLs, localStorage, service-worker caches or saved artifacts. Existing MCP and fixed-device contracts stay intact.

The workspace presents actual devices and their current native catalogs, with practical entry points for files, commands, browser work, documents, routines and all remaining actions. Native schema validation and existing device policy remain authoritative. Cloud browser and full desktop streaming are explicitly pending. Standalone command forms use the current hub execution identity; this does not invent a human-actor override or bypass Private Human/Stop. Real human input/media remains a separate viewer milestone.

Pre-implementation challenges:

- Bind every command, response and receipt to its selected device and stable UUID. A changed selection must not retarget an in-flight action. Lost replies reconcile the same receipt; never replay a write automatically.
- A failed catalog is unavailable, not an empty supported-tools list. Validate each command against a freshly advertised schema and reject unknown/revoked/offline devices without another-device fallback.
- Authenticate API responses, assign principal on the server, bound input/output and retain existing privacy/Stop errors. Render native/page/file content as text, not HTML.
- Cache generic app assets only. Do not cache API, credentials, file contents, screenshots, command results or device presence. Offline mode disables execution and never queues writes for later replay.
- Device setup reuses the existing invitation/installer; never claim third-device or public onboarding acceptance from a generated link alone.
- Verify browser-session expiry, unknown operations, Unicode input, request races, pending receipt restoration, service-worker exclusions, desktop/mobile layout and actual device effects. A manifest alone is not iPhone/cellular or whole-desktop qualification.

## Implementation and second pass

The first implementation includes a branded landing page, responsive standalone workspace, actual device inventory and native-schema action forms, original-device receipts, connection endpoints and the existing device-setup invitation. Authentication reuses the existing owner connection; no account database or paid infrastructure is added. Source lives in cloud/connection/src/web-app.mjs and public/app/. The local loopback developer server proxies the existing live hub only with explicit --live. Existing owner-key authentication remains a developer/owner onboarding step; new customer signup is not delivered by this milestone.

Second-pass corrections: strict restored request UUID/timestamp validation; session-generation fencing that discards late catalogs/results after disconnect; content-versioned complete offline asset cohorts rather than mixed individual network updates; and retaining uncertain requests when a receipt is absent or unknown. Thirty web API/client/upstream checks pass. The complete cloud suite reports 78 passed, 11 explicit environment skips, zero failures (89 cases); it is not a native suite certification. Static shell versioning normalizes text line endings so Windows and Linux use the same content cohort. `npm run build` regenerates it; tests reject a stale cohort.

The actual browser acceptance passed six boundaries: owner login to real hub inventory; web-form Unicode write to Windows with independent filesystem read; selected Mac write/read, also independently read through the installed connector; 390-by-844 layout; actual offline reload with only 48 generic assets cached; and disconnect clearing private controls/results. The initial driver incorrectly treated an async CDP value as resolved; its retained failure is in first-live/. A second test run exposed Chromium CacheStorage rejecting long Windows test-profile paths. A short, newly owned test profile allowed the same worker to activate and the offline checks to pass. No registry, permissions or user browser profile was changed. These are recorded test-environment findings, not a claim to have repaired every native browser profile. The owned test browsers and profiles were closed/removed.

Evidence is in docs/evidence/2026-10-23/webapp/live-acceptance.json and numbered captures. Actual reference, light/dark, connection and mobile images were opened and inspected. The Add computer dialog was tested without issuing a live invitation or enrolling a third device; its API contract has a fixture test. Physical iPhone, cellular, public onboarding, live media and original full-stack/commercialization gates remain open. Vercel preview is pending at this checkpoint.

## Reconciliation completed before preview

The follow-up fetch found `0887573`, a documentation-only recovery checkpoint. It is merged. All PR heads #3–#8 are now ancestors of the workspace branch, verified independently by Git; their original PRs remain open with their existing bases. Main is not merged or rewritten, and the original three checkouts remain intact.

The parallel Windows branch contained missing startup tests and installed full-stack/targeting evidence. Its older terminal-exit and overlay implementations were rejected in favor of the newer `52f017a` versions. Historical branch-local SCOPE-025/026 IDs collided with newer register entries; their original records are preserved explicitly as historical branch checkpoints, without replacing the current scopes or declaring B1–B5 complete. The Mac document branch contributes its later installed acceptance records. The control-endpoint branch restores its previously reviewed configured-loopback native helper and tests; newer portable/browser/document availability stays intact. No new native installation is implied.

The restored Windows scenarios passed, including independent scheduled recovery of an owned killed launcher (60,919 ms), disconnect persistence, terminal exits, ordinary exit recovery and timestamp identity checks. The first combined source run reports 24 pass/1 fail/1 skip: an isolated checkout had no ignored `ProcessHost.exe`, so the output-redaction test observed an ENOENT/empty process result. Supplying the unchanged already-installed binary to the ignored local test bin made that whole affected portable suite pass 15/15. This was a test-environment correction, not a product-policy change. Ten compiled Swift connection cases also passed on the actual Mac, including custom IPv4/IPv6 ports and redirect handling. Evidence retains both the initial failure and focused correction; a complete new native-platform certification is not claimed.

## Endpoint map and rollout boundary

| Surface | Contract |
| --- | --- |
| `/` | Public Personal Commands product page with real capability descriptions |
| `/app/` | Responsive direct-action workspace and installable app shell |
| `/app/api/session` | Existing owner key establishes/ends an HttpOnly browser session |
| `/app/api/devices`, `/catalog?deviceId=` | Actual existing hub/device identities and fresh native schemas |
| `/app/api/call` | Explicit device, native tool/options and durable caller UUID; fixed existing hub principal |
| `/app/api/receipt?deviceId=&requestId=` | Read the original durable request without resending an action |
| `/app/api/invite` | Existing one-use, 24-hour installer setup link; no new onboarding backend |
| `/app/api/connection` | Current hub and fixed-device MCP endpoints |
| `/mcp`, `/mcp/hub`, `/mcp/device/{id}` | Existing chat/agent contracts retained |
| `/devices/{id}/*`, `/enroll`, `/admin/*`, `/health`, `/ready` | Existing worker, enrollment and operational contracts retained |

The web API uses the existing hub execution identity, including its native Full/Restricted, Private Human and Stop behavior. The cloud browser and live native/browser media bridge remain separate pending work. The local browser viewer already in source is not falsely linked as if it were remotely reachable from this public origin. Activity contains this browser session's requests and bounded pending receipt metadata; there is no invented global audit feed or persisted private response cache. An action's delivery acknowledgement does not prove an arbitrary website outcome. Source catalogs currently advertise 124 Windows tools, 145 Mac tools and 145 distinct native names; the 151-entry cloud catalog also contains device-routing wrappers. Counts are inventory, not pass-rate claims.

## Hosted preview findings

PR #9 is pushed and attached. Vercel built `6527646` as ready deployment `dpl_34t6sgrart15z1LL32s45NHGb3SC` in the existing team/project. Its public pages/assets return 200, but its API returns `CONNECTION_NOT_CONFIGURED`; readiness of a static deployment is not working device control. A first managed-browser HTTPS navigation had a transient protocol failure before login; a new owned test browser reached the login but failed the actual inventory boundary. Both failures are retained in `vercel-preview/`; neither is counted as acceptance.

The branch preview is now wired in source to `WebHubStore`: a fixed server-configured HTTPS existing-hub origin, owner key held server-side, existing admin/MCP contracts, bounded requests and no automatic mutation retries or credential-forwarding redirects. It shares the exact developer-server adapter and avoids copying database credentials to a branch preview. The explicit production/direct-store route remains unchanged when the upstream setting is absent. An HTTP handler fixture proves the deployed app route selects this adapter without database credentials, while old MCP configuration requirements remain intact.

Preview configuration requires branch-scoped `PC_WEB_UPSTREAM_URL=https://personal-commands-connection.vercel.app` and the existing `PC_OWNER_TOKEN`, followed by a rebuild. The Vercel connector denies both environment metadata and creation with HTTP 403. Its supported CLI fallback has no credentials on Windows and opened the genuine Vercel CLI device authorization in the already signed-in Chrome profile. The page keeps Allow Access disabled; a normal reload did not resolve it. Owner completion has been requested. The Mac agent's existing policy also refused its CLI invocation; that denial was preserved. No alternate shell, permission edit, copied credential file, production promotion or duplicate database is used to evade these account/policy boundaries. Hosted device control remains pending until configuration and full browser/API/device verification succeed.
