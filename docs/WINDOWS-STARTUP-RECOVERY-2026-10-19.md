# Windows startup recovery — October 19, 2026

Status: source repair and adversarial acceptance in progress. The installed
candidate and its exact source are recorded separately below after activation.
No new reboot pass or commercial reliability rating is inferred from source tests.

## Observed failure

After the owner's reboot, Windows last booted at 00:58:37 EDT. The existing
`Personal Commands Device` task attempted startup at 00:58:59, then was Ready
with result `3221225786` (`0xC000013A`). No launcher or worker remained. The
connection file still said connected with the previous PID. Starting the existing
task at 01:01:58 restored worker 4788 and actual ChatGPT cloud calls, including
`PERSONAL_COMMANDS_REBOOT_REACH_OK` from `terminal.exec`.

The result records termination; it does not identify who caused it. Scheduler
Operational history was disabled, so that precise termination cause is unknown.
The reproducible design failure is that a dead launcher had no independent
recurring start path, despite the existing RestartOnFailure setting.

## Research and design challenge

Microsoft documents [indefinite repetition when Duration is omitted](https://learn.microsoft.com/en-us/windows/win32/taskschd/repetitionpattern-duration),
[session connect/unlock triggers](https://learn.microsoft.com/en-us/windows/win32/taskschd/sessionstatechangetrigger),
[logon delay](https://learn.microsoft.com/en-us/windows/win32/taskschd/logontrigger-delay),
and [IgnoreNew instance behavior](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-multipleinstancespolicy-settingstype-element).
The [global mutex namespace](https://learn.microsoft.com/en-us/windows/win32/termserv/kernel-object-namespaces)
allows the same signed-in user to share a supervisor guard across sessions.

Preimplementation attacks: the parent dies; the worker exits zero; startup
network is absent; a worker remains alive without making progress; concurrent
logon/timer/unlock fires; a disconnected owner gets silently reconnected; an
upgrade copies the old launcher or drops qualified native capabilities; cached
or corrupt connection status claims success; privacy/stop markers disappear.

The repair uses one least-privilege interactive task, not an elevated service.
It has a 15-second logon delay, an independent one-minute indefinite timer and
five-second unlock/console-connect/remote-connect triggers. IgnoreNew plus a
state-directory/user mutex prevents duplicate supervisors. A disconnected or
disabled installation stays disconnected during updates. Reconnect is explicit.
This needs a signed-in user and an awake computer; it does not sign in, unlock
Windows, or promise access while powered off or asleep.

## Findings and repairs

| ID | Type / severity | Reproduction and expectation | Repair / owner |
| --- | --- | --- | --- |
| R01 | CODE_DEFECT / P0 | Kill the parent launcher; the previous configuration stayed offline. An independent start must recover it. | Recurring and session task triggers; CONN-02 / EXP-01. |
| R02 | CODE_DEFECT / P1 | Worker exits zero; previous supervisor exits too. Recoverable clean termination must reconnect. | Restart clean and failed exits with bounded backoff; explicit disconnect and terminal enrollment states stop recovery; CONN-02. |
| R03 | CODE_DEFECT / P1 | Dead PID, PID reuse, stale/future timestamps or malformed status must not display connected. | Panel checks heartbeat age, exact worker command path and process creation time; DIAG-01. |
| R04 | INTEGRATION_GAP / P1 | Runtime overlay copied the previous native directory and task XML, and qualified only legacy components. A source-only supervisor fix would never activate. | Copy the new supervisor scripts, build the new task definition, qualify all previously qualified executables and preserve their hashes/feature manifest; BASE-01 / EXP-01. |
| R05 | CODE_DEFECT / P1 | Updating an intentionally disconnected/disabled installation must not reconnect it; timer recovery must not erase Private Human or emergency stop. | Persistent Disconnect plus disabled task; serialized local control/setup; update and rollback preserve disabled intent and runtime markers; CONN-02 / PRIV-03. |
| R06 | CODE_DEFECT / P1 | A live hung worker defeats a process-exists watchdog. | A 180-second progress watchdog closes the owned job before retry; resume after a long sleep gap gets a new grace window; CONN-02. |
| R07 | GUARANTEE_LIMITATION | Original termination has no retained event history; physical reboot and sleep/wake of the repaired candidate have not been performed. | Preserve the uncertainty, record new bounded supervisor diagnostics, keep physical acceptance open; QA-02 / FS-0. |
| R08 | CODE_DEFECT / P1 | Post-install checking from PowerShell 7 materialized an ISO timestamp as DateTime; reparsing its culture-formatted string lost UTC and falsely showed offline. The same panel check must work in PS 5 and PS 7. | Preserve typed DateTime/DateTimeOffset values and parse strings with explicit UTC defaults. Failing typed-UTC regression reproduced, then passed; real PS 7 view changed from false offline to connected without restarting the healthy worker; DIAG-01. |

No command payloads, credentials or token-bearing exception messages enter the
new bounded event log. Existing cloud request/receipt semantics still prevent
automatic replay of uncertain work. Recovery does not clear privacy, stop,
enrollment or owner preference files.

## Verification record

The first five new regressions failed before implementation. Postimplementation
tests cover clean/failed exits, duplicate launch, marker preservation, persistent
disconnect, revocation, stale/malformed/future/reused-PID status, hung workers,
bounded diagnostics and owned descendant cleanup. A real disposable scheduled
task verifies timer recovery, repeated starts, Disconnect and explicit Reconnect.
The disposable task/processes are removed after testing.

One initial combined run missed its 80-second timer deadline. Later isolated
repetition recovered in 61,054 ms, and the full Windows candidate suite's timer
case recovered in 60,968 ms. The first miss is retained as an unresolved timing
observation, not silently converted to a pass. A controlled focused rerun and
installed cloud recovery acceptance are recorded in the accompanying evidence.
The controlled focused rerun passed all 28 tests, with timer recovery in 61,812 ms.
The additional typed-UTC regression failed before R08's repair and passed after it.

Whole candidate Windows suite: **577 tests, 515 pass, 46 fail, 16 skip, zero
cancelled**. Failure names are retained in the evidence. Many exercise Mac-only
events/launchers or Windows symlink privileges; this is not a claim that every
failure is baseline or harmless. The product-wide suite remains non-green.

## Installed acceptance

Pending candidate activation. Exact source, preserved native hashes, fresh cloud
tool results, worker/parent crash timing and final cleanup will be recorded in
`docs/evidence/2026-10-19/windows-startup-recovery.json`.

Physical reboot/login and lid sleep/wake remain explicit final acceptance gates.
No reboot is initiated during this repair because it would interrupt the owner's
computer and the active verification session.
