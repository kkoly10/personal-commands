# Local continuation handoff — Personal Commands reliability

**November 30, 2026. Owner requested local continuation.** This is the current resume point, not a new implementation or a claim of installed recovery. The earlier project instructions remain in force; where older dated notes call a different task "next," follow this handoff for reliability work. No production files, devices, credentials, or settings were changed during this handoff.

## 1. Exact resume point

- Repository: https://github.com/kkoly10/personal-commands
- Last verified runtime baseline on main: `bd6e15799c8e28b9002d12f466abb61305e94d64` (merged PR #158).
- Local continuation branch: `work/local-reliability-continuation-20261130`, based on that main commit. Handoff commits are documentation only; do not confuse them with a signed runtime release.
- On the Mac, the existing source worktree is `$HOME/Documents/PC-Reliability-20261129/architecture-audit-source`. Use it rather than starting another clone. Existing dependencies are present. Other worktrees and the Windows QA exports are separate and must not be reset.
- Local diagnostic backup directory: `$HOME/Documents/PC-Reliability-20261129/local-handoff-20261130`. The archive contains only nine source fixtures, with a SHA-256 manifest and verified extracted copies. The original hidden fixture files remain under `agent/tests/`. They are intentionally not committed to the production branch or added to the standard test suite: their original assertions reproduce defects, not desired behavior, and some duplicate earlier fixtures. Do not run them all as release acceptance.
- Before making changes locally, inspect `git status --short --branch`, fetch main, compare the current baseline and preserve any newer work. Read AGENTS.md and this handoff first. Do not read or export secret-bearing local config files unnecessarily.

## 2. Authoritative documents and merged work

| Document | Purpose |
| --- | --- |
| [Product-first ADP](SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md#product-first-adp--owner-correction-november-29-2026) | Revised engineering requirements: challenge the actual product outcome and failure domains, not only the implementation. |
| [Complete architecture audit](ARCHITECTURE-AVAILABILITY-AUDIT-2026-11-29.md) | All 33 distinct findings, reproduction evidence, positive controls and limits. |
| [Consolidated remediation order](ARCHITECTURE-REMEDIATION-2026-11-30.md) | Five root failure domains, correction sequence and precise native verification evidence. |
| [Grand vision](GRAND-VISION.md) and [dated handoff](GRAND-VISION-HANDOFF-2026-11-28.md) | Product and Kocre IT context, prior integration work, exact source history. |
| [Windows idle restart](WINDOWS-IDLE-RESTART.md) | Current conditional reboot proof and remaining requirements. |
| [Shared release publishing](SHARED-FLEET-RELEASE-PUBLISHING.md) | Existing signed fleet distribution path. |

| PR | Work | Source/merge reference | Status |
| --- | --- | --- | --- |
| [153](https://github.com/kkoly10/personal-commands/pull/153) | Product-first ADP and initial reliability audit | `bc1ea9371e700d77b8c2818e7148a98d69fd7cfd` | Merged docs |
| [154](https://github.com/kkoly10/personal-commands/pull/154) | Full 33-finding audit | `aa9aec94bbc31f901740e770a5e3b5d080005d4c` | Merged docs |
| [155](https://github.com/kkoly10/personal-commands/pull/155) | Optional update reporting cannot block a verified executor; retry and degraded telemetry | `b03c2f9a4e943a36f26540d534da1db5cbd41264` / `05ff75a71628ecf8e2bc3f6043ed5629d47738e9` | Native-tested, merged; not installed |
| [156](https://github.com/kkoly10/personal-commands/pull/156) | Local execution independent of cloud catalog announcement; old ACK cannot authorize outdated polling; partial optional-provider separation | `7153dc2f88b05f21bf9c5f5045afa7ed749152c9` / `389a091dde1c78df61efd869351157f560bf4425` | Native-tested, merged; not installed |
| [157](https://github.com/kkoly10/personal-commands/pull/157) | Later-boot Windows idle recovery with existing birth witness; explicit witness-capture status | `8a9fc1c7942b9951a75a974848b8b8cdb9b0f623` / `32ad4627f24e1c4cc3316f499abcf05c8844e0f6` | Partial, native fixture-tested, merged; actual reboot unverified |
| [158](https://github.com/kkoly10/personal-commands/pull/158) | Shared canonical dispatch journal reader; incomplete temporary publications preserved, not trusted as completed effects | `f92043cec1709bf462d9d70bccabb6ddd08648f0` / `bd6e15799c8e28b9002d12f466abb61305e94d64` | Native-tested, merged; not installed |

Earlier related groundwork is already included in this baseline: PR 148 idempotent result completion, PR 149 bounded exact receipt delivery retry, PR 150 Mac local attach, PR 151 Windows local attach, and merged encrypted result-outbox source `20da1ebe0ba5e5ab233e230b134b6c9125a2d194`. Do not undo these or duplicate their functionality. The latest source-level corrections address 3/33 findings, partially address 2/33, and leave 28/33 without a source correction in this remediation series. All 33 remain pending final installed/product qualification; an audit finding count is not a percent-complete metric.

## 3. Exact defect ledger (canonical row order)

The IDs below follow the audit's actual row order, not any earlier conversational renumbering. Open means no complete corrective source evidence; a merged source correction is not an installed fix. The historical audit itself remains unchanged.

| ID | Priority | Finding | Current disposition |
| ---: | --- | --- | --- |
| 1 | P0 | Ordinary reboot strands a healthy installed runtime. Historical outcomes and current resource ownership are coupled. | Partial: later-boot idle proof only (PR 157) |
| 2 | P0 | Availability assumes a signed-in desktop user. | Open |
| 3 | P0 | Optional update-reporting journal can strand core execution. | Native-tested source correction (PR 155) |
| 4 | P1 | Windows local attachment has no recovery after transient initialization failure. | Open |
| 5 | P1 | Encrypted result outbox is not reliable across intermittent reconnect/new session. | Open |
| 6 | P1 | Retired Mesh provider remains coupled to primary startup and handoff. | Partial: provider provisioning removed from primary startup wait (PR 156) |
| 7 | P1 | Status-file failures can turn into runtime failures. | Open |
| 8 | P0 | An interrupted atomic dispatch-journal publication can strand the bridge. | Native-tested source correction (PR 158) |
| 9 | P0 | A torn idempotency journal tail blocks all runtime initialization. | Open |
| 10 | P1 | Interrupted outbox publications can permanently exhaust result retention. | Open |
| 11 | P0 | Missing idempotency history is treated as a fresh profile after process restart. | Open |
| 12 | P0 | A dead execution child leaves the transport reporting connected. | Open |
| 13 | P1 | Browser lifetime session capacity is exhausted by closed history. | Open |
| 14 | P0 | An abandoned client-registry lock can prevent credential revocation and enrollment indefinitely. | Open |
| 15 | P0 | Stale idempotency lock reclamation does not establish that the original owner stopped. | Open |
| 16 | P1 | Journal compaction becomes repeated full-history rewriting. | Open |
| 17 | P1 | File resource arbitration misses hard-link aliases. | Open |
| 18 | P0 | Post-effect disk-full errors lose explicit effect uncertainty. | Open |
| 19 | P1 | A damaged cached release artifact never self-recovers. | Open |
| 20 | P0 | Cloud metadata publication blocks local execution during reconnection. | Native-tested source correction (PR 156) |
| 21 | P1 | Interrupted Windows local-attach enrollment leaves a persistent half-commit. | Open |
| 22 | P1 | Failed download submission creates a phantom running job. | Open |
| 23 | P0 | Full ordinary cloud concurrency blocks health and cancellation. | Open |
| 24 | P0 | Transient failed update watermark publication disables an otherwise intact verified executor. | Open |
| 25 | P1 | Routine history reaches a global lifetime capacity and disables independent scheduled routines. | Open |
| 26 | P0 | A short filesystem write can produce a corrupt completed download despite an expected digest. | Open |
| 27 | P0 | Emergency Stop can miss live transfers outside a paginated recent-history list. | Open |
| 28 | P0 | Revocation racing a newly starting transfer can leave its asynchronous work running after access is denied. | Open |
| 29 | P0 | Normal result delivery lacks the revocation fence used by retained-result recovery. | Open |
| 30 | P1 | One stalled routine preflight blocks independent queued work for another owner. | Open |
| 31 | P1 | Synchronous routine completion evidence remains nonterminal for update readiness. | Open |
| 32 | P1 | DownloadManager has no explicit progress/overall lifetime deadline independent of its fetch implementation. | Open |
| 33 | P1 | Completed downloads retain unbounded live job metadata and controllers. | Open |

Primary failure-domain groupings (canonical IDs):

- Lifecycle/custody/readiness: 1, 2, 7, 12, 31.
- Optional service and transport isolation: 3, 4, 6, 19, 20, 23, 24, 30.
- Durable state, commit and replay integrity: 5, 8, 9, 10, 11, 15, 18, 26.
- Resource lifetime, capacity and concurrency: 13, 16, 17, 22, 25, 32, 33.
- Credential/control lifecycle: 14, 21, 27, 28, 29.

## 4. What the tests established

| Source slice | Mac | Windows GK1O0VJ |
| --- | --- | --- |
| PR 155 | 51 pass, 1 skip | 52 pass |
| PR 156 | 99 pass, 2 skips | 73 pass |
| PR 157 | 41 pass, 3 skips; changed telemetry assertion passed separately | 42 pass, 2 skips |
| PR 158 | 79 distinct passes, 3 skips (77-suite passes + two new history probes) | 70 pass, 4 skips |

All listed runs had zero failures. Suites overlap; do not add the numbers to claim unique tests. Windows used Node v24.15.0, exact exported candidate source, matching locked dependencies and matching previously built native QA helpers. Mac used its installed Node executable. The updated code was tested in disposable native profiles, with actual fixture file effects and controlled network, boot and I/O observations. No production reboot or signed release rollout was performed. Linux cold-history source tests ran on Mac and Windows, not on a native installed Linux endpoint. Seven GitHub-hosted jobs were unable to start because of billing/payment limits; local verification is the owner's source merge standard.

Original fault evidence additionally includes: download short writes reproduced on both native OSs (4096 reported, 2048 persisted, expected hash falsely reported); stalled body and retained job objects reproduced on both; actual loopback TLS disconnect/reconnect positive control; 13 existing synthetic account/auth/store positive controls; 10,001 dispatch-record streaming regression. These do not establish endurance or public-launch qualification.

Local QA locations on Windows GK1O0VJ, under `$HOME\Documents\`:
- PC-Architecture-Audit-QA-20261130
- PC-Fleet-Reporting-Isolation-QA-20261130
- PC-Independent-Cloud-Catalog-QA-20261130
- PC-Later-Boot-Recovery-QA-20261130
- PC-Dispatch-Reconciliation-QA-20261130

These are isolated exact-source exports with reused QA dependencies/native binaries. They are not installed agent directories. On Windows use the local repository `$HOME\Documents\PC-GK-Recovery-Fix-20261126` only after checking its current worktree and preserving existing work.

## 5. Last known real-device evidence and blockers

These are historical observations, not current live status. Refresh actual device connectivity and safe recovery access before acting.

- GK1O0VJ: actual planned restart on November 29 stranded the supervised runtime despite working network/relay and Desktop Commander. Worker exit 79 / UPDATE_CHANNEL_RECOVERY_REQUIRED; selected custody receipt and prospective birth witness missing. Earlier installed source `8aee0a9af516087759a3f301044e28a6beb7da6c`. Actual read-only native boot/Scheduler/owner-session scope query later succeeded, with both evidence files still missing. Earlier inspection showed 1,590 completed dispatch rows, two old ready browser receipts with no matching managed browser processes, four uncertain tasks, and separate maintenance/document histories that need exact reconciliation. Do not assume those historical counts are still current or that all effects are settled.
- Mac: installed source previously `9850e6d` (not reverified at handoff). User LaunchAgent, no system-domain service; earlier cold repair retained historical unknowns, and prior readiness records still need reconciliation. Mac data-volume observation was 11 GiB free (95% capacity), 2.3 GiB in retained release trees, 470 MiB updater data and 3,363 dispatch entries. These are observations, not proof of an RSS leak or that the agent caused disk pressure.
- MROET3A: last observed using older source `ff676a0`, supervised adoption remains unqualified; prior TP-Link Wi-Fi power-saving correction was separate. Desktop Commander was offline at the last device list; refresh rather than assuming physical state. Do not confuse its networking issue with GK's runtime recovery refusal.
- Tailscale is the independent owner recovery path. Desktop Commander is a secondary authorized recovery mechanism. Mesh/DigitalOcean infrastructure was retired; do not recreate servers or add paid dependencies. No new signed fleet release from these four remediation PRs has been installed or verified.

## 6. Next implementation — finish the shared cold-start lifecycle

The next task is **native custody and historical resource reconciliation**, not another wholesale audit or speculative architecture rewrite.

1. Preflight current main, the live target, exact signed selected release, native exclusive authority, actual process ownership and recovery access. Preserve installed state and live work. Use read-only diagnostics first. Distinguish absent old clean receipt from an actually live predecessor. If the target is unavailable, continue portable fixture work on an available machine.
2. Compare the existing native recovery observers and runtime managers before adding new mechanisms. Key source files: `agent/src/companion/updating-connection.mjs`, `windows-idle-restart.mjs`, `windows-cold-boundary.mjs`, `windows-offline-fleet-repair.mjs`, `mac-offline-fleet-repair.mjs`, `agent/src/device-authority.mjs`, `agent/src/devices/runtime-bridge.mjs`, `dispatch-journal.mjs`, `hosted-runtime.mjs`, `agent/src/updates/runtime-readiness.mjs`, `cold-mac-history.mjs`, and `windows-frozen-idempotency.mjs`. Existing signed repair paths remain relevant to legacy installs. Do not use an unverified marker, a guessed PID, or manual deletion as proof of custody.
3. Design the smallest shared contract: verify present native exclusive authority and exact selected signed release; distinguish live local resources, terminal receipt-delivery uncertainty, and historical effect uncertainty. Browser/task/download/process/maintenance/document owners must be reconciled against native observations and durable records. Keep previous operation IDs, exact replay protection, and unknown outcomes. Do not manufacture old clean receipts, blindly replay work, reset authorization, or silently promote unknown effects to completed. If conflict scope or ownership remains unclear, expose truthful degraded diagnostics and hold affected work; only independently established ready capabilities should resume.
4. Write a small decisive corrected-behavior fixture for missing birth/clean evidence and interrupted work; verify real native ownership, no duplicate effect and independent new work when the affected resources permit it. Preserve existing signed-update, Stop/Private, revocation, resource/owner and rollback regressions. Qualify on Mac and Windows; use actual authorized installed reboot tests only after a separate recovery path and signed candidate are verified.
5. Then correct the remaining durable state, resource and credential defects by the five grouped causes. Start with torn/missing idempotency history and crash-safe exclusion; do not create 33 bespoke patch systems. Release via the existing signed channel, read back actual runtime source on every enrolled target, and report offline/deferred devices. Endurance, physical network partition/sleep-wake, native rollback and multi-tenant acceptance follow foundational correction. Public launch remains blocked.

## 7. Local Codex resume prompt

Open the existing Mac worktree in Codex and give it this instruction:

> Read AGENTS.md, START_HERE_FOR_CODEX.md, docs/LOCAL-RELIABILITY-HANDOFF-2026-11-30.md, the original 33-finding audit and the remediation order. Continue from the verified source baseline, preserving other local work. Implement the next native custody and historical-resource reconciliation task using the revised product-first ADP and proportionate tests. Challenge the architecture before coding. Preserve signed releases, owner controls and exact operation outcomes. Reuse the existing recovery mechanisms; do not recreate Mesh or add dependencies without a demonstrated need. Verify on actual Mac/Windows disposable fixtures, independently distinguish source versus installed results, and document the exact remaining blockers. Do not declare public-launch readiness or restart live devices on the strength of fixture results alone.

For a quick local terminal preflight:

```sh
cd "$HOME/Documents/PC-Reliability-20261129/architecture-audit-source"
git status --short --branch
git log -5 --oneline
node agent/scripts/check-roadmap.mjs
```

The nine .adp diagnostic files should remain available locally. Use them to understand reproduction, not as corrected acceptance tests; some assert the previously defective behavior by design. Existing normal tests and targeted corrected assertions are the regression suite.

## 8. Release review boundary

The handoff preserves the audit, tests, source and next steps. It is not an installed release. No actual reboot, device recovery, long-duration stress qualification or public launch is claimed. The owner has asked to take over locally; do not automatically trigger another implementation phase from this documentation operation.
