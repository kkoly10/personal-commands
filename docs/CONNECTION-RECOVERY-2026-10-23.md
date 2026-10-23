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

These are proven defects. They are not yet proof of the historical Windows
PID 16912 → 13652 restart's cause. Installed diagnostic history must be read
through authenticated health before drawing that conclusion.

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

Native Swift is unchanged. The Windows snapshot correction changes C# and must be rebuilt and preflighted before private installation.
The changed Windows supervisor is qualified by executing its actual PowerShell
and embedded native job code against owned processes. Live rollout and final
source/installed SHA, native preflight, regression totals and preservation
checks will be appended after actual execution.

Broad Office, physical G2, clean-machine/public signing, browser B1–B5 and
long-running reliability qualification remain separate open gates.

## Scoped Windows self-diagnostics — pending native qualification

The owner explicitly requested that the agent retrieve the crash event itself.
The independent native snapshot reproducer identified BoundingRectangle in the
Win32 menu/title-bar UIA proxy as the thrown InvalidOperationException. The fix
preserves readable element identity/name/role, marks unreadable geometry/value
and traversal problems partial, excludes password values, and still rejects
wrong/replaced targets. A native owned-window fault-injection regression covers
the optional-property failure and password/target controls.

Health now has an internal bounded Application Error/WER query derived from the
agent's own retained worker exits. It exposes typed signatures and distinguishes
PID/time correlation from weaker WER time-only candidates. It does not accept
public log/query/process/path arguments or return raw messages/commands. Native
access denial remains explicit and does not authorize elevation.

The new Windows image preview in 47814c9 was rejected by antivirus as
ScriptContainedMaliciousContent. That change is withdrawn; rejection and native
red logs are retained in connection-recovery-evidence-47814c9. The previous
working capture code is restored. Oversized inline capture remains unqualified.
No antivirus, ACL or permission change was attempted.
