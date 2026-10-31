# DigitalOcean connection broker — STAGING ONLY

This is an independent connection transport target for the existing Personal Commands cloud API. It is **not deployed**, **not connected to any real device**, and **must not be selected in production** until the migration gates in [the concurrent architecture PR #83](https://github.com/kkoly10/personal-commands/pull/83) pass. The old Vercel/Supabase dispatch remains the default.

## Interface and isolation

`PC_CONNECTION_BACKEND=broker` on the existing public connection API selects a separate HTTPS `PC_BROKER_URL` and **dedicated** high-entropy `PC_BROKER_TOKEN`. The broker exposes `POST /v1/dispatch` (an action and body) and `POST /v1/wait` (a device ID, token hash and session), plus `/health` and authenticated `/ready`. The public API continues exposing the same MCP, device, mobile workspace and admin paths. The OpenAI tunnel URL and installed devices need not change for the initial compatibility phase.

The broker uses the PostgreSQL dispatch function to preserve the existing persisted enrollment, revocation, request-idempotency, signed admin ticket and receipt rules. One idle long-poll triggers an initial durable check and one final check on signal/timeout; it no longer repeatedly queries SQL every second. The broker signals a device only after the SQL transaction for `submit`/`admin_submit` commits.

**Important limitations:** The current signal queue is single-process and ephemeral *only for wake-ups*, never for requests. Only deploy one broker instance. A broker crash before a wake-up can delay discovery until the next device poll. Cross-instance notification/failover, integration testing against an isolated live PostgreSQL schema, backup restoration, and real device canaries are required before high availability claims. The database itself is still necessary for durable state, but **Supabase is not**.

## Staging on an existing DigitalOcean Droplet

1. Inspect current Mesh/Tactical RMM service isolation, CPU/RAM/disk headroom, open ports, backups, and SSH operator permissions. Do **not** stop existing services or reuse their database credentials. Create an isolated staging directory and Docker Compose project.
2. Create a private `broker/.env` (excluded from Git) with `PC_POSTGRES_PASSWORD`, `PC_DATABASE_URL` (a URI-encoded password, connecting to the `pc-transport-db` container), `PC_DB_TRANSPORT` and a distinct 43+-character `PC_BROKER_TOKEN`. Never print secrets in commands, logs, GitHub or browser content.
3. Use `docker compose --env-file broker/.env -f broker/compose.staging.yml config` to inspect configuration and `docker compose ... up -d --build` only after a service isolation review. Database port is container-only; the broker port binds **host loopback**, not a public IP. The broker's readiness remains unavailable until the isolated database has an exact validated schema and transport hash.
4. Before migrating any real data, compare the **live** SQL function and schema to the repository migrations. Import only `pc_connection` tables/config/rows and `public.pc_connection_dispatch` plus grants/required extensions. Preserve UUIDs, hashed credentials, revoked devices, request IDs, fingerprints and receipts. Do not import rental application tables or Supabase Auth users. An unverified schema dump, or one lacking the public RPC, is insufficient.
5. Give Vercel a dedicated HTTPS broker origin with TLS and server-to-server authentication. Test the broker privately first. Keep `PC_CONNECTION_BACKEND` unset in production until reconciliation and rollback tests pass. Do not send live write traffic to two active stores.
6. Test pairing, revocation, wrong-device rejection, signing, duplicate request IDs, receipts, crash/reconnect, SQL outage, and restore on staging. Then run controlled read-only canaries against one enrolled device before any production decision.

## Rollback and release

Never replay an ambiguous dispatched operation. Drain or classify in-flight requests before a one-writer cutover, preserve a consistent backup and verified receipts, and restore the previous endpoint only with explicit reconciliation of any new writes. A green `/health` proves only process liveness; authenticated `/ready` confirms only schema reachability, not command success. Perform an actual read-only device command and verify its returned receipt as an independent release gate.

There is no cost increase from this repository work. Deploying containers onto an existing billed Droplet can avoid an additional VM bill, but it does **not** eliminate the single-host failure domain. Budget and availability requirements should determine any later replicated service.

## Outstanding ADP failures

- Broker server HTTP and real Postgres canaries are **not yet validated**; only syntax, the existing store/adapter tests, and the unaffected main suite have been exercised.
- The existing owner-side `ConnectionStore.call()` receipt loop still polls for results every 200 ms. Add broker-side receipt completion notifications before claiming all routine SQL polling is removed.
- Stage and verify PostgreSQL extension/function permissions and exact live schema drift before copying any real rows.
- This proof-of-concept is not a production/high-availability release; deploy, identity preservation, one-writer cutover, rollback and backup/restore remain NO-GO.
