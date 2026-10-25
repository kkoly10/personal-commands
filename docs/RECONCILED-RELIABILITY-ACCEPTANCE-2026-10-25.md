# Reconciled reliability release — installed acceptance

Date: October 25, 2026.
Runtime release: `f30ca0a04aa87ab9fa418666611f168329e8df38`.
Repository: `kkoly10/personal-commands`, PR 37, branch `release/reliability-20261025-1955`.

## Release result

The reconciled runtime is installed on the owner's Mac and Windows development PC. Both run the same source revision. Three bounded full-stack development workflows completed on each platform, including independent persistence checks and confirmed fixture cleanup. This is an acceptance result for six defined workflow executions, not a universal reliability rate or qualification of every feature/provider.

The existing Windows 10 upgrade computer, its backup, and the concurrent maintenance workstream were not modified. No new paid infrastructure was created. No application-control, authentication, Full/Restricted, Stop, or privacy policy was weakened.

## What was delivered

The four original fixes are reconciled with PR 30:

1. Explicit nested operation identifiers remain stable across task wrappers; legacy interrupted journals retain their original key strategy.
2. Failed tasks retain bounded process session/exit evidence so the original output can be inspected without repeating the command.
3. Historical failed-command receipts cannot become successful task steps. Unknown outcomes remain uncertain; partial writes are not silently replayed.
4. Reading an earlier nonzero process result is treated as an observation, not a newly executed failure.

PR 30 request-context immutability, maintenance receipts and effective authorization checks remain intact. Additional native-error reporting preserves Windows policy-denial codes instead of returning an unhelpful generic failure. It performs no automatic retry and grants no new permissions.

## Installed systems

| System | Exact device | Installed runtime |
|---|---|---|
| Mac | `944ba56a-aa36-4e55-90d5-e3c143c5f5d5` | `f30ca0a04aa87ab9fa418666611f168329e8df38` |
| Windows development PC, DESKTOP-GK1O0VJ | `cdd440c8-12f0-4ef0-9dfe-f021f012c8cf` | `f30ca0a04aa87ab9fa418666611f168329e8df38` |

The Windows runtime update completed at 20:36:38 UTC using the supported source overlay. Existing native executables were retained byte-for-byte, their launch preflight passed, source/native provenance verified, the connection recovered, and the disposable updater task was removed.

The Mac update completed at 20:48:05 UTC using the previously qualified operator handoff. Its two human-controlled managed browsers retained the same browser PIDs, session IDs, profiles, selected page IDs and tab IDs. Their controller remained human. No page navigation or website action was replayed. This verifies this particular operator-assisted handoff; it is not a new claim that every automatic update preserves sessions.

## Qualified workflow catalog

| Workflow | Mac | Windows | Observed outcome |
|---|---|---|---|
| WF1 — code, test, Git, browser, API and SQLite | Passed | Passed | Seeded pricing defect failed its test; exact fix passed. Browser submitted the Unicode note once. Independent database query found one invoice with total 154. |
| WF2 — one-time migration and partial-failure recovery | Passed | Passed | One migration. The same explicitly identified append across tasks produced one append. A command wrote once then exited 7; its task stopped, diagnostics were readable, replay did not repeat the write, and the later sentinel file was absent. |
| WF3 — local version rollout and persistence | Passed | Passed | Application changed to version 2, restarted, and retained the original row/note/total. Git contained two commits with a clean worktree. Owned browsers closed and server processes exited naturally with code 0. |

Exact final runs:
- Windows: `pcq-20261025-2046-win`.
- Mac: `pcq-20261025-2050-mac`.

Each run bound the target device ID, platform, hostname and installed source before any fixture changes. The fixture application independently checked its machine identity, and its API returned the expected device identity. No wrong-device operation, duplicate effect, or false completion was observed in these defined cases.

These are complete owned local development fixtures. External provider deployments, real account/MFA handoff, production databases, clean-machine installation, and physical-phone network transitions are not claimed as newly qualified.

## Verification results

| Selection | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Final runtime Mac complete agent suite | 941 | 0 | 152 |
| Cloud/web suite on Mac | 287 | 0 | 12 |
| Windows final affected task/consent/diagnostic selection | 58 | 0 | 0 |
| Additional acceptance-observer regressions | 6 | 0 | 0 |

Counts overlap and do not constitute a unique-test total. Skipped cases are not passes. The runtime source check covered 433 JavaScript modules before the final observer test was added. Final observer/document changes do not alter the installed runtime implementation.

## Native signing limitation — not hidden

The earlier fresh-build Windows full suite reported 910 passes, four failures and 162 skips. Actual Win32 error 4551 and matching CodeIntegrity events 3077/3033 prove that Windows Application Control refused newly compiled UtilityAgent and installer-fixture executables before their operations ran.

Those failures remain a native signing/distribution acceptance gate. They were not turned into skips, relabeled as successful tests, or bypassed by disabling Windows protection. The source-only delivery retained the already-installed native bytes and passed their supported preflight. A further connected archive smoke test on those installed components preserved Unicode text, the dot-prefixed entry and an empty directory; original/extracted source byte hashes matched. Read-only Core Audio inspection also worked. This does not qualify the rejected freshly compiled binaries or all fresh installers.

Consequently this is an accepted source-only reliability release for the two owned development installations, not approval to distribute an unsigned fresh installer broadly.

## Honest test-run history

Three earlier acceptance attempts were retained rather than overwritten. The observer initially equated a Windows process-host PID with the application PID, selected a StaticText label instead of the exact textbox role, and waited for the server before releasing its browser connection. Those were acceptance-harness errors, not three additional product failures. They were corrected; final fresh runs passed.

The cleanup discrepancy was reconciled through the original session: it exited naturally with code 0 after its browser closed. No forced termination manufactured a pass. The archive smoke test also initially expected the wrong extracted root; listing the actual archive layout and comparing source byte hashes established the correct result without repeating compression or extraction.

The canonical harness now checks process readiness and API identity independently, selects an unambiguous role/name target, inspects existing process state before cleanup, and closes its owned browser before the final server wait. Six observer regressions protect these corrections.

An earlier cloud connection-database timeout recovered without configuration changes; this work does not claim to have identified or repaired that separate service incident.

## Evidence and review boundary

`docs/evidence/2026-10-25/reconciled-release/final-acceptance.json` binds live health, source provenance, final independent database/Git/file readbacks, native-binary comparisons, test counts and raw-log hashes. Individual successful and failed run records, browser-preservation evidence and Mac test logs are retained alongside it. Windows raw logs remain on that computer under `C:\Users\Komlan\Documents\PC-Release-Evidence-20261025-1955`; their hashes and observed results are recorded centrally.

The final evidence/harness commit is separate from the installed runtime revision. Compare `agent/src`, `agent/native`, package manifests and lockfile against the installed revision to verify that the concluding documentation does not introduce untested runtime changes.
