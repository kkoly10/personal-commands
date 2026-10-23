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

The first implementation includes a branded landing page, responsive standalone workspace, actual device inventory and native-schema action forms, original-device receipts, connection endpoints and the existing device-setup invitation. Authentication reuses the existing owner connection; no account database or paid infrastructure is added. Source lives in cloud/connection/src/web-app.mjs and public/app/. The local loopback developer server proxies the existing live hub only with explicit --live.

Second-pass corrections: strict restored request UUID/timestamp validation; session-generation fencing that discards late catalogs/results after disconnect; and content-versioned complete offline asset cohorts rather than mixed individual network updates. Twenty-four API/client checks pass. The complete cloud suite reports 72 passed, 11 explicit environment skips, zero failures (83 cases); it is not a native suite certification.

The actual browser acceptance passed six boundaries: owner login to real hub inventory; web-form Unicode write to Windows with independent filesystem read; selected Mac write/read, also independently read through the installed connector; 390-by-844 layout; actual offline reload with only 48 generic assets cached; and disconnect clearing private controls/results. The initial driver incorrectly treated an async CDP value as resolved; its retained failure is in first-live/. A second test run exposed Chromium CacheStorage rejecting long Windows test-profile paths. A short, newly owned test profile allowed the same worker to activate and the offline checks to pass. No registry, permissions or user browser profile was changed. These are recorded test-environment findings, not a claim to have repaired every native browser profile. The owned test browsers and profiles were closed/removed.

Evidence is in docs/evidence/2026-10-23/webapp/live-acceptance.json and numbered captures. Actual reference, light/dark, connection and mobile images were opened and inspected. The Add computer dialog was tested without issuing a live invitation or enrolling a third device; its API contract has a fixture test. Physical iPhone, cellular, public onboarding, live media and original full-stack/commercialization gates remain open. Vercel preview and final GitHub reconciliation are pending at this checkpoint.
