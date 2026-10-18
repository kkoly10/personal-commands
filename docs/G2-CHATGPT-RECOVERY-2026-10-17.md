# G2 real ChatGPT and recovery continuation — October 17, 2026

**Real ChatGPT execution and controlled recovery passed. G2 remains OPEN.**
The owner explicitly authorized the open ChatGPT account and resumed G2, then
confirmed being away from the Mac. No Mac reboot was attempted. The phone's
Wi-Fi/cellular condition has not been confirmed. The accepted FS-9 hosted app,
protected Preview and exact cloud cleanup were reused rather than repeated.

[Machine-readable evidence](evidence/2026-10-17/g2-chatgpt-recovery-followup.json)
includes actual failures and limits. Installed executable source remains
`c5928eb17540a58cd73ee80cdeed2e7610a427fe`, tree digest
`18bef4c120165cf7de4fdb31fe8b3c85ab0c4800f95e82a9f1af7cee97ad88c4`.
This continuation changes documentation/evidence only; no new install is needed.

## Real ChatGPT trial

The signed-in ChatGPT website in Chrome used the existing Personal Commands Mac
connector. A bounded prompt permitted only health and one disposable folder.
Five actual checks passed: health, input read, Node arithmetic on the Mac, atomic
result write with a stable operation ID, and readback. Node exited zero and
computed 42. Independent installed MCP readback and the local audit's content
digest corroborate the exact 167-byte result. The audit redacted its content.

This is a real ChatGPT session, rather than a fixture with a provider's name.
However, the existing ChatGPT and Codex connectors both authenticate as
`legacy-mcp`. It does **not** certify distinct authenticated ChatGPT/Claude
concurrency. Claude was not started. G3's separate physical human/Private Human
acceptance also remains open.

## Controlled connection failures

1. **Lost response after committed effect:** a disposable loopback proxy forwarded
   an authenticated append to the actual installed MCP, fully received its 200
   response, then deliberately dropped the client connection. The client saw a
   failure. Independent readback proved the effect had committed. Replaying the
   same operation ID returned without appending twice. Reusing that ID with a
   changed payload produced `IDEMPOTENCY_CONFLICT`, and readback stayed unchanged.
   Discovery still returned 115 tools; Full Control and the normal stop state
   were preserved. All eight fixture assertions passed.
2. **Stalled actual tunnel:** PID 43416 was verified as the installed native
   tunnel-client before SIGSTOP. An independent watchdog was armed to resume
   that exact process after 35 seconds. The observer resumed it after 25 seconds.
   During the stall, local authenticated MCP health remained good while tunnel
   health timed out. After resume, readiness and control-plane/response-delivery
   components recovered; agent PID 56905, Full Control and the normal stop state
   were unchanged. All five fixture assertions passed.
3. A second real ChatGPT prompt was submitted during that pause. Its health
   response was timestamped `2026-10-18T01:38:03.074Z`, shortly after resume at
   `01:38:03.052Z`; its file read also passed. ChatGPT reported **no connection
   error, timeout or retry**, and correctly did not claim to prove an outage
   from those two successful calls alone. The observer separately proves the
   local pause and recovery. Timing is consistent with queued/delayed delivery;
   the prompt submission and response do not expose the exact upstream dispatch
   time. No provider-wide outage or upstream timeout recovery is claimed.

The first response-loss harness launch was incorrectly placed inside a managed
process lease while it called MCP against that same workspace. It waited on its
own lease and was deliberately terminated after about eight seconds. Running
the observer independently corrected the harness. Actual effects still used the
installed MCP. This attempt is recorded and is not a first-attempt success.

## Fresh verification and installed state

| Check | Result |
| --- | --- |
| Complete source unit/integration suite | 484 passed; 0 failed/cancelled/skipped |
| Syntax/dependency/native-build stamp check | 204 modules; exact pins; passed |
| Native emergency transactions | Swift fixture compiled; 17 isolated checks passed |
| Real owner stop state | Marker absent; no stop or abnormal hold |
| Full Control | Still enabled; preference hash unchanged |
| Connected tool discovery | 115 actual tools |
| Final native tunnel doctor | 14 checks passed |
| Installed Control UI, verified c592 executable PID 60886 | Full Control enabled, Running, Resume disabled |
| Real ChatGPT calculation/write/readback | 5 checks passed |
| Lost-response replay/conflict fixture | 8 checks passed |
| Actual tunnel stall/recovery fixture | 5 checks passed |
| Postboot verifier readiness mode | Passed; explicitly not reboot acceptance |
| Postboot verifier same-boot guard | Refused effects with exit 1 as intended |
| Roadmap and patch integrity | 61 workstreams, 8 gates, 1,169 preserved fragments; passed |

The full suite and native checks used Personal Commands process/terminal tools.
The nested MCP/fault observers ran outside managed leases to avoid self-deadlock
and to remain available while the tunnel was paused. No live emergency marker
was used as a fixture. The earlier immutable installation, full Swift app builds,
preflight and rollback evidence remain applicable to the unchanged executable.

## Checkpoint, cleanup and remaining criteria

`~/Documents/PC-G2-Resume-QA-20261017/CONTINUE_AFTER_LOGIN.md` and `postboot.mjs`
preserve a real-reboot procedure and baseline boot UUID
`9508A44D-5568-4A00-8A6C-5C6E7D526C58`. The verifier requires a different boot
before file/terminal/browser effects. Its readiness mode passed, and invoking
normal mode on this same boot correctly refused. The owner must be at the Mac
to unlock FileVault and log in after a normal restart. No automatic reboot,
unlock attempt or new service was installed.

The owned response-loss fixture was moved to Trash. Its proxy closed, the tunnel
watchdog exited, and no managed QA process remains running. The owned ChatGPT
browser tab was closed after evidence collection. Its completed conversation and
small input/result files are retained, alongside private observer scripts and
checkpoint evidence. The unrelated untracked Mail evidence is preserved.

G2 still requires actual reboot/login and confirmed phone/cellular acceptance,
the unqualified FS-6 write-only project Secret runtime scope and remaining FS-8
failure scope. The known harmless quoted-heredoc classifier false positive is
still open. A real provider-wide outage has not been induced or observed. The
owner-deferred physical Stop/Resume cycle remains separate. G5's daily-use soak
and G3's actual separately authenticated Claude/physical human criteria remain
open. No new tasks are added to the 100-task catalog, and no deployment, paid
resource, production data change or main merge occurred.
