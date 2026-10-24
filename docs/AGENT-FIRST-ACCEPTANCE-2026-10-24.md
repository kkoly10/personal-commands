# Agent-first product acceptance — October 24, 2026

Base: 66c38634587314f36c93ee0d08cdc9ed5d7b328e. Isolated branch: qa/agent-first-acceptance-20261024.
The owner's screenshot is the acceptance authority: one continuous task from a phone, explicit computer selection, development, a legitimate human-only step, same-session resumption without duplicate effects, and independent verification.

## Recommendation and first adversarial pass

Build Release Board: a dependency-free Node application with a responsive frontend, real HTTP API and SQLite persistence. It is a disposable test application, not a new product approval system. Use synthetic accounts and data only. Implement and test a change through the existing connected Personal Commands filesystem/process/Git tools. Exercise the same app through the managed browser's semantic tools on Windows, Mac and cloud. Show the exact active browser in the actual chat for takeover. Keep the owner's existing browser sessions and services intact.

Expected checks before execution:
- Start with an intentionally wrong empty-title validation, demonstrate a meaningful failing test, then repair the actual source through filesystem.replace_exact. Final template must contain no intentional defect.
- Agent logs in using explicitly synthetic, supplied fixture credentials; navigate, type, click and select without human help.
- Add and update a release item. SQLite audit evidence, not a click receipt, proves the effect.
- Reject stale observation refs and wrong-session refs; retry a completed logical operation with the identical ID without another save.
- Simulate a response lost AFTER a committed write. Inspect server state, preserve the operation ID, and reconcile without duplicate writes.
- Human verification is a clearly labeled owned-site challenge, not proof of Google/GitHub MFA or a CAPTCHA bypass. Viewer disconnect must not transfer human ownership back to the agent. Only explicit Done returns the same session.
- Restart only the owned app server; preserved SQLite data and browser authentication must survive. Do not restart Personal Commands, relay, cloud browser worker or unrelated applications.
- Verify via independent API/SQLite/Git/source checks. A test count is not a whole-task success rate.
- A desktop/synthetic operator cannot close the physical-phone gate. Record actual host, source, timestamps, interventions, failure/recovery counts and cleanup.
- Test local resources first. Reuse the approved development VM only for an isolated preview; no extra provider resources or paid services.
- Preserve older worktrees, original gates and owner browser profiles. No production deployment or native binary change is required by this fixture.

## Status

PLANNED. No full acceptance claim. Physical-phone and provider-specific authentication require their own observed evidence.

## Implemented fixture and second adversarial pass

Connected Windows filesystem/process tools created the fixture. The deliberate blank-title defect produced 17 passes and one failure, then its exact repair passed 18/18. A new chunk-split UTF-8 attack reproduced a separate transport bug (19/20, corrupted café). Buffering the bounded bytes before UTF-8 decoding repaired it; the candidate passes 20/20 with zero skips. The native build validates the real browser module and hashes the runnable server/HTML/package. Live workflow and phone gates remain in progress.

## Live execution checkpoint

Application source d9aac9b9e7953b6224d5c752dad6212ace6c1446 is pushed to the isolated branch. The 20 fixture tests pass locally on Windows/Node 24.15, Mac/Node 26.7, and the approved Linux VM/Node 24.15 as its unprivileged browser user. Windows and Mac build hashes match for server, HTML and package. No GitHub CI was used.

The connected Windows agent created/edited/tested the application, repaired two reproduced defects, created the branch/commit and pushed it. Its first commit attempt failed on an unset author identity; the retry explicitly used the identity from the existing repository without changing global configuration. Native filesystem text reads then redacted ordinary source expressions, so a naive Mac copy failed syntax and the build hash comparison. Re-staging the exact Git commit repaired staging. This is a retained output-fidelity defect, not evidence that all filesystem reads are safe byte-for-byte copies.

Windows agent login, semantic click/type/select, two independent work-item writes, updates, and a post-commit response loss passed. Chrome automatically repeated the same HTTP operation; durable idempotency produced exactly two total rows. Repeating the native Save operation also returned replayed=true. A stale observation after resize and an observation from another executor both failed without a write.

Mac agent login, create/update, actual app stop/restart, authenticated browser continuity, release creation, CSV download and independent SQLite readback passed. The Mac used the supplied synthetic verification code as an authorized agent action; its server event label human_verification is NOT evidence that a person participated. Its owned browser was closed.

The owner explicitly asked to use iPhone emulation and said they were not monitoring. The WebKit 26.6 / iPhone 13 viewport 390x844 touch operator uses the real Windows browser and actual Internet relay with an SDK AppBridge host. This host is synthetic: it does not prove this entire task in the physical ChatGPT iOS application. The code pre-focused the challenge field before operator takeover. Both online human ownership and ownership after an actual viewer page close rejected agent input. The same browser session and PID survived reconnect. Address, draft, Send and Done fit between 59px top and 112px bottom host guards.

Preliminary emulation failures are retained: an unconfigured loopback port, an assertion expecting Connected while the UI correctly said You have control, and a later Enter-button timeout after text had already reached the native field. The agent inspected that exact field, did not retype, and resumed with Enter. The host accepted one Done continuation; native status independently returned to agent ownership. The primary agent then navigated the same session, saved one release, replayed that final native operation, and verified exactly one release through both HTTP and SQLite. A clean repeat waits for Send acknowledgement before further key controls; its result is recorded separately. No real provider authentication or CAPTCHA was attempted.

The cloud preview runs from the same committed source on the existing approved VM, with no new provider resources or add-ons. Creating another managed cloud session correctly returned BROWSER_SESSION_CAPACITY while the existing owner session was in a real authentication flow. That profile was not navigated, closed, restarted or recovered. Cloud preview HTTP and unit checks pass; a separate cloud-managed-browser app run remains unqualified under that development capacity.

Final scoring must distinguish the representative Windows/emulated-operator task outcome, Mac comparison checks, and the original full product/100-task/physical phone/commercial gates. Recovery of one task is not a 95% reliability result.
