# ChatGPT-only G3 continuation and saved routines — October 17

## Owner scope and current checkpoint

The owner requested all remaining work except G2, then explicitly directed:
“Just do ChatGPT.” G2 stays deferred. Claude is no longer requested. Its failed
authentication attempt is retained as evidence, not counted as a provider pass.
The temporary Claude client was revoked and its Keychain item deleted. No plan
purchase or subscription change occurred.

The two-provider MULTI-05 criterion is owner-deferred, not passed. Physical
Personal routines/Private Human acceptance still requires the owner; automation
does not impersonate that local action. Other implementation continues.

## Actual ChatGPT integration repair

The initial real ChatGPT trial had only 110 callable tools, missing all five
task/workflow orchestration bindings that the installed MCP advertised. The
existing plugin's **Refresh tools** action pulled the current catalog. A new
conversation then actually invoked task.run, task.status and task.resume and
read back its receipt. The two-step task completed and its replay returned
`idempotentReplay: true` without another write in the inspected audit interval.
The receipt contains `G3_DURABLE_ONCE`. The first reply rendered blank; a
read-only follow-up displayed the completed checkpoints and replay result.
Nested task UTF-8 read results are now normalized to `text` at the MCP boundary,
matching the existing direct read adapter. This removes an ambiguous nested
transport-content key; the blank reply's sole historical cause is not proven.

Official OpenAI guidance requires refreshing metadata and a new conversation
after custom MCP tool changes:
[connect and test](https://developers.openai.com/plugins/deploy/connect-chatgpt).
No permission preference or tunnel credential was changed by the refresh.

## Saved routine implementation

The candidate adds seven authenticated MCP methods: routine.save, list, history,
run, set_enabled, remove and emit. The local human route uses the same engine
through `/personal/routines`. Saved inputs never appear in list/history output.
Inputs persist in the owner's protected 0600 state file under the existing
Trusted Host/FileVault boundary; this is not a new secret vault.

- Fixed email.send and download.https templates only; no uploaded executable
  workflow code, model call or AI service dependency in the trigger runner.
- Manual, one-time, repeat interval, file-change and named authenticated event
  triggers, plus an optional file-exists condition. Named events target only
  the caller's routines. Repeat intervals are at least one minute.
- Durable queue, serialized effects, one active occurrence per routine and
  coalesced missed intervals. At most 100 saved records, 32 queued/uncertain
  occurrences and 500 retained run records. Capacity is explicit; receipt IDs
  are not silently pruned and replayed as fresh sends.
- Exact credential generation/kind restored by trusted scheduler code. A
  revoked or replaced owner cannot keep executing saved work. Form fields and
  MCP arguments cannot claim another identity.
- Normal policy, Full Control, emergency stop and Private Human checks apply
  at registration and execution. AI-owned scheduled work waits during Private
  Human; authenticated human routines remain independent of AI availability.
- A running effect found after restart becomes uncertain and is never blindly
  retried. Uncertain work disables that routine and blocks re-enabling pending
  reconciliation. Pending unstarted work can resume normally.
- Mail is reported as submitted, not proven recipient delivery. Downloads stay
  submitted until the actual download manager confirms completion or failure.
- Pausing cancels pending work. Deletion/preflight and shutdown/preflight races
  cannot resurrect a cancelled occurrence. Already submitted effects may still
  complete, and receipts remain visible.
- A corrupt saved-routine file pauses that runner; it does not stop the agent,
  alter the emergency marker, or silently replace existing records.

The native Personal routines UI adds saving email/download routines, date and
interval selection, file/event triggers, conditions, a saved-routine picker,
run/pause/enable/remove controls and recent run metadata. Human and AI clients
manage their own routines; saving through AI does not silently grant it human
execution authority in Private Human.

## Verification status at source checkpoint

Focused tests cover validation, private metadata, ownership, replay, interval
coalescing, files/events/conditions, queue limits, restart uncertainty, corrupt
state, private/stop behavior, HTTP role checks and removal/pause/close races.
The native Control app compiled and signed successfully. Full clean candidate
build, complete suite, immutable preflight, installation and actual installed
routine/ChatGPT acceptance are the next required steps. This checkpoint does
not claim those installation checks are already done.

Initial test fixtures omitted a required subject and used a directory outside
their own fixture validator. Those harness errors were corrected. An early full
run also correctly detected the not-yet-updated capability registry and native
build stamp. No failed attempt is counted as passing.

G4's PWA, encrypted remote viewer/input, independent transport and the remaining
integration scope are not completed by this routine implementation. G5's real
daily-use soak, G6/G7 and the owner-deferred G2 retain their prior states.

## First installed acceptance — completed after the source checkpoint

First executable source and installed release:
`23d2cef02226d6b99819d314681a4c336407c5da`.
Installed tree digest:
`0332a42b6d239ad4e5da1fb6f47ea983a2b39723cc58084e6dde481dc5758fd2`.
The following documentation commit records acceptance and does not change this
immutable executable release. Work remains on the existing development branch.

The clean, detached candidate worktree passed all nine build/release steps:

| Check | Result |
| --- | --- |
| Exact lockfile dependency install | PASS, scripts disabled during dependency installation |
| Native macOS helper build | PASS |
| Native Control build/signature | PASS |
| Complete unit/integration suite | **506 passed**, 0 failed/cancelled/skipped; 22 new tests |
| Syntax/dependency check | 206 JavaScript modules; exact dependency pins |
| Roadmap validation | 61 workstreams, 8 gates, 1,169 preserved fragments, 122 MCP tools |
| Isolated native stop compilation/checks | 17 passed; live stop never used as a fixture |
| Immutable staging | PASS; 1,732 inventoried release files |
| Release preflight | All eight canary/integrity/authority checks passed in isolated state |

The established rollout journal reached `verified`. Its rollback protection was
enabled; failure/rollback cases passed in the complete source suite. No actual
failed production rollout was manufactured for this acceptance. No managed
process was active immediately before the switch. The installed agent became
PID 70772. Its Full Control preference hash remained unchanged:
`219eef5f32ad3eb2e368266681ce32a8462ef164a0f36179b03bdb56be70513d`.
Health remained full, owner trust active, emergency marker absent and abnormal
hold absent. The tunnel doctor passed all 14 checks.

The actual installed Control executable was opened from this release's `bin`
bundle (PID 70812). Its Accessibility snapshot showed **Full Control is
enabled**, **Running**, Resume disabled, and the Personal routines button.
The previous owned c592 Control process was retired. The new saving/schedule
dialogs compiled but were not physically exercised by the absent owner; this
report does not label that human acceptance complete.

### Actual installed effects

The host observer called the installed MCP, outside managed-process workspace
leases so it could call back without deadlocking itself. It did not execute a
parallel source runtime for these acceptance effects.

- Manual HTTPS download completed; an identical occurrence request returned
  the same receipt with one file effect and unchanged mtime.
- A one-time schedule and a real one-minute interval fired in the local
  background runner without any model call in that runner. The interval was
  paused after its first occurrence. This was not a long-duration soak or a
  forced OpenAI network outage.
- A changed file waited for its real file-exists condition, then completed.
- An authenticated event completed once; duplicate event delivery retained one
  occurrence.
- A paused one-time schedule produced no effect.
- List/history omitted stored download URLs and inputs.
- Executable workflow injection, forged owner fields, an unknown routine and
  AI access to the local human HTTP route were rejected. The latter returned
  HTTP 403. Health and Full Control remained available afterward.
- All six observer routines and the separate ChatGPT routine were removed;
  no owned recurring work remains.

### Actual ChatGPT tools and independent corroboration

After another metadata refresh, a fresh real ChatGPT conversation invoked
`task.run`, `task.status`, `task.resume`, `workflow.run`, and the saved routine
save/list/run/history/pause/remove lifecycle. This was the account's actual
website and connector, not a loopback client renamed ChatGPT.

The two-step task `g4-chatgpt-task-20261017-a` completed and replay reported
`idempotentReplay: true`. The independent audit contains exactly one successful
write to its `task-receipt.txt`, with content `G4_CHATGPT_ONCE`. Both the direct
workflow and saved routine downloaded 577 bytes. Independent file SHA-256:
`25ddf2c883e0d1958ea971d279a7e4f0fd446724ee3db7db19dadabd4a62e484`.
The saved routine had exactly one completed occurrence and was disabled and
removed. The final visible ChatGPT summary corroborated these results.

The original reply still displayed “This response couldn’t load,” despite the
actual effects completing. Its Chrome page later became unresponsive; the
renderer was observed at 99.7% CPU while system memory reported 37% free. Only
that owned tab was closed. Reopening the saved conversation and requesting a
plain-text summary without repeating effects recovered the readable report.
The task-result normalization **did not eliminate this website rendering
problem**. Its underlying cause is not proven, and no speculative Mac runtime
change is credited as a fix. This remains an integration limitation, with a
verified recovery procedure that does not repeat side effects.

ChatGPT's summary used the phrase “G4 acceptance PASSED.” That means only this
bounded test scenario here; **the full G4 gate remains open**. The current Codex
conversation still has a cached 110-tool binding set. The installed catalog has
122 tools, and the fresh ChatGPT session actually used the new bindings.
Neither catalog size nor these checks certify every tool or 1.0 reliability.

### Files and remaining scope

Implementation: `agent/src/workflows/routine-store.mjs`,
`agent/src/runtime.mjs`, `client-registry.mjs`, `client-http.mjs`,
`mcp-server.mjs`, and `agent/native/PersonalControlPanel.swift`.
Regressions: `agent/tests/routines.test.mjs`.
Tracking: capability registry, roadmap, scope register, current status page,
this report and the linked evidence.

The 100-record/500-run limits retain tombstones to prevent duplicate sends.
An archive/reconciliation interface and operational recovery of corrupt routine
state remain unfinished. An uncertain effect is deliberately not retried;
there is no automated claim that it failed to happen. Downloads retain the
existing no-overwrite template: recurring downloads need fresh destinations;
this trial paused its interval after the first occurrence rather than claiming
unlimited repeated writes to one path. Email submission is not delivery proof.

G3's ChatGPT task/workflow slice is verified. Physical Personal routines and
Private Human handback acceptance remain pending. The two-provider criterion
is owner-deferred following “Just do ChatGPT”; it was not silently passed or
removed. G2 remains owner-deferred. AUTO-04/PWA, remote viewer/input, remaining
G4 integrations and the G5 daily-use soak remain open. The AUTH-06 Trusted Host
limitation is unchanged. No reboot, main merge, Vercel deployment, business data
mutation, subscription purchase or live emergency-stop activation occurred.

Detailed machine evidence:
[installed acceptance](evidence/2026-10-17/g3-g4-chatgpt-routines-installed.json).
Private build logs, UI screenshots and disposable output receipts are retained
under `~/Documents/PC-G4-Routines-QA-20261017`. The unrelated untracked Mail
evidence remains byte-for-byte preserved and excluded from staging.

## Final adversarial repair and installed verification

The final pass reproduced a malformed trigger (`constructor`) against the
first installed candidate. It returned `EXECUTION_ERROR` with a JavaScript
prototype lookup error instead of the intended validation error. No routine or
file effect was created. Trigger lookup now requires an own property; three
prototype-shaped names return `ROUTINE_INPUT_INVALID` on the actual final MCP.

A second isolated regression covers loss of a submitted download's receipt.
Previously that error could leave its occurrence indefinitely `submitted`.
It now becomes `uncertain` with `DOWNLOAD_RECEIPT_UNAVAILABLE`, disables that
routine and requires reconciliation. It does not claim the effect never
happened or blindly repeat it. No real owner's download journal was tampered
with for this test.

Both fixes are committed in the **final installed executable source**:
`a42d97992fe1c6d5ed623e66c5fb97ccfdcfaa6a`.
Final tree digest:
`5b210b5ba4305b10027536ee8f43ad1edad80836932c725f37ae4b2a0e2a58ce`.

The entire clean candidate pipeline was repeated: **508 passed**, zero
failed/cancelled/skipped; both native builds, 206-module syntax/pin check,
roadmap validation, 17 isolated native checks, immutable staging and all
preflight canaries passed. This is 24 new tests relative to the preceding
484-test baseline. The rollback-protected rollout reached `verified` again.
Post-install inventory independently verified all 1,732 release files.

All installed observer scenarios above were repeated on this final release,
including another real one-minute background interval, with no failures.
The final agent was PID 77010. The exact final Control bundle was opened and
verified as PID 77047, showing Full Control enabled, Running and Resume
disabled. The owned prior Control process was retired. Full Control's hash
was unchanged, no stop/abnormal hold appeared, and all 14 tunnel doctor checks
passed again.

Actual ChatGPT then called health on this final source, read the existing
completed two-step task, saved and ran another disposable routine, observed
one completed 577-byte download occurrence and removed the routine. Its final
plain-text report rendered normally and explicitly limited its conclusion to
this smoke test. Independent saved-state/file checks corroborated the result.
The earlier response-rendering defect is retained as a limitation rather than
being credited as permanently fixed.

Across both candidates, **14 owned disposable routines were removed**, with
zero active owned test schedules remaining. The clean release worktree was
removed. Installed/rollback releases, private QA evidence and audit receipts
remain. No G2 action was resumed. The final documentation/capability ledger
records this installed source and keeps all unverified gate criteria open.

Final private logs and screenshot:
`~/Documents/PC-G4-Routines-Final-QA-20261017`.
The cumulative linked machine evidence includes both candidates, the actual
pre-fix failure, final verification and the separate real ChatGPT proofs.

## Later response-display investigation

The owner requested a deeper explanation of the physical acceptance and the
display failure. The [follow-up investigation](CHATGPT-RENDERING-INVESTIGATION-2026-10-17.md)
reproduced the same error without a plugin or tool call, verified valid
installed MCP response envelopes, and recovered both a plain-chat control and
the original reports with a native cache-bypassing reload. This narrows the
failure to ChatGPT/browser response loading; the exact internal cause remains
unproven. No runtime source or installed release changed. Physical acceptance
and G2's deferral remain as recorded above.
