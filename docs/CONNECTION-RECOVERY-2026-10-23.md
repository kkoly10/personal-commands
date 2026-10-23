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

## October 23 final code checkpoint

Runtime code checkpoint: `91c03b9440b7b488d0d81d23e95262842a6a4ee1`.
The code stays on `fix/chat-scope-findings-20261022`; main is unchanged.
New local evidence is under `~/Documents/PC-Connection-Recovery-20261022/`.
The original 1,342-file chat-scope evidence manifest was reverified unchanged.

### Additional defects reproduced and corrected

- Event Viewer's Win32 UIA proxy throws on optional BoundingRectangle. The
  native reader now retains readable controls with explicit partial/provider
  diagnostics, while identity/target revalidation still refuses replacements.
- A real owned unlabelled password textbox exposed its contents through UIA
  Name, even with Value excluded. Password Name and AutomationId are now
  sanitized; exact runtime ID remains available for permitted targeting.
  Focus success requires actual focused-element readback.
- Generic output masking changed the native `password:false` metadata into a
  truthy string. Only `ui.snapshot` now projects typed control metadata to
  `secureInput`; generic secret fields remain masked for every value type.
  Malformed or absent flags never become a false “safe” flag. Pure and actual
  AgentRuntime tests exercise this boundary, including forged input metadata.
- Under load, a launched owned Chrome could ignore graceful cleanup; CDP can
  also disappear during close verification. Only the held original ChildProcess
  may receive TERM then bounded KILL, with actual exit required. Adopted or
  identity-mismatched targets are never signal fallbacks.
- An unrelated local TCP listener reproduced false DEVICE_AUTHORITY_BUSY for
  an isolated helper. Mac unkeyed state now uses descriptor-held BSD flock;
  Windows uses a full-hash named pipe. Alias exclusion, concurrent acquisition,
  killed-owner release and abnormal-artifact preservation were tested. Explicit
  legacy owner-service keys retain their old TCP guard for interoperability.
- An actual installed HTML form saved successfully but navigation invalidated
  the verification context. Only readback may now retry; the effect never does.
  Permanent loss, wrong text, sensitive destinations and takeover still refuse
  verification. Original unknown receipts stay unknown.
- Concurrent health reads coalesce the fixed Windows crash query and briefly
  cache typed failures. Queries remain paused during Stop or Private Human.
  Windows native preflight preserves exact component and typed OS errors;
  selective rebuild avoids replacing unchanged native executors.

### Historical Windows crash: confirmed exit, unproven cause

Retained installed supervisor evidence identifies worker PID 16912 exiting at
`2026-10-23T00:51:06.830Z` (October 22, 8:51:06 PM EDT), signed exit value
`-1073740791`, unsigned `0xC0000409`. The supervisor started PID 13652 about one
second later. This supports a native fail-fast exit, not an identified subcode,
faulting module or stack. There was no matching retained watchdog event.

The fixed first-party Application Error/WER reader successfully queried the
log, but found zero records in the retained crash's bounded correlation window.
Missing records do not disprove the crash or establish a permissions failure.
The status-write defect is independently reproduced; it is not proven to have
caused this historical native exit. A known upstream Node Windows shutdown
issue is only a hypothesis: the 30-child owned reproduction on Node 24.15
passed. No global Node update, event-log permission change or crash-dump policy
change was made.

Research references: Microsoft's [fast-fail contract](https://learn.microsoft.com/en-us/cpp/intrinsics/fastfail)
distinguishes the exception code from the first-parameter failure reason;
[UIA geometry documentation](https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.automationelementinformation.boundingrectangle)
describes an observation, not guaranteed input readiness; and
[Smart App Control diagnostics](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/test-your-app-with-smart-app-control)
describe signing/enforcement evidence. These references informed the design;
they do not prove the cause of either historical or current unknown launch
errors. No policy/evaluation-mode change from those guides was performed.

### Newly executed verification

| Checkpoint/check | Actual result |
| --- | --- |
| Mac 91c03b9 complete configured-backend suite | 868 total: 845 pass, 0 fail, 23 platform skips |
| Cloud 91c03b9 documented `npm test` | 74 total: 65 pass, 0 fail, 9 skips |
| Windows 741f598 complete suite | 866 total: 793 pass, 0 fail, 73 skips |
| Windows 91c03b9 focused partition | 11 total: 10 pass, 1 native test-helper launch failure |
| Source syntax/dependency check | 374 modules; pinned dependencies |
| Roadmap integrity check | 61 workstreams, 8 gates, 151 hub tools; open gates unchanged |

The remaining Windows 91c03b9 partition ran 857 tests: 784 pass, zero fail and
73 platform skips. Combined with the disjoint focused partition, all 868 tests
were attempted: 794 pass, one failure and 73 skips. The failed focused test compiled an instrumented
DesktopAgent.exe in an owned temporary directory; Windows returned UNKNOWN,
errno -4094 before it started. This is retained as a failure, not counted as a
pass or silently skipped. The preceding whole Windows suite passed that same
native regression. No alternate loader or protection change was used to force
the failed helper to execute.

### Windows overlay argument correction found during real installation

Windows 91c03b9 reconnected in Full mode with the correct new DesktopAgent C#
source and binary, but actual readback caught a second installer defect: a
singleton array assigned through PowerShell `if` became a scalar string, so
splatting forwarded the characters of `--record-manifest` / `--rebuilt-native`
as separate arguments. The contracts ran, but capability manifest regeneration
and the rebuilt-native composition flag were silently lost. An isolated actual
argv probe preserved the red. This source checkpoint is not claimed as complete
Windows native-capability acceptance.

Correction c7f1b4a types both argument vectors as string arrays, requalifies a
preserved extended native bundle before regenerating its manifest, and rejects
malformed CLI flags instead of silently ignoring them. New tests execute the
actual PowerShell assignment lines and inspect Node argv for zero/singleton
and legacy/rebuilt/preserved branches; actual CLI tests independently check
the new records and absence of publication on bad flags. Final qualification
and installed readback are pending; no C# source changed in this correction.

The first cloud launch used an overly broad `node --test` from `cloud/` and
accidentally discovered a Windows-only maintenance script. Its missing-DPAPI
file failure is retained separately; the documented cloud command above is a
fresh run, not a changed expected result.

### Verified installed Mac

Mac release 91c03b9 is privately installed and verified through actual MCP and
the real ChatGPT conversation. PID 79194 reports Full mode, existing owner
trust, no Stop/safety hold and zero failed status writes. The immutable release
inventory independently verifies 1,865 files, tree digest
`4c6e7a2e9ddbd31031ec0dba0953380ce42f6b8a200f19e462aabf97f03c61c0`.
All 13 native/control files and configuration are byte-identical to the previous
release. Swift is unchanged and was not unnecessarily rebuilt. Health's
overlay-only provenance field remains `unrecorded` on Mac; the separate release
record and independent inventory, not that field, support this result. Publisher
signing is not claimed.

Fresh installed form acceptance used a new loopback server/profile. Semantic
type and click returned observed expected page text. An independent actual file
read and HTTP counter after stable-operation replay confirmed one request,
one publication and exact Unicode text. File SHA-256:
`596fe175a8a99b00dec3f3cfd600e072d24573b0e30b582edf3d7609977baba3`.
Only the owned browser/server were closed; both PIDs were independently absent
and the server's final session readback was exited 0. Actual Git status and
filesystem/process calls also passed. Evidence: `live-final-91c03b9/`.

The real ChatGPT response displayed the current SHA and diagnostics correctly.
This is one fresh successful display/connection regression, not proof that an
intermittent closed-source host renderer/cache issue is permanently fixed.

### Remaining boundaries

Historical native crash root cause, the final instrumented-helper launch
failure, oversized Windows inline screenshots, vendor-owned ChatGPT display
and metadata behavior, publisher-signed clean-machine installation, physical
G2, broader Office qualification, browser B1–B5 and the long-run benchmark remain
open. No all-fifty research qualification is inferred from these suites. No
live owner Stop, real credentials, permissions, production data, messages,
main merge, cloud deployment or public plugin release was changed.
