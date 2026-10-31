# ADR — Personal Commands independent cloud connection and DigitalOcean migration

**Date:** 2026-10-31. **Status:** Proposed / research verified. **Production cutover:** NOT PERFORMED.

## Decision

Supabase is NOT required for remote computer control. A remote service reachable over HTTPS or WSS and a durable identity/job/receipt record are needed for reliable remote operation. The current implementation uses Supabase PostgreSQL for both persistent state and ordinary device polling. That is a design choice, not an inherent requirement of the OpenAI MCP protocol or device agent.

**Architectural target:** A dedicated DigitalOcean service hosting an always-on Personal Commands connection broker, with durable storage wholly separate from rental-software. Live agent signaling should be event-driven instead of issuing database queries for every empty device poll. Keep endpoint execution authority with the enrolled local agent, and keep Personal Commands Personal separate from Kocre IT service tenancy.

**Short-term alternative:** Move only the current Personal Commands device-transport schema to a verified dedicated Supabase project (not Kocre IT or rental-software), retaining the existing Vercel deployment. This isolates failures faster but does not eliminate per-poll SQL dependence. Consider it only if the DigitalOcean broker will take longer to validate; avoid unnecessary double migration.

**No absolute uptime promise:** A single DigitalOcean VM is still a single point of failure. Production availability requires redundant broker instances, appropriate durable database HA, tested failover and monitoring.

## Verified architecture today

- OpenAI tunnel-client runtime forwards authenticated MCP to the canonical Personal Commands HTTPS origin (cloud/connection/relay/start.sh). The tunnel process does not itself host or require the rental database.
- The Vercel service (cloud/connection/api/index.mjs) serves MCP/device APIs, authenticated requests, device polling, device results and web workspace. Health returns 200 for process liveness, not database readiness.
- ConnectionStore (cloud/connection/src/store.mjs) invokes the Supabase Data API function public.pc_connection_dispatch once per store action, including polling, list, heartbeat, announce, submit, results and complete. It imposes a 10-second DB fetch timeout.
- Endpoint clients use outbound HTTP poll sessions. Repeated empty queue checks invoke database RPCs. The long poll sleeps between checks but does not remove the database from the live transport path.
- Durable tables are in pc_connection.config, pc_connection.devices, pc_connection.invitations and pc_connection.requests. The public.pc_connection_dispatch function is a SECURITY DEFINER RPC. Request IDs, idempotency fingerprints, principal, device identity, local execution and returned receipts must retain their semantics.
- Browser account authentication through optional PC_AUTH_SUPABASE_URL and PC_AUTH_SUPABASE_KEY is distinct from device dispatch. The repo README anticipates a dedicated separate Auth project; that does NOT establish that the device transport has a dedicated project. The current Mac CLI account lists no project named Personal Commands.
- MeshCentral rescue is designed to be independent but was not configured/verified during the latest outage. Never report it as an available failover route without real canaries.

### Read-only evidence, October 31 2026

- Current shared rental-software database: 62 device rows, 58 revoked, 4 online. Approximately 1,470 request/receipt records, zero in-flight at read time. Personal Commands schema about 37 MB.
- PostgreSQL statement statistics after restart: roughly 1,230 calls to the dispatch RPC, ~14 ms mean execution, up to ~2.85 seconds. This proves substantial database dependence, not that Personal Commands alone caused the outage.
- Earlier production logs showed PostgREST acquisition timeouts and PostgreSQL statement timeouts. Two recurring incidents required restarting the shared database, affecting unrelated services.
- Authenticated Supabase CLI on Mac (v2.117.0) lists rental-software and Kocre IT, but no project named Personal Commands. An existing separate Crecy Auth project is mentioned in source documentation but is not visible in this CLI account. Confirm ownership/account identity before using any supposed dedicated transport project.
- The public SECURITY DEFINER dispatch function is callable by the anon/authenticated PostgREST roles but separately requires a high-entropy transport credential, whose hash is stored server-side. A migration should replace broad Data API exposure with narrower server-to-server access, without exposing or rotating owner/device credentials casually.
- The current repository records migrations from October 19, 25 and 26. The Supabase migration history only enumerated the first, while the live dispatch function includes presence/load-shedding logic. That is schema-version uncertainty, NOT evidence that later code is definitely absent. Fingerprint and compare live definitions before exporting or applying anything.

## Adversarial Development Protocol

| Stage | Challenge / outcome |
| --- | --- |
| Understand | Recover independent Personal Commands availability, preserve remote execution, no rental-app interruption and no device re-enrollment. |
| Challenge 1 | Simply moving from one Supabase to another may reproduce the same high-poll/DB coupling; a DO Droplet alone can also fail. |
| Research | Inspect repository backend, SQL and deployment architecture. Verify official Supabase isolation and DO persistence/HA/WebSocket capabilities. |
| Challenge 2 | OpenAI tunnel-client, Vercel API, database dispatch, media WebSocket and web-account Supabase Auth are distinct. No need to move them as one unit. |
| Plan | Introduce store abstraction and persistent broker, stage offline/preview; shadow synthetic and read-only canaries; preserve canonical endpoint identity. |
| Challenge 3 | Split-brain queues can execute twice; avoid dual production writers and blind replay of ambiguous requests. |
| Implement | Proposed only. Implement on a separate development branch and DigitalOcean staging service, no production routing changes. |
| Challenge 4 | In-memory queues lose work after restarts. Keep durable encrypted command journal, session leases, idempotent receipts and expiry. |
| Test | Verify full discovery/enroll/poll/submit/execute/receipt, wrong-device denial, revocation, reconnects, and multiple failures. |
| Challenge 5 | A health 200 is not proof of database or device command execution. Require exact observed end effect and signed/validated receipt. |
| Correct | Resolve findings without weakening device local consent, signed admin requests or Kocre tenant policy. |
| Retest | Full canary after DB fail, broker kill, network partition, bad deploy, duplicate request and rollback. |
| Release review | NO-GO until stability, identity continuity, backup/restore, per-device receipts, and reversible cutover are proven. |

## Comparing migration options

| Option | Immediate gain | Limitations | Decision |
| --- | --- | --- | --- |
| Dedicated Personal Commands Supabase transport, current Vercel/poll | Small 37MB data domain, minimal source changes; separates rental business outage risk | DB still gates empty polls and command dispatch; requires separate verified Supabase project | Interim backup option |
| Dedicated DO persistent connection broker plus DO durable store | Removes SQL as the live signaling channel; fully under Personal Commands control; can serve both local Personal and future Kocre workflows | Build and operate real backend; single droplet not HA; precise database and failover requirements | **Preferred target** |
| Single DO Droplet + SQLite WAL, local disk only | Cheap prototype, little configuration | VM/disk outage, backups and upgrades can still interrupt all customers | Dev or low-stakes MVP only, no HA claim |
| DO App Platform app plus managed durable database | Managed deployments and health checks, multiple app instances possible | App Platform files are ephemeral; no database on app filesystem; cross-instance coordination needed | Evaluate as managed alternative |
| Keep rental DB, add compute/pooling | May help current symptoms | Shared resource and restart blast radius persists | Not final |
| DO broker with mandatory rental DB | Less empty poll traffic | Shared DB outage can still block writes and receipts | Reject as final |

**DigitalOcean caveat:** Current DO Managed PostgreSQL plan/HA options changed in October 2026; do not assume new Standard Edition clusters can use standby nodes. Verify current account and pricing before spending. An HA service needs independently healthy broker nodes, load balancer and a durable store with a tested failover path, not just two processes.

## Target broker, preserving existing enrollment

1. Retain the canonical HTTPS MCP and device URL as an interface contract, initially through a narrowly audited Vercel-to-DO upstream adapter if necessary. The existing ChatGPT tunnel-client can continue forwarding to that same origin.
2. Existing Mac/Windows agents initially keep their authenticated outbound HTTP poll endpoint. The DO long-running broker holds the poll connection while waiting on a process-local event, not repeated database SELECTs. This is an interim backward-compatible path.
3. The durable store records device identities, hashed credentials, pairing/revocation, request fingerprint, principal, exact device, deadline, command lease/ownership and result receipts. Persistence occurs on meaningful transitions rather than continuously rechecking an empty queue.
4. After backward compatibility is proven, eligible agents can upgrade to authenticated outbound WebSockets with tested ping/pong, reconnect, queue backpressure and session replacement. Keep old long-poll fallback for older clients until deliberately retired.
5. If durable storage fails, no unrecorded new privileged request is dispatched. Live sessions may remain connected, but capability limits and explicit unavailable errors apply until persistence recovers.
6. The local agent still validates its own controls and executable tool scope. The cloud is a relay, not a substitute for local authority. Kocre operates under independent customer/entitlement/device binding.

### Data migration rules

- Copy ONLY the pc_connection schema and its related public dispatch RPC if temporarily preserving PostgREST. Never export/import the rental application tables or unrelated Supabase Auth users.
- A schema-only dump of pc_connection does NOT automatically include public.pc_connection_dispatch. Explicitly include function definition, grants, roles and any required extensions. Compare deployed PostgreSQL function to guarded migrations. Never run source-guarded migrations against an unknown drifted function.
- Preserve device UUIDs, token hashes, enrollment/revocation, last-seen/lease state, 24-hour receipt guarantees, fingerprint and exact principal identity. Never resurrect revoked devices.
- Preserve signed admin-ticket semantics and exact-data hashing. Avoid placing raw owner/device credentials in Git, issue comments, logs or the browser.
- Define one source of truth. Before cutover, temporarily stop NEW command submissions, allow in-flight work to finish or classify as UNKNOWN, take a consistent backup, import and independently verify counts/checksums, then activate ONE writer at the new endpoint.
- Do NOT blindly replay pre-cutover dispatched/unknown jobs. They must be reconciled against independently observed device receipts. Use a tested backout window with explicit reconciliation for work created after cutover.
- Preserve PC_PUBLIC_URL, canonical device URL, portal login/callback and MIME/streaming routes across the first migration. No forced device re-enrollment if identity and credentials are preserved, but validate with real enrolled devices.

## Required testing and release gates (targets, NOT achieved)

- Backward-compatible contract tests for all actions: list, invite, enroll, revoke, announce, heartbeat, poll, submit, complete, result, ack and signed administrative tickets.
- Synthetic load: at least 1,000 operations and >100 read-only controlled owner-device canaries, repeated on Mac and Windows across old/new agent versions.
- Cross-device and cross-tenant: zero successful unauthorized actions; verify wrong-device principal, revocation, exact capability and duplicate request IDs.
- Disable the DB in staging mid-request; verify no fabricated result and stable unknown-outcome reconciliation. Reconnect after 10-second, 20-second and 60-second outages without re-enrolling.
- Kill broker mid-dispatch; assert one-writer lease, no duplicate effect, correct timeout/unknown receipt and recovery.
- Verify private data handling, access logs and expiry. Monitor command p50/p95, journal commit time, presence accuracy, DB IOPS, queue depth, active sessions, broker readiness, available backup and restore.
- Require actual /ready to check broker and durable state separately from /health. Trigger alerts for readiness failures; run an independent remote canary at a chosen cadence.
- Establish acceptable RTO/RPO and verify in failover drills. A second DO instance and HA durable store are prerequisites to advertising high availability.
- Stage traffic and validate real read-only command, then a supervised benign end-effect. Production release decision stays NO-GO before those pass.

## Constraints and references

No production credentials, schema, Vercel variables, DO services, enrollment or connection paths changed in this ADR. Do not disrupt PR #49, PR #80, PR #81 or existing developer worktrees.

Repository files: cloud/connection/api/index.mjs; cloud/connection/src/store.mjs; cloud/connection/src/mcp.mjs; cloud/connection/relay/start.sh; cloud/connection/schema.sql; cloud/connection/README.md; relevant 20261019/25/26 migrations; docs/CONNECTION-DATABASE-INCIDENT-2026-10-19.md; GitHub issue #82.

Provider references:
- https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits
- https://supabase.com/docs/guides/platform/migrating-within-supabase
- https://docs.digitalocean.com/products/app-platform/details/limits/
- https://docs.digitalocean.com/products/databases/postgresql/details/pricing/
- https://docs.digitalocean.com/products/databases/postgresql/how-to/create/
- https://docs.digitalocean.com/products/networking/load-balancers/details/features/

DigitalOcean account resources are NOT yet inventoried: Mac lacks the doctl CLI; the connected plugin catalog did not expose DigitalOcean account management, and no signed-in DigitalOcean Chrome tab was available in the read-only browser inventory. Verify account access and existing DigitalOcean services before staging, and never reuse an unrelated Kocre or Tactical RMM server without a specific capacity/security review.
