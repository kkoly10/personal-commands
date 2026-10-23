# Start here — Personal Commands continuation

Do not rebuild the project, discard WIP, install a prototype or resume an obsolete FaceTime-first task list.

1. Read [current roadmap](docs/ROADMAP-REALIGNMENT-2026-10-15.md), [ledger](docs/ROADMAP-STATUS.json), [quality review](docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md) and [serial review protocol](docs/SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md).
2. Inspect Git worktrees/status and the current installed health/policy. The owner WIP and multi-client source are separate; preserve both. Never infer installed behavior from uncommitted source.
3. Read agent/SECURITY.md and original full-stack benchmark FS-0 through FS-9.
4. Use pinned dependencies and reproducible tests. Do not regenerate a lockfile that already exists or exclude troublesome tests silently.
5. Work on the earliest open prerequisite. Immediate blockers: F08/F09 privacy lifecycle, then owner/target/secret/retry integration. No consumer controls or billing expansion ahead of full-stack usefulness.
6. For any new scope, append a scope record and map retained requirements to the ledger. No displaced work without an explicit decision.
7. Implement -> test -> serial adversarial review -> fix -> re-test. Every new finding has source, reproduction, severity, owner workstream and closure evidence.
8. Run node agent/scripts/check-roadmap.mjs (or npm run roadmap:check from agent) before commit.
9. Commit local checkpoints. Current review does not authorize push, installation, Full activation, SaaS production changes, real emails or deployments.

Original installation steps remain in CODEX_IMPLEMENTATION_PROMPT.md as a reference, not authority to overwrite the running service. The [archived prior handoff](docs/roadmap-history/2026-10-15/START_HERE_FOR_CODEX.md) is retained for traceability.

## Standalone workspace — October 23, 2026

The follow-up usability scope is SCOPE-037, documented in [the UX and real-media report](docs/WEBAPP-USABILITY-2026-10-23.md). It preserves this visual direction while adding existing-workspace guidance, actual folder browsing, readable results, Advanced options, in-memory draft retention and product captures. The Mac encoded the genuine 15-second AVC MP4 using Chrome; no FFmpeg policy change or native release installation occurred. Read that report and its current rollout evidence before claiming new-customer onboarding, a new Mac installer or hosted acceptance. Keep original full-stack and remote/media gates open.

The owner selected a direct web app/PWA based on the current product, following a Desktop Commander comparison. Use `feat/standalone-pwa-20261023` and [the implementation and reconciliation report](docs/STANDALONE-WEBAPP-2026-10-23.md). It preserves all six existing PR heads, the newest repair report `0887573`, and the installed runtime baseline `52f017a`; main and the other worktrees remain separate. `cloud/connection/public/app/` is the real workspace, backed by authenticated `/app/api/` routes on the existing connection service. Current native catalogs drive the forms. Run `npm run build --prefix cloud/connection`, then `npm test --prefix cloud/connection`; the explicit live developer preview is `node cloud/connection/scripts/web-dev.mjs --live`. It reuses the existing owner connection, not new credentials or infrastructure. Preview authentication uses the existing hub owner key. Do not print it.

Actual local and [hosted browser](https://personal-commands-connection-l8ztgjuug-komlan-kouhikos-projects.vercel.app/app/) actions reached both installed computers and verified Unicode files at source `ecb764d`. Hosted evidence is `docs/evidence/2026-10-23/webapp/vercel-preview/live-acceptance.json`; deployment `dpl_3zXMzWsoD5GqAMKUrBzka2a8xqao` is READY. The exact preview branch has Secret `PC_WEB_UPSTREAM_URL` and `PC_OWNER_TOKEN` settings, saved through the existing dashboard account. The offline worker caches only the generic shell; no command is queued for reconnect. Do not describe direct forms as a human-actor override, a whole-desktop viewer or cloud browser. Physical iPhone/cellular, durable cross-browser history, richer guided workflows, public onboarding and original full-stack gates remain open. GitHub Actions jobs did not start because of account billing/spending limits. Check the report for exact current test/preview evidence before claiming a native release is installed.

## Owner-selected browser track — October 22, 2026

The owner selected local resources plus DigitalOcean and authorized implementation after SCOPE-032 reconnaissance. Read the [architecture](docs/BROWSER-RECON-AND-ARCHITECTURE-2026-10-22.md), [contract](docs/BROWSER-IMPLEMENTATION-CONTRACT-2026-10-22.md), [local-core status](docs/BROWSER-LOCAL-CORE-2026-10-22.md) and [implementation review](docs/BROWSER-IMPLEMENTATION-REVIEW-2026-10-22.md). B0 is installed and locally qualified on Mac and Windows at a89d73432646bb9030208c80bdfefcd7702905d5, with Full and native binaries preserved. PR #8 contains the implementation/evidence; its Linux CI could not start because of GitHub billing. A private browser-only worker archive is prepared under output/browser-worker; actual DigitalOcean, chat media, distributed recovery and commercial capacity remain unqualified. Actual chat media and cloud worker/recovery remain open B1–B5 work. Preserve installed tools, Full/privacy controls and prior work. Historical provider plans are retained unchanged and superseded explicitly. No other roadmap item is silently closed or displaced.

## Updated activation requirement

DigitalOcean account update: the owner created the account and authorized Google sign-in. The real dashboard and Billing were inspected; the team has no saved payment method and requires billing activation before resource creation. The Billing page is open on the Mac for the owner. [Account checkpoint](docs/evidence/2026-10-22/browser-digitalocean-account.json). Resume from billing readiness, not account signup. Preserve the short create/test/destroy budget; no server was ordered by this flow.

Do not resume the complex Secure Enclave enrollment, Xcode certificates or privileged owner broker as a blocker. User chose a local Full Control/Restricted interface with explicit risk acknowledgement, persistent preference, and separate optional commercial containment. See [simple control](docs/SIMPLE-FULL-CONTROL-2026-10-16.md). Use current installed release and latest worktree evidence rather than historical planning pages.
