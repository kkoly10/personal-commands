# Serial adversarial review protocol

Required loop: **Understand → Challenge → Research → Challenge → Plan → Challenge → Implement → Challenge → Test → Challenge → Correct → Retest → Release review**. Documentation changes follow the same loop; product defects remain OPEN until their code fixes and acceptance evidence exist. Passing old tests is not closure.

## Product-first ADP — owner correction November 29, 2026

The revised rule applies across products, not just Personal Commands. Keep the full serial loop and proportional effort. At each step challenge the purpose and architecture, not merely the last patch. The November 29 restart incident demonstrated why a passing test can validate the wrong requirement: the automatic Windows proof explicitly rejected reboot, and prospective witness creation failures were swallowed while the installed agent reported healthy. Ordinary reboot recovery is a product acceptance criterion, not an optional feature.

| Stage | Required review |
| --- | --- |
| Understand | State the actual user outcome, non-negotiable requirements, and boundaries. |
| Challenge | Find contradictions, single points of failure, hidden preconditions, and unnecessary complexity. |
| Research | Compare established implementations and authoritative platform contracts; reuse proven solutions. |
| Challenge | Ask whether simpler existing approaches meet the same requirements better. |
| Plan | Choose the simplest sufficient architecture and define observable real-world acceptance. |
| Challenge | Simulate ordinary interruptions, partial failures, invalid dependencies, recovery, and appropriate scale. |
| Implement | Preserve essential authorization and integrity; do not add avoidable coupling or permanent unrelated blockers. |
| Challenge | Review the architecture and failure domains independently of the implementation just written. |
| Test | Exercise realistic outcomes and relevant negative/fault cases; prove the actual actor, target, transport and effect. |
| Challenge | Check the test oracle against the product requirement. Passing a test with a contradictory expectation does not count as success. |
| Correct | Repair the cause, not just the symptom. Simplify before adding another layer. |
| Retest | Reproduce the actual scenario that failed and verify the resulting user outcome independently. |
| Release review | Distinguish source, fixture, native, signed delivery, live installed and commercial evidence; state residual risks and blockers. |

Non-negotiable review questions: What happens during ordinary restart, interrupted work, dependency loss, corrupt optional state, expired authorization, exhausted resources and failed deployment where those conditions matter? Does a fault in one component block unrelated safe work? Is the fallback genuinely independent? Is an advertised capability actually available to its intended user? These questions are design challenges, not a mandate for an exhaustive test matrix on every change.

For runtime products, define healthy/degraded/unavailable states and the failure scope. A missing completion receipt is not proof of a successful effect, but should not become permanent device-wide unavailability when fresh exclusive authority and appropriate resource-level reconciliation can be established. Never turn old unknown effects into successful receipts, retry them blindly, or bypass Stop, Private, revocation, native or release verification. Keep the protocol, scope, test effort, and release burden proportional.

## Proportional effort — owner clarification November 28, 2026

Use the complete ADP with effort proportional to the change. The rounds below describe review dimensions; they are not a demand to run every unrelated scenario on every patch. Reuse existing tests, preserve required release/authorization checks, and name the concrete risk before adding or repeating a test. Stop when the intended behavior, relevant regressions and required gates are satisfied. Broad suites and extended fault/scale campaigns are justified by broad changes, offered capacity or unresolved evidence. See the [current development order](SHORT-TERM-DEVELOPMENT-ORDER.md#testing-proportional-to-the-change). Test count is not a measure of product completion.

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

For code: reproduce the defect using an existing relevant test where possible, or add a focused regression when it protects meaningful behavior. Make the smallest correct fix, rerun the affected positive/negative cases and applicable regression checks, then perform the live test required for the claimed behavior. Run broader suites for broad/shared changes and relevant release candidates; do not repeat a full unrelated suite merely because a small file changed. For roadmap changes: validate every preserved source fragment, IDs, links, scope additions and status/evidence. Record source version, command, exit code, exclusions, mocks, live target, cleanup and residual risk.

## Completion rule

A feature is not done until code is wired, tests pass, intended actor/transport works, privacy/stop checks hold, effect is independently verified and required cleanup/restart tests pass. No source-only/unit-only item becomes LIVE_VERIFIED. Every new feature must update SCOPE-CHANGE-REGISTER.json and ROADMAP-STATUS.json. Original items can be deferred explicitly, never silently removed.

No public or installed security claims from this audit. Do not bypass an access denial, expose credentials or mutate the live service while reviewing.
