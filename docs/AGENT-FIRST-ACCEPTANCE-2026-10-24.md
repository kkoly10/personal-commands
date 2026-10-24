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
