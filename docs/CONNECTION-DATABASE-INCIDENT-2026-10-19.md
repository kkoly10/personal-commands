# Cloud connection incident — October 19, 2026

Scope SCOPE-025. This operational investigation is separate from the preserved
Office research checkpoint `9cb27c6`. It does not qualify overall reliability
as 10/10 or replace physical sleep/wake, reboot, cross-network and outage-soak
acceptance.

## Observed failure and causal limits

The owner's ChatGPT screenshots reported `CONNECTION_DATABASE_UNAVAILABLE` and
numeric code `23`. Fresh bound `system.health` and `devices.list` calls reproduced
code 23. An authenticated cloud admin device-list request also returned it after
10.11 seconds. The cloud web process's `/health` returned HTTP 200 at the same
time. This endpoint only returned a constant service name.

Authenticated loopback MCP `system.health` independently succeeded: Mac PID
63070, installed source `1b2e906ebdbec3761d1dacebd904223792210472`, Full Control,
and no human stop or safety hold. The existing cloud worker was reconnecting,
with 504 failures and reason 23 at the initial observation. The old Mac tunnel
and standalone worker had been deliberately retired during the shared-cloud
rollout; their absence is not this incident's defect.

Supabase management SQL failed to establish a database connection. The project
dashboard reported Unhealthy with unavailable current host metrics, despite the
metadata API initially returning ACTIVE_HEALTHY. The gateway itself responded
promptly to an unauthenticated request, and the public provider status page
reported no general incident. These observations locate the live failure at the
shared database/service dependency, not the Mac executor. They do not establish
why the database host became unavailable. Retained PostgreSQL logs show ordinary
checkpoints; PostgREST logs show request timeouts. No CPU, memory, disk or network
root cause is asserted from absent metrics or historical averages.

## Reproduced source defects and narrow corrections

1. `ConnectionStore.rpc` leaked native TimeoutError's numeric DOMException code
   23. Normalize database timeouts and connection/invalid-body failures to safe,
   specific string codes. Preserve explicit domain refusals and never retry an
   RPC automatically.
2. Static `/health` could be mistaken for readiness. Preserve its cheap public
   liveness contract, label readiness as not checked, and add owner-authenticated
   GET `/ready`. It probes actual persistence and returns 503 on failure. It
   returns no device metadata and explicitly does not probe device reachability.
3. A timeout after submitting a command lost the stable ID needed for recovery.
   Preserve the request ID, exact device ID and unknown outcome through HTTP and
   MCP errors; offer only `devices.receipt` reconciliation. A real disposable
   HTTP fixture commits an owned file effect, loses its ACK, and verifies the
   receipt without another write. No blind retry or alternate-device fallback
   is added.

Discovery failure now explains that neither computer's physical offline state
has been established. Existing original-Mac routing, explicit device routing,
privacy and stop errors remain intact.

## Adversarial review and test boundaries

Original red logs and all intermediate results are retained privately under
`~/Documents/PC-Connection-Incident-20261019T124420Z/`. The initial targeted run
had six failing checks; the later independent lost-receipt challenge reproduced
two additional failures before their fix. The corrected cloud suite has 35
passing checks, zero failures, and nine explicitly skipped live-database checks.
No unavailable live database test was silently converted into a mocked pass.

Additional challenges cover malformed/null response bodies, numeric exceptions,
private error details, unauthenticated readiness, invalid successful data,
zero-device readiness, exact receipt identifiers, privacy refusals and unknown
outcomes. A passing readiness result is not advertised as proof of connected
devices or future reliability.

The first full agent run lacked this new worktree's native build artifacts:
553 passed, five failed and 14 skipped. All five failures identified missing
local build prerequisites. The three native helpers were then compiled and
signed locally; no helper was installed, activated or granted permissions.
The fresh final agent suite passed 559 checks, failed zero, and skipped 13 of 572 total checks. The syntax/build consistency check passed for 270 JavaScript modules, and the roadmap check preserved all 1,169 original fragments. All 13 final agent skips are Windows-only checks on this Mac. The separate cloud suite skipped nine live-database tests. These are reported separately, and neither suite establishes remote availability.

## Live recovery

The owner separately authorized the shared production project's fast database
reboot and, after SQL/discovery remained unavailable, the full project restart.
The latter was observed as RESTARTING by the management API. These affect the
existing shared rental-software project, which the owner approved knowingly.
No table data, schema, credential, paid plan, permission, Full selection, stop
artifact or application deployment was changed.

The full restart completed. SQL reports the new postmaster start at 13:01:30 UTC; PostgREST finished loading its schema cache at 13:02:48 UTC. After its existing backoff, the unchanged Mac worker reconnected automatically: the actual bound health request completed at 13:04:04 UTC under the same PID 63070, same installed release, Full Control and no stop/hold. Actual bound device discovery and RAM/swap diagnostics then succeeded too. Windows remained offline with its pre-incident last-seen timestamp; no Windows recovery is claimed.

The diagnostics patch remains local source only. This operational recovery does not prove the original database-host cause is repaired permanently or that the system is 10/10 reliable. Both cloud connector replicas still share one database dependency.

## Primary references checked

- [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)
  distinguishes a running client, local readiness and actual MCP traffic.
- [Supabase SQL connection timeout troubleshooting](https://supabase.com/docs/guides/troubleshooting/failed-to-run-sql-query-connection-terminated-due-to-connection-timeout)
  recommends checking resource history and warns a restart may only be a temporary
  remedy. This incident has not proven overload as the initiating cause.
- [Supabase public status](https://status.supabase.com/), captured at incident time.

No push, main merge, cloud code deployment, installed-agent replacement or new
security/approval subsystem is part of this checkpoint.
