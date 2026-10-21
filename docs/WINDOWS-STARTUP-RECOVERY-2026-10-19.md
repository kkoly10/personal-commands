# Windows startup recovery — October 19, 2026

Status: installed automatic recovery and actual cloud commands verified at source
`03c2f9e63547144ad690688bff4df8f8f1ab4e6e`. Physical reboot/login was verified
October 20; sleep/wake and broader qualification remain open. No commercial
reliability rating is inferred from source tests.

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

Initial whole candidate Windows suite: **577 tests, 515 pass, 46 fail, 16 skip,
zero cancelled**. Final suite after R08: **577 tests, 513 pass, 48 fail, 16 skip,
zero cancelled**, including all seven recovery tests passing and timer recovery
in 60,765 ms. Failure names are retained in the evidence. Many exercise Mac-only
events/launchers or Windows symlink privileges; this is not a claim that every
failure is baseline or harmless. The product-wide suite remains non-green.

The two additional whole-suite failures were Edge window ambiguity and a
temporary menu fixture's `spawn UNKNOWN`. Code Integrity event 3077 independently
confirmed the latter was blocked by Windows signing policy. A subsequent
sequential run of both browser and all six utility cases passed **8/8** without
changing OS policy. This does not erase the full-suite failures or prove general
unsigned distribution reliability.

After push at 408c286, all four GitHub CI jobs were marked failed without
starting: their fresh annotations cite the account's payments/spending limit.
Hosted CI therefore does not independently certify this repair. Local results
above remain the execution evidence; no billing settings were changed.

## Installed acceptance

Installed root:
`C:\Users\Komlan\PersonalCommands\releases\03c2f9e63547-runtime-20261019052416\agent`.
The original qualified native executables and feature manifest were preserved;
all three executable hashes still equal the previously installed bf4e212 bundle,
and all 108 advertised tools remain available. The supervisor, shared lifecycle
helper and control panel hashes equal their source files. The Desktop shortcut
targets this release. Full mode remained selected.

Live final-candidate fault injection killed worker 10140: worker 7552 reconnected
in **4,050 ms** under the same supervisor. Killing that supervisor (7748) also
terminated its worker; the independent task restored supervisor 13840 / worker
17656 in **37,310 ms**, with no manual start. Actual ChatGPT `terminal.exec`
returned `PC_FINAL_REPAIR_CLOUD_OK` with exit zero, and health reported Full mode.

The prior candidate additionally proved a temporary Private Human marker
survives worker recovery and actual cloud reads return `PRIVATE_HUMAN_ACTIVE`;
only the owned marker was removed, and a fresh cloud read then succeeded. The
final candidate was installed while deliberately disconnected: the marker and
disabled task persisted across the upgrade, then explicit Reconnect restored a
live worker. The repaired status check was verified from real PowerShell 7.

Exactly one production device worker remained, temporary scheduler fixtures were
removed, and no test privacy/disconnect state remains. Exact source, native and
script hashes, task XML, failure timing and cloud request IDs are retained in
[installed evidence](evidence/2026-10-19/windows-startup-recovery.json) and
[actual ChatGPT calls](evidence/2026-10-19/windows-startup-cloud.json).

This is an installed repair and draft-branch checkpoint. The public stable
Windows download was not republished as a commercially qualified release.

At the original October 19 checkpoint, physical reboot/login and lid sleep/wake
were still open. No reboot was initiated during that repair because it would
interrupt the owner's computer and the active verification session. The owner
subsequently rebooted; the result follows.

## Physical reboot verification — October 20, 2026 EDT

The owner restarted Windows and requested verification. The OS reports boot at
18:59:58.500 EDT (22:59:58.500 UTC). The existing scheduled task's supervisor
6212 launched worker 9212 at 19:00:44.726 EDT: **46.23 seconds after boot**.
At verification around 20:22 EDT, that same worker was still running with a
fresh heartbeat, one production worker, all five triggers and the installed
03c2f9e scripts matching source hashes. No service start/restart or repair action
was used during this verification.

Actual ChatGPT cloud calls returned Full mode from PID 9212, executed
`PC_POST_REBOOT_CLOUD_OK` with exit zero and independently reported the same OS
boot time. A native `app.list` call succeeded with five app windows; window
titles were omitted from saved evidence. All 108 tools were still advertised.

**Physical reboot/login acceptance: PASS for this observed restart.** This does
not establish sleep/wake behavior, repeated reboot reliability, or commercial
qualification. The full-suite failures and hosted CI billing block above remain
open. See [post-reboot evidence](evidence/2026-10-20/windows-post-reboot.json).
