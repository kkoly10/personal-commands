# Serial adversarial review protocol

Required loop: **recommend -> adversarial pass -> implement -> adversarial pass again -> fix -> verify**. Documentation changes follow the same loop; product defects remain OPEN until their code fixes and acceptance evidence exist. Passing old tests is not closure.

## Round 1 — Establish authority and ground truth

Freeze source SHA plus uncommitted-file hashes. Preserve worktrees and original roadmaps. Identify installed profile, allowed writes and exact test surface. Read both original intent and later scope decisions. Archive original requirements before changing priority.

## Round 2 — Challenge the design before work

Separate personal autonomy from commercial containment. Distinguish trust profile, actor identity, transport session, task and resource lease. Inventory missing pieces; no conditional flag or mocked signer counts as a shipped integration. Define expected behavior before running each attack.

## Round 3 — Attack authorization and privacy

Test alias/canonical target equivalence, unknown accounts/environments, TO/CC/BCC/attachments, standing-rule precedence, native identity, expired/restored approvals, local/remote Private Human transitions, result delivery and explicit handback. Secrets in synthetic fixtures only.

## Round 4 — Attack concurrency and recovery

Test complete UI transactions, app activation versus typing, related Git worktrees, process lifetime, caller disconnect, queue fairness/cancel, stale epochs, corrupt journals and uncertain external effects after timeout/restart. Do not send real mail or payments merely to test deduplication.

## Round 5 — Attack output handling and unnecessary blockers

Probe model-visible stdout/stderr/errors/snapshots and nonforeground screens, not just audit arguments. Include benign counterexamples such as ordinary inboxes and test apps. Check that routine owner tasks do not become ASK-every-time because target wiring was omitted.

## Round 6 — Review the review

Classify CODE_DEFECT, INTEGRATION_GAP and GUARANTEE_LIMITATION separately. Unknown-target denial may be correct. A writable build-hash check is not proof of broken cryptography. A per-call lock is not a false implementation if whole-task isolation is explicitly unbuilt; record the missing acceptance gate. Reproduce findings independently and preserve negative controls.

## Round 7 — Fix, re-attack and verify

For code: add a failing regression, make the smallest safe fix, rerun negative/positive cases and full candidate suite, then perform the applicable live test. For roadmap changes: validate every preserved source fragment, IDs, links, scope additions and status/evidence. Record source version, command, exit code, exclusions, mocks, live target, cleanup and residual risk.

## Completion rule

A feature is not done until code is wired, tests pass, intended actor/transport works, privacy/stop checks hold, effect is independently verified and required cleanup/restart tests pass. No source-only/unit-only item becomes LIVE_VERIFIED. Every new feature must update SCOPE-CHANGE-REGISTER.json and ROADMAP-STATUS.json. Original items can be deferred explicitly, never silently removed.

No public or installed security claims from this audit. Do not bypass an access denial, expose credentials or mutate the live service while reviewing.
