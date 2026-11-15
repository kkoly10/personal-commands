# Windows recovery after an unclean runtime stop

The owner authorized repair of the offline Windows 11 device and coordination
with the Mac updater agent. The selected ae2f226 runtime has no clean-retirement
receipt. Startup correctly refuses before enabling execution, but the existing
operator repair accepts only the earlier D14 source. The canonical task also
uses a retained c9fb745 monitor to launch the selected staged runtime.

The prior terminal-delivery reconciliation is already committed. Read-only
inspection found 931 completed global dispatch rows, 25 closed browser records,
29 task records, nine independently ended protected-maintenance executions,
11 download records and 18 confirmed document records. Twenty historical
failed/uncertain invocation outcomes remain intact. This inventory is not an
atomic cutover permit and does not establish that uncertain effects succeeded.

## Explicit recovery transaction

`agent/scripts/recover-windows-custody.mjs` uses the existing operator transaction
for a verified Windows x64 release with the supported signed protocol/state v1
contract. The D14-specific `repair-offline-fleet.mjs` behavior remains available
separately. Recovery requires a higher signed exact-device offer, the original
account/channel identity, both verified executable trees, the unchanged channel
SHA-256 and watermark, real device authority, Full Control, and the complete
existing cold-boundary and history checks.

Run the new CLI with its verified target package's own `runtime/node.exe` and
the same explicit arguments documented in
[the original Windows operator transaction](WINDOWS-OFFLINE-FLEET-REPAIR.md).
Use `scripts/recover-windows-custody.mjs` as the entry instead of
`scripts/repair-offline-fleet.mjs`. No preload, alternate interpreter, permission
change, new enrollment or implicit service restart is introduced.

The operator first records actual process generations and independently verifies
ended protected work. The operator then stops the exact primary task and its
verified idle enrolled broker, retaining their original definitions and states.
The CLI never stops a task, kills a process or changes an owner control.

When the old task's monitor comes from a different retained package, capture it
as `trampoline_monitor`, with its actual PID, creation ticks, SID and executable.
Its path must identify a retained `runtime/node.exe` without dot segments or a
filesystem alias. Only one extra retained root is supported. The fixed native
observer samples that root as additional code that must be absent. It grants no
live-process exemption. The new target's executable, parent monitor, canonical
PowerShell launcher, owner SID and session remain independently checked.

The immutable record has kind `windows-operator-cold-fleet-recovery-v1`. It
archives the exact previous channel and binds the original signed source,
target, process proof, owner/connection identity, controls and history. It records
`cleanRuntimeCustodyClaimed:false`. It never fabricates the missing clean receipt.
The original invocation, task, browser, dispatch and custody records are retained.

Normal target startup validates the record and commits fresh runtime custody
before admission, consuming `operatorRepairId`. The archived recovery cannot
authorize another unclean restart. Lost acknowledgements reconcile the same
repair ID, offer and expected prior checksum; they never increment a sequence or
erase a replay fence to retry.

## Coordination and verification

The Windows change is isolated from the Mac checkout and incorporates current
main b1e0959, including PR102's integration and the later local-app recovery
policy fix. The coordination note is in
[PR102](https://github.com/kkoly10/personal-commands/pull/102#issuecomment-6676817779).
The Mac agent retains integration/publication ownership. Shared release cutover
must be serialized with that work.

The original baseline passed 19 focused checks with one explicitly opted-out
native kernel fixture. Three new regressions failed before implementation:
later-source custody recovery was absent, and the verifier rejected a separately
installed retired trampoline. The first corrected run passed 22 checks with that
same native fixture skipped. A later junction regression reproduced redirected
runtime paths reaching observation; recovery now rejects the executable's
canonical-path mismatch before observation. The real Windows junction fixture
passes and removes its disposable files.

The shipping review also found that the companion's bounded script list omitted
the new recovery entry. An actual relocated Windows package reproduced the
missing entry with its own Node and a system-only PATH. The Windows package list
now includes that entry; the native package regression requires it to resolve
its dependencies and reject missing operator arguments before opening any state.
The Mac package's bounded script set is unchanged.

That complete native Windows package case passed under Node 24.22.2: the new
entry resolved, the relocated MCP runtime retained one file effect across two
starts, Stop stayed effective, the archive reopened with the same tree digest,
and tampering was rejected. It took 159 seconds, including 43 seconds to build
and 50 seconds through relocated entry verification. The previous two-minute
fixture budget expired during the later whole-archive checks; its overall
budget is now four minutes, with all individual command deadlines and behavioral
assertions retained. This development fixture explicitly marked its uncommitted
source dirty and did not install or publish a release.

The first complete Windows run used Node 24.15.0: 1,753 passed, two failed and
166 skipped. Both failures were independently investigated. The supervisor
fixture used a temporary named-pipe authority that Windows Node cannot transfer
over IPC; it now selects the same explicit TCP authority as production, without
changing its disconnect/drain assertions. The Chrome fixture observed a live
process before every child had a readable CIM command line. Its unchanged native
case passed independently; the fixture now waits for complete read-only process
observation while requiring the sibling browser to remain live and the exact
managed profile to be empty. Production's incomplete-observation refusal is
unchanged.

After incorporating current main and these fixes, the local six-file run passed
47 checks with the same opt-in native kernel fixture skipped. This includes the
actual Windows supervisor disconnect, Chrome stale-PID and junction cases, and
the newly merged local-app policy regressions. The complete suite under pinned
Node 24.22.2, Mac checks, exact package signing/publication, installed readback
and a real reconnect/restart remain separate gates until recorded.

No installed-repair or fleet-convergence claim is made by this source document.
