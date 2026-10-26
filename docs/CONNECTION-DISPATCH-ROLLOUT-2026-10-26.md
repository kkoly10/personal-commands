# Connection dispatch production acceptance — SCOPE-060

This is the rollout record for the source qualification in [CONNECTION-DISPATCH-LOAD-2026-10-26.md](CONNECTION-DISPATCH-LOAD-2026-10-26.md). The source report remains an unchanged account of the earlier isolated checkpoint. The database host's initiating failure remains unproven, and commercial availability is not qualified by this rollout.

## Delivered source and database

- [PR #42](https://github.com/kkoly10/personal-commands/pull/42) was squash merged to `main` at `a09a27ff4bef524c949cbab73438335c3451d502` on 2026-10-26 16:37:02 UTC. A fresh `git fetch` confirmed `origin/main` at that SHA.
- Git integration built a READY production Vercel deployment, `personal-commands-connection-aa0vcykzy-komlan-kouhikos-projects.vercel.app`, from that commit. Production HTTP logs showed the Windows device poll route returning 200 with the new roughly four-to-five-second idle cadence. This deployment changes the cloud connection service; it does not update installed desktop agent binaries.
- Before SQL migration, the live `public.pc_connection_dispatch(text,text,jsonb)` function hash was `ca2c56bbc08baafa34de204c00062830e402a58c1e403789fc22055d827686bd`, matching the guarded migration's exact prerequisite. The forward migration was applied once to `rental-software` (`gotyqamdmjxadntkvhkk`). The live post-migration SHA-256 is `866f1c47e25061a16eba73da781a3f52662aa63aa70fe31afc5118cc87d80a51`, matching the tested target. Its owner remains `postgres`, `security_definer` remains true, and its four existing role grants are unchanged. The source-guarded rollback is retained at `cloud/connection/supabase/rollback-dispatch-load-shedding.sql`.

## Live readback

The Supabase project reported `ACTIVE_HEALTHY` after rollout. At 2026-10-26 16:44:56 UTC, the dispatch query's cumulative `pg_stat_statements.calls` was 367,553. At 16:46:08 UTC it was 367,640: 87 calls in 72 seconds, approximately 1.21 calls/second across four active devices and other connection operations during that short window. Its cumulative mean execution time was 3.445 ms at the second sample. This is a short post-change observation, not a comparable before/after load test or proof that the Disk IO budget has recovered.

A separate 16:47–16:48 UTC sample rose from 367,776 to 367,903 calls in 92.3 seconds, approximately 83 calls/minute across four live devices. The signed-in Supabase dashboard showed `rental-software` on Free/Nano with 15% seven-day **Disk IO burst balance** remaining for October 19–26, about 0.235 GB of the 0.5 GB billed database allowance used, 2.089 GB egress in the billing cycle, and 1.509 GB log ingestion marked upcoming. The Disk IO percentage is performance headroom, not a monetary budget. SQL measured the private `pc_connection` schema at about 185 MB, 2,609 request rows, and no pending requests; most request table space is TOAST data. CPU, memory and connection snapshot in the dashboard were about 15%, 49%, and 8/60 respectively. These are point observations and do not qualify sustained capacity.

Fresh Personal Commands `system.info` operations completed on Windows 10 and Windows 11, and separate `devices.receipt` lookups confirmed the same completed request IDs (`42b85070-9c03-40fa-95af-041bd96286c0` and `3279c7c4-1294-4ed4-9e50-1f7c9e394854`). A fresh `devices.list` showed Mac, both Windows devices, and the DigitalOcean browser worker online. A live SQL read at 16:46 UTC found four non-revoked devices and zero queued/dispatched requests.

One call during the Vercel deployment handoff timed out before any new request row appeared in the database. A retry with a stable request ID completed. The precise handoff cause is unknown; no duplicate completed effect was observed. This remains an availability issue to monitor, not a proven data-loss event.

## Remaining gates

- Measure Disk IO balance, CPU, latency and dispatch rate under sustained/comparable load. The current 15% balance warrants monitoring. The project is on small compute, and a short healthy read does not establish reliability at commercial scale. See [Supabase's Disk IO explanation](https://supabase.com/kb/troubleshooting/exhaust-disk-io).
- Do not move dispatch to the dedicated Personal Commands Auth project merely to transfer load. Its project `bubpvvudboubngfyofhd` was recorded on Free/Nano compute; the current Supabase connector cannot access that organization to verify present health or capacity. A migration would require the complete device/request/transport state, a coordinated application switch and tested rollback.
- The new Mesh recovery service and web-app remote control UI are separate tracks. This SCOPE-060 rollout did not change owner controls, installed agents, or Windows upgrade state.
