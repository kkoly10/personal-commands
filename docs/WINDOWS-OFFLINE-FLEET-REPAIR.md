# Bounded Windows D14 operator cold repair

This local maintenance path advances an existing owner-development Windows x64
desktop selected at `14f95ab880e44c37c0513ad767d16d2220e2d550` to a higher signed,
exact-device executable release. It is not a cloud/MCP force-update, enrollment,
permission grant, protected-broker installer or OS security-policy change.
No production device was changed while developing the implementation.

The external operator transaction first records real current PID/creation UTC
ticks/SID/executable/role metadata for every old monitor, host, execution worker,
candidate, canonical PowerShell launcher and owned console. It confirms idle
cloud ingress, no unresolved global dispatch, no human/managed-browser work, and
all protected jobs ended. It stops only the existing authorized scheduled task
outside this CLI; the repair code never stops or starts a task/process/service.

The CLI `scripts/repair-offline-fleet.mjs` retains the existing argument syntax.
On Windows the connection file is exactly `cloud-connection.dpapi`, role is
desktop, and proof JSON is:

```json
{
  "schemaVersion": 1,
  "kind": "windows-cold-process-proof-v1",
  "ownerSid": "ACTUAL_WINDOWS_OWNER_SID",
  "sessionId": 1,
  "retiredProcesses": [
    { "pid": 123, "creationTicks": "ACTUAL_UTC_CREATION_TICKS", "ownerSid": "ACTUAL_WINDOWS_OWNER_SID", "executable": "ACTUAL_OLD_ROOT\\runtime\\node.exe", "role": "monitor" },
    { "pid": 124, "creationTicks": "ACTUAL_UTC_CREATION_TICKS", "ownerSid": "ACTUAL_WINDOWS_OWNER_SID", "executable": "ACTUAL_OLD_ROOT\\runtime\\node.exe", "role": "runtime" },
    { "pid": 125, "creationTicks": "ACTUAL_UTC_CREATION_TICKS", "ownerSid": "ACTUAL_WINDOWS_OWNER_SID", "executable": null, "role": "opaque_owner_actor" }
  ]
}
```

Values above are illustrative. Capture actual metadata; never invent a process
generation or substitute a receipt claiming clean retirement. At least2 and at
most16 generations are supported. A mismatch requires reconciliation.
`opaque_owner_actor` records actual PID/SID/creation ticks when Windows refuses
image/argv access (as with the owner's enrolled High broker and console). Null
means the image was not observed; it is never replaced with a guessed task path.
This retired-only metadata grants no live exemption: any matching live generation
or unreadable known owner actor still refuses the ordinary kernel gate.

The packaged new Node must execute the new packaged CLI with no execArgv,
NODE_OPTIONS or NODE_PATH. The canonical existing authority key remains exactly
`personal-commands:win32:` plus the actual owner home. Its real DeviceAuthority
exclusive localhost guard is acquired unchanged; no new mutex substitutes for
the old worker's authority. SID/session/kernel process observation is additional
evidence, not a replacement for that guard.

The fixed PowerShell observer queries CIM process creation times and owner SIDs.
Raw command lines stay inside that helper, including supervisor IPC nonces.
Only PID/SID/session/ticks/executable, fixed verified command-profile evidence,
public entry paths and blocking booleans leave it. Errors expose only allowlisted
phase/type/error-ID/numeric-line metadata. Unrelated owner command lines and
credentials never leave the helper. Unknown actors and unsampled state refuse.

Every captured generation must be gone. No other old/new code actor, managed
browser profile process, unknown owner native actor, active Mesh socket on48790
or48791, pending native request or attempted/unknown Mesh receipt may remain.
Retained actors are not killed or silently exempted. Each exact authenticated
protected receipt must independently establish ended execution through the shared
read-only observer. Known failure stays failed; it is never rewritten completed.
The actual owner transaction must additionally capture and temporarily stop the
**verified idle enrolled broker task and primary task**. Preserve both original
definitions, enabled flags, protected files and keys. Keep the broker stopped
through normal E startup authorization: even if an operator CLI were High, the
canonical new scheduled worker is Limited and cannot observe a live High broker.
Restore the existing broker task only after E consumes the repair record; its
normal next authenticated administrator job can wake it. No new enrollment,
UAC request, policy change, live-actor exception or forced fixture stop is added.

The transaction verifies both full signed trees, old selected source, exact
account/device/channel, current channel SHA CAS and anti-downgrade watermark. It
preserves the DPAPI ciphertext inventory, clients/sentinel authorization metadata,
pairing/owner/Full/Stop/privacy and
administrator controls, raw idempotency/task/browser/Mesh/protected request
histories and old custody. Ended invocation history retains unknown outcomes and
all replay fences. Reserved work, unconfirmed terminal apps, unmatched uncertain
tasks and any noncompleted global RPC dispatch still block.

An immutable `operator-cold-repairs-windows/<repairId>.json` record archives the
old channel and hashes/bindings, recording an observed cold boundary with
`cleanRuntimeCustodyClaimed:false`. Only the exact same ID/input binding can
reconcile a lost acknowledgement. Never reset journals, invent outcomes, bump a
release to retry, restore old selection after commit or reuse consumed repair.

Normal startup must use the canonical new Windows scheduled-task chain:
new `launch-device.ps1` PowerShell launcher → new Node `scripts/start-device.mjs`
monitor → new Node `src/companion/supervisor-entry.mjs`. Startup verifies exact
SID/session/executable/command-profile ancestry, cold generations, immutable
record and history before the controller's normal `beforeRuntimeEnable` commits
fresh custody and removes `operatorRepairId`. That is the irreversible consume
point. Later unclean exits require ordinary custody recovery.

All DPAPI ciphertexts, including `mesh-recovery.dpapi`, are byte-bound through
cold commit and startup authorization. Source order is important:
`runInstalledCloudHost` awaits `createInstalledHost/init` (including repair
validation and consume) before creating/announcing Mesh recovery. Its normal
credential refresh therefore occurs after consume. Post-start acceptance checks
the other owner/pairing blobs unchanged and records the expected Mesh refresh
separately. Never restore the old Mesh ciphertext to satisfy a hash check.

Pure/core tests inject boundaries explicitly. Actual default-kernel fixture
qualification is opt-in with `PC_TEST_WINDOWS_COLD_KERNEL=1` and uses only owned
temporary Node processes. Root's actual opted-in run remained RED because the
real High broker/console were unobservable: safe diagnostic owner_query /
CODE_UNAVAILABLE / RuntimeException / line51. This is an honest fail-closed
environment boundary, not a proven security-policy denial. Preserve that raw
result; do not weaken the oracle or stop production tasks to make a fixture green.
Once that earlier gate is absent, the production D listener also requires the
global `WINDOWS_COLD_GLOBAL_PORT_ACTIVE` refusal while still online.
The fixture does not stop D or relax either gate.
Full default-kernel positive acceptance remains pending the actual controlled
signed-E repair after the authorized old-task stop. Two preliminary failures remain
historical unqualified evidence; their cause was not proven to be policy. No
further native attempt is authorized until root's explicit source-reviewed GO.
