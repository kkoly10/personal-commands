# Connection recovery continuation — October 23, 2026

Parent checkpoint: `4b11796b77ff25a778868d420ebe2f28d80e40df`, branch
`fix/chat-scope-findings-20261022`. Original four chat-scope repairs and all
earlier evidence are preserved. This is the owner's “Fix what's still open
then test it” continuation. No main merge or public release is authorized.

## Reproduced failures and corrections

1. A connection-status publication error escaped the worker retry loop. An
   actual isolated Windows FileShare.Read lock reproduced EPERM and a claimed
   job discarded before execution (zero executions/uploads). Two disposable
   filesystem tests also failed on Mac. Status writes are now serialized,
   transient sharing errors receive four bounded attempts, and a telemetry
   failure cannot replay/drop a command or crash the worker. Recovery retains
   a typed failed-write counter/code. Unexpected artifacts are not removed.
2. A terminal authentication error during a background result upload could
   leave `connected` on disk and cause supervisor retries. The retained red
   reproduces this. Terminal state now fences dispatch before telemetry awaits,
   survives late writes, and maps to explicit worker exit codes 77/78. The
   Windows supervisor honors those codes even when the status file cannot be
   written. Ordinary exits 0/1 remain recoverable. No result upload is retried.
3. The first full Mac run exposed managed-browser cleanup failure. A fresh
   isolated Chromium reproducer confirmed that disconnecting CDP left the
   launcher's actual child running. The existing child fallback is now reachable
   after disconnection. An adopted browser reconnects and revalidates exact PID
   plus profile before protocol close; persisted PIDs are never signal targets.
   An unverified replacement still fails closed.

Existing `system.health` now includes bounded first-party lifecycle diagnostics:
status age/PID, typed supervisor events, error code/time/PID and process uptime.
No tool argument selects a path or raw log. Credentials, commands, messages and
unrecognized fields are excluded. Protected filesystem reads remain denied;
no permission setting was changed. Future startup/worker failures are linked
to their PID, without writing raw exception messages.

These are proven defects. Installed authenticated diagnostics now prove that the historical Windows PID 16912 exited at 2026-10-23T00:51:06.830Z with -1073740791 (0xC0000409), then PID 13652 started one second later. There was no matching worker_unresponsive event. This establishes native fail-fast termination, not a JavaScript status-write exception or a watchdog kill. The native subcode/stack is still unavailable. A controlled 30-child Node 24.15.0 fetch/exit probe passed all 30 cases; it does not reproduce or explain that historical crash. Microsoft documents that the first exception parameter is needed to distinguish fail-fast reasons. Node upstream #56645 / #61999 and the 24.20.0 release document a Windows libuv exit fix, but the shared exit code alone does not prove this incident is that bug. No speculative runtime upgrade is credited as a root-cause fix.

## ChatGPT display and metadata boundary

A fresh real ChatGPT search displayed a normal table, context and all three
expected rows with native search ID `d77f233f-625e-49f3-a07e-b82d6611afc3`.
It used actual streaming search and two result pages. The earlier failed
response remains intact; no old side effect was repeated for display recovery.
This is a newly passing regression, not a permanent fix to ChatGPT's renderer.

The [OpenAI connection documentation](https://developers.openai.com/plugins/deploy/connect-chatgpt)
distinguishes custom-connection Refresh from published-plugin continuous review.
The [troubleshooting guide](https://developers.openai.com/plugins/deploy/troubleshooting)
requires separating server, component and host failures. Existing authenticated
device discovery is the recovery route when a chat holds older schemas;
the agent cannot force the host to replace cached tool definitions.

The previous [renderer investigation](CHATGPT-RENDERING-INVESTIGATION-2026-10-17.md)
already reproduced the response error without a plugin and recorded a failed
site reset. Those interventions are not being repeated or credited as a fix.
The exact host defect and the owner-controlled clean-profile comparison remain
open. This continuation does not disable extensions or bypass the earlier
browser-policy restriction on extension settings.

## Verification checkpoint

Source and Windows acceptance are in progress. Original red/green logs,
the design challenge and new diagnostic artifacts are retained separately in
`~/Documents/PC-Connection-Recovery-20261022/`. The first Windows lock harness
failed to pass its PowerShell argument; its corrected red is separate.
The first Mac full suite had one browser cleanup failure and 93 skips because
the explicit document-test backend was omitted. That run is retained; a final
configured-backend suite will supersede it without erasing its evidence.

The sharing-lock correction is supported by [Windows CreateFile sharing semantics](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew); the actual EPERM reproduction is stronger incident-specific evidence. [Node child-process documentation](https://nodejs.org/api/child_process.html#subprocessexitcode) distinguishes exitCode from signalCode: a signalled exit keeps exitCode null. The first Windows focused run hung in a test cleanup hook that incorrectly waited for that already-observed exit; its owned session was stopped, the log retained, and only the test hook changed in b47dbf5. Product/shipping source is byte-identical to 7df4771.

No changed native Swift/C# source requires rebuilding those existing binaries.
The changed Windows supervisor is qualified by executing its actual PowerShell
and embedded native job code against owned processes. Live rollout and final
source/installed SHA, native preflight, regression totals and preservation
checks will be appended after actual execution.

Broad Office, physical G2, clean-machine/public signing, browser B1–B5 and
long-running reliability qualification remain separate open gates.

## Additional observed Windows capture correction

A real 2,589,159-byte saved desktop PNG could not be returned inline. The Mac already has bounded previews; Windows now uses the same bounded four-attempt policy with a native System.Drawing JPEG backend. The original PNG stays unchanged. Preview width/height, original width/height, desktop origin and explicit pixel scaling prevent treating preview coordinates as desktop coordinates. The existing secure-desktop capture guard is retained; no global read limit or permission is raised. The private overlay copies the corrected capture.ps1 while retaining the compiled native executables.

Design challenge: partial image success must not delete the original; previews must stay within the model-visible budget; temporary JPEGs must be removed on success/failure; negative multi-monitor origins require explicit coordinate transforms. Tests independently decode output dimensions and rehash the original. Raw UIA inspection of Event Viewer remains unavailable, and most WER archive entries were inaccessible through the permitted file tool. A local event export was requested; no blocked PowerShell command or protected report read was rerun through an alternate executor.
