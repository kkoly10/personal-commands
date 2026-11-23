# Windows cold recovery coordinator: one repair, independent of the old agent

This is the MRO fleet cutover procedure for an already enrolled, owner-authorized
Windows 10 computer. The current 7b99 worker remains installed and running
until a staged, signed target and protected coordinator are verified. The
unsigned NSIS EXE is a separately published fresh-install artifact; it is not
executed during the cold channel transaction.

## Inputs frozen before Prepare

- Device: `168acccf-016e-492c-8543-26b8b33c7049`
  (`DESKTOP-MROET3A`), Full, online, owner controls clear.
- Repair ID reserved for this cutover: `4bfdaceb-cb70-425a-93bf-2337c0c975ca`.
  A changed offer or target requires a new repair ID and operation IDs.
- `targetRoot` is a new, verified Windows release directory, distinct from
  `oldRoot`. Read `oldRoot` from the current signed
  `C:\Users\Komlan\.personal-commands-device\release-channel.json`, not from
  a guess or an installer filename.
- `offerFile` is the exact signed seq12 shared Mac+MRO offer, saved under the
  owner's profile and hash-verified. It can remain unassigned in the cloud
  until MRO local cold commit. Its immutable target artifact must match the
  staged Windows tree.
- Generate a request file under an isolated owner profile staging directory
  with no credentials:

The generic filesystem tool intentionally returns `PATH_PROTECTED` for the
channel. Before generating the request, use a **read-only**
`system.admin.exec` on the exact MRO device with operation ID
`fleet-seq12-mro-4bfdaceb-cb70-425a-93bf-2337c0c975ca-preflight`,
the SHA-256-pinned system PowerShell executable and a bounded `-Command`
which reads only `release-channel.json` bytes once. It should output only
`ownerSid`, `oldRoot=selected.input.root`, `accountId`,
`channelSha256`, `deviceId`, `highestSequence` and boolean owner-control
state; omit the signed envelope, connection file, DPAPI bytes, authority key
and command history. Reconcile with `system.admin.status` using that same
operation ID. This is a protected administrator readback, not a filesystem
permission change. Recompute the channel hash just before Arm and abort if it
changed.

```json
{
  "schemaVersion": 1,
  "repairId": "4bfdaceb-cb70-425a-93bf-2337c0c975ca",
  "deviceId": "168acccf-016e-492c-8543-26b8b33c7049",
  "ownerSid": "<read back from enrolled owner>",
  "oldRoot": "<exact currently selected release root>",
  "targetRoot": "<exact staged signed target root>",
  "stateDir": "C:\\Users\\Komlan\\.personal-commands-device\\runtime",
  "connectionStateDir": "C:\\Users\\Komlan\\.personal-commands-device",
  "killSwitchFile": "C:\\Users\\Komlan\\.personal-commands-device\\runtime\\KILL_SWITCH",
  "offerFile": "<absolute owner-profile path to signed offer>",
  "offerSha256": "<SHA-256 of offerFile>",
  "accountId": "<existing channel account ID, SHA-256 hex>",
  "expectedChannelSha256": "<fresh SHA-256 of release-channel.json>",
  "nodeSha256": "<SHA-256 targetRoot\\runtime\\node.exe>",
  "recoverySha256": "<SHA-256 targetRoot\\scripts\\recover-windows-custody.mjs>",
  "lifecycleSha256": "<SHA-256 targetRoot\\native\\windows\\device-lifecycle.ps1>"
}
```

Only exact JSON keys are accepted. Read back the generated file and all
referenced hashes. Never put DPAPI connection bytes, an authority key, or an
administrator credential into this request or tool output.

## Prepare and Arm through the existing authenticated broker

For both operations, use `devices.call` on the exact MRO device with stable
`requestId`. Invoke `system.admin.exec` with the pinned system PowerShell
executable and fresh `expectedExecutableSha256`. Bind at least the
coordinator source script and request with `inputFiles` SHA-256 pairs; bind
the signed offer and target node/recovery/lifecycle files as additional inputs
where the broker accepts them. Use the same paths and hashes on any exact
receipt reconciliation. Do not use a new operation ID for an uncertain call.

1. Prepare operation ID:
   `fleet-seq12-mro-4bfdaceb-cb70-425a-93bf-2337c0c975ca-prepare`.
   Arguments: `-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass
   -File <targetRoot>\scripts\coordinate-windows-cold-recovery.ps1
   -Action Prepare -RequestPath <request.json>`.
   `system.admin.status` for this exact ID must finish successfully.
   Read the protected `prepared.json` in
   `C:\Program Files\PersonalCommandsColdRecovery\<ownerSid>\<repairId>`.
   Verify the one-use task action/working directory, protected DACL, and
   hash-bound target task XML before Arm.
2. Arm operation ID:
   `fleet-seq12-mro-4bfdaceb-cb70-425a-93bf-2337c0c975ca-arm`.
   Its `-File` is the protected `coordinator.ps1` copy under the stage root,
   with `-Action Arm -RequestPath <stageRoot>\request.json
   -RequestSha256 <prepared.requestSha256>
   -CoordinatorSha256 <prepared.scriptSha256>`.
   Bind both protected files by SHA-256 in `inputFiles`. Arm creates the
   independent delayed watchdog before dispatching the coordinator task.
   `system.admin.status` success proves only that Arm submitted; inspect the
   protected `receipt.json` and exact channel/task/heartbeat readback.

The coordinator runs as a separate Highest InteractiveToken scheduled task.
It waits for Arm's admin ProcessHost to exit, captures owner PID generations,
disables recurring old tasks before stopping them, then calls the signed target
cold CLI. It never asks for a local UAC prompt. After exact local commit it
installs/starts the new primary task and verifies Full/source/repair-marker
consumption before migrating the broker, Mesh task and Control UI shortcuts.
If Stop or Private activates after commit, it installs the new primary task
disabled, leaves commands paused, and retains a hash-bound five-minute
watchdog to finish migration after owner controls clear. The watchdog disarms
after verified completion or a guarded precommit restore; an unrelated channel
change is recorded as ambiguous and never rolls back to old code.

## Refusal or unknown outcome

- For `system.admin.exec` pending or unknown, call `system.admin.status`
  with the **same** operation ID. Read the protected coordinator receipt and
  exact Scheduler task/channel state before any follow-up. Never issue a new
  repair ID to retry an unconfirmed effect.
- A precommit refusal may restore only the original task Enabled fields after
  the exact old channel bytes and owner controls are rechecked. It never
  re-registers the elevated broker, so its out-of-band Task Scheduler SDDL is
  preserved. A power interruption is covered by the independent watchdog.
- A changed or ambiguous channel has no automatic old-version rollback.
  Preserve logs, task definitions and both release roots for diagnosis.
- After `verified`, independently read target source/tree, Full heartbeat,
  owner controls, canonical primary/broker/Mesh definitions, shortcuts and
  signed offer digest. Only then publish that **same** seq12 cloud assignment.
  Mac cold recovery follows separately. Do not claim convergence from a
  process exit, Git push or staged installer.

Disposable QA on 2026-11-15 exercised namespaced task XML, exact offer/high-water
classification, mixed precommit task disable restoration, Task Scheduler
protected ACL and Highest InteractiveToken execution. The QA task and stage
were independently observed absent after cleanup. This does not replace the
final signed-offer, installed-MRO and Mac readbacks.

## Already-offline Windows runtime

For a crashed worker, use request schema version 2 with the additional field
`"mode": "already-offline"`. The offer must use the signed singleton
`targeted-v1-windows-recovery-` release mode, name the existing device, and
carry an inventoried Windows x64 target at a higher sequence. The selected
signed old root must be the exact launcher root of the registered primary task.
Use this mode from the enrolled owner's interactive Windows session with the
same protected administrator preparation and one-use task. If the device
cannot take a broker request, the enrolled owner must approve local Windows
elevation to prepare and arm the exact reviewed package.

The coordinator checks for an absent Node monitor and runtime before disabling
the old tasks, and checks again before stopping any remaining canonical
launcher. The native verifier checks the protected request, retained offer,
coordinator process, Scheduler definitions and owner identity. It takes fresh
kernel observations around the retained history checks and again on the first
target startup. Unresolved history or an unrecognized running actor blocks
this mode. It records no retired Node generations or clean-shutdown receipt.
The previous channel, custody and operation history remain available for
reconciliation. Verify that the replacement task's exact Scheduler definition
and security descriptor match the protected expectation before confirming
startup.
