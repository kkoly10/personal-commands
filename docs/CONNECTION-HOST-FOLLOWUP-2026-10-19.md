# Host follow-up and connection architecture

Scope SCOPE-026. Continues the incident checkpoint `2b89b6d` without changing the
Mac installation or the isolated Office research worktree. The owner explains
that Windows is offline because its system died; this is not assigned to the
cloud connection fault.

## What can and cannot be established about the original host

The shared database became unreachable around the last device-presence updates
at 07:13 UTC on October 19. PostgreSQL, PostgREST and PgBouncer logs stopped;
edge requests continued. The failure-window log summary has no explicit OOM,
disk-full, read-only, too-many-clients, deadlock, PANIC or FATAL event. Historical
CPU and memory data stops around 07:13. The selected 06:30–07:30 chart reports
9.24% CPU and 406.29 MB memory in its heading; these are chart summaries, not
proof that an instantaneous resource spike did or did not happen. Memory
commitment was above its plotted commit limit, which is a reason to investigate
host memory behavior, not proof of a kernel OOM.

After recovery, the database is about 43.5 MB with 15 current connections and
zero lock waiters. This excludes neither a historical spike nor a host/platform
failure. `pg_stat_statements` reset at 13:01:30 during the full restart; its new
counters cannot reconstruct the failed host. No claim of proven CPU-credit
exhaustion, full storage or application deadlock is made. Supabase's current
documentation describes shared CPU and disk-IO burst behavior; it does not
support diagnosing CPU-credit exhaustion merely from the Nano instance label.

The underlying host incident remains unclassified until the provider supplies
kernel/instance/supervisor evidence. A diagnostics-only support request is
prepared privately. Sending it requires the owner's explicit message approval;
it contains no credentials or customer records.

## Reproduced and corrected database write amplification

The authenticated dispatcher updated a device row for every internal queue
check even when `presence:false` and the session/timestamp were unchanged.
PostgreSQL creates an updated row version for an UPDATE matching an unchanged
row. At the first new observation, the device table reported 14,299 updates
since the recovered host started. This is a verified inefficiency, not the
proven cause of the original host outage.

The correction adds one predicate: write presence only for a real presence poll
(including legacy/JSON-null default behavior), or when binding a distinct first
session. Authentication, the device row lock, session fencing, queue claim,
expiry, receipt retention and effect reconciliation are unchanged. It does not
increase retry traffic, invent presence or requeue uncertain actions.

### Adversarial design and actual implementation checks

- Preserve empty-queue behavior, real/legacy presence, first-session binding and
  stale presence while skipping only redundant row versions.
- Prove a skipped presence UPDATE still allows queue dispatch; two concurrent
  PostgreSQL clients may claim one request only once.
- Wrong credentials and superseded sessions leave the synthetic queue untouched.
- Guard the exact deployed function definition; refuse drift, support idempotent
  replay, and test a guarded rollback. Preserve its owner, ACL, search path and
  existing SECURITY DEFINER setting rather than changing authority.

Tests run against a disposable PostgreSQL 17 cluster using a private Unix socket
and synthetic credentials. An independent AFTER UPDATE trigger counts actual
row writes. The valid original run failed three write-count checks (four test
failures including their parent), with three positive controls passing. The fix
reduces ten internal writes to zero. All eight PostgreSQL test entries then pass,
including migration replay/rollback/drift controls. Initial test-harness errors
(SQL NULL formatting and client timezone) are retained separately; those logs
are not counted as valid product reproductions.

The full cloud suite passes 43/52 checks with nine explicit live-Supabase skips.
The full agent suite passes 559/572 with 13 Windows-only skips. No new native
source changed, so previous isolated native build artifacts were reused; the
installed Mac binary and process remain unchanged. Fixture clusters are stopped
and removed, with their emitted paths independently checked.

## Actual connection database change

The owner requested resolution of the database issue. The narrow guarded
migration was applied to the existing Personal Commands dispatcher only. It
creates no business tables, modifies no rental rows, changes no grants or
credentials, and requires no Mac restart, paid upgrade or cloud application
deployment. The rollback was exercised in the disposable cluster, not on live
traffic.

Before function MD5: `0ac629e9da81cda0ac0d7606974b8a4a`.
After function MD5: `954501e4ec29421d156a229d303a8f50`.

Actual readback confirms the intended definition. Function owner/ACL/search path
and the hash of every other public function match the pre-change snapshot. All
128 public business tables remain present. A fresh bound Mac health request
succeeds in Full Control under PID 63070 and the same installed release
`1b2e906ebdbec3761d1dacebd904223792210472`. This corrects excess writes; it does not
certify permanent host availability or repair an unproven host/platform fault.

The earlier HTTP readiness/timeout/receipt patch remains local source only;
this database migration does not imply that Vercel application code was deployed.

## Cloud, local and commercialization

The recommended consumer product uses a managed cloud relay plus a small local
companion. The relay supplies a stable ChatGPT/web/mobile endpoint and account
device discovery. The companion executes on the owner's machine and enforces
the existing local OS permissions and stop/privacy controls. A direct local MCP
option benefits compatible desktop clients and self-hosted customers. It does
not make a phone's ChatGPT reach localhost when the remote relay is unavailable.

For a commercial rollout, separate Personal Commands' production database from
the rental application's free Nano project, size it from measured load, and
qualify recovery/backup/outage behavior. Two relay replicas sharing one database
do not remove that database dependency. A paid plan alone is not a reliability
certificate. No spending or provisioning change was made in this continuation.

The current setup should be packaged as one signed companion installer with
autostart, updates and visible connection diagnostics. Customers should not have
to compile Swift, edit LaunchAgents or operate a personal cloud project. These
are packaging and production-readiness requirements, not reasons to eliminate
the local executor.

## What Desktop Commander actually uses

Desktop Commander's official remote MCP documentation describes a hosted relay
at `mcp.desktopcommander.app/mcp` plus a device agent launched on the user's
computer. Its local-only stdio MCP variant is separate. The remote plugin does
not remove the local agent. Read-only process inspection found Desktop Commander
processes on this Mac (PIDs 1177 and 1274); no commands or configuration were
changed through them. Its account discovery reported Online, but a live ping in
this observation failed. That single result is not a comparative reliability
benchmark. The hosted server implementation is proprietary, so its internal
database, failover and hosting topology are not asserted.

Personal Commands needs local software for the same basic reason: local files,
terminal and native applications execute on the user's computer. Its richer
native UI operations additionally require the applicable macOS permissions. A
ChatGPT plugin is the client-facing connection, not a replacement for those OS
permissions. The difference is that the present Personal Commands setup exposes
more engineering setup work; commercialization should hide that behind a
supported installer and managed service.

## Primary sources consulted

- [Desktop Commander remote architecture](https://github.com/desktop-commander/remote-desktop-commander)
- [Official device setup](https://github.com/desktop-commander/remote-desktop-commander/blob/main/docs/SETUP.md)
- [Supabase compute and disk](https://supabase.com/docs/guides/platform/compute-and-disk)
- [Supabase IO interpretation](https://supabase.com/docs/guides/troubleshooting/interpreting-supabase-grafana-io-charts-MUynDR)
- [PostgreSQL 17 UPDATE semantics](https://www.postgresql.org/docs/17/sql-update.html)
- [Apple screen-recording access](https://support.apple.com/guide/mac-help/control-access-screen-system-audio-recording-mchld6aa7d23/mac)
- [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels): private tunnels do not satisfy public-plugin distribution; public plugins require a stable publicly reachable HTTPS MCP endpoint.

Private red/green logs, host observations, original function backup, rollback,
support draft and live readback are under
`~/Documents/PC-Host-Investigation-20261019T161743Z/`.
