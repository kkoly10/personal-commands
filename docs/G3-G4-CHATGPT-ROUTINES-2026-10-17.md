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
