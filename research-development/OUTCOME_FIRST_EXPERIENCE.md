# Outcome-First Computing — independent experience research v0.2

> **Non-authoritative product hypothesis for Personal Commands commercialization.** Not implemented, not a roadmap addition, not permission to change runtime, and not a statement that customers want this. See [CHARTER.md](CHARTER.md).

## Reframing the unit of interaction

**Old unit:** app / tab / command / chat reply / AI tool call.  
**Proposed unit:** a *desired state of the world* and a checkable account of what became true.

The owner should not have to know which software contains a record, which AI to ask, what intermediate prompts to write, how long to supervise, how to resume an interrupted conversation, or whether a tool success is actually a completed task.

**However**, a person's goals, ethical values, irreversible tradeoffs, data ownership, budget and permission decisions stay with them.

### The two gulfs

- **Execution gap:** “I know what I want, but don't know which buttons, APIs or applications make it happen.”
- **Evaluation gap:** “The AI said ‘done’; how do I know the requested real-world condition is true?”

A good system must address both. An agent that merely clicks faster may expand the evaluation gap.

## Candidate first-screen experience (not a UI implementation)

### At rest
**Nothing needs your attention.**

Only three primary states are necessary initially: **Needs you**, **In progress**, **Verified results**. Optional text/voice entry: “What outcome do you want?” Existing chats and remote desktop remain available but are not the organizing principle.

### Start: an outcome, not a procedure

Person: “Make my checkout tests pass, prepare the change for review, and don't merge or deploy.”

A *compact, correctable interpretation* appears, preferably one card rather than a questionnaire:

| Field | Proposed interpretation |
| --- | --- |
| Desired outcome | Checkout tests passing; reviewable changes prepared |
| Scope | Correct local repository, branch and test command, if unambiguous |
| Boundaries | No merge, deploy, remote push, account change or customer communication |
| Acceptance | Command and suite names, passing test evidence, inspected diff, reviewable artifact |
| Owner decision | Ask only if the target repository or permissible change set is materially ambiguous |

The user may inspect or correct the interpretation. No choice of CLI, model, workflow, plugin or tab should be necessary to state the goal.

### During execution
Progress is expressed as *verified conditions* and *remaining work*: “Tests fail in the tax-calculation module; the failing assertion is reproduced.” Routine clicks/commands remain accessible behind **Show activity**, but don't create a new monitoring job.

### Needs you
A *single meaningful choice*, with alternatives and consequences, not a wall of debug information:

> “Two checkout repositories match. Choosing the wrong one could modify unrelated code. Which project should I work on?”

Or:

> “The API acknowledged the update, but the destination still serves the old version. I'm marking this **Unverified**. Reattempt in the test environment or stop?”

Do not invent answers for under-specified, consequential decisions. Give the person a truthful default (pause/hold) when uncertainty matters.

### Completion / proof
A completion receipt distinguishes:
- **Verified:** stated acceptance criteria match independently observed target state at a specified time; evidence and freshness shown.
- **Partial:** some acceptance criteria checked; others not.
- **Blocked:** required permission, target, or service unavailable.
- **Unverified:** action may have occurred but the target cannot be independently confirmed.
- **Stopped:** owner or policy stopped further work, with side effects already observed clearly disclosed.

“Tool returned success”, “agent believes it succeeded”, “screenshot looks plausible”, and “external API returned HTTP 200” are **not** automatically verification.

## Proposed mental-responsibility contract

| User normally manages | Proposed product responsibility | Failure that defeats value |
| --- | --- | --- |
| App selection | Find appropriate authorized tool/interface | Wrong app silently changed |
| Step design | Plan ordered operations | Unbounded autonomy or hidden assumptions |
| Working memory | Track artifacts, decisions and progress across sessions | Context loss or repeated input |
| Supervision | Detect uncertainty and unsafe deviations | Hidden dangerous action |
| Recovery | Inspect actual state after timeout/crash before retry | Duplicate charge/message or overwrite |
| Verification | Check outcome with target-side read or independent oracle | “Done” without proof |
| Administrative follow-up | Surface only true exceptions | A second inbox the user must babysit |

Each candidate feature should name **one responsibility that disappears**. If it merely adds another button, screen or score, it fails the design challenge unless it demonstrably removes more burden than it creates.

## Proposed experience grammar (research only)

**One outcome** has:
- `goal`: plain-language desired state.
- `subject`: exact repository/document/account/device where determinable.
- `scope`: permitted data and side effects.
- `acceptance`: observable checks, including required negative conditions (e.g., “not deployed”).
- `exceptions`: decisions only the human may make.
- `evidence`: target reads, artifact hashes, timestamps or receipts.
- `freshness`: what was checked, when, and what can later change.
- `status`: intent / scoped / authorized / executing / verifying / verified / partial / blocked / unverified / stopped.

This is a **conceptual grammar**, not a replacement for the active runtime state machine or its policies.

## Product experience principles

1. **Progressive disclosure, not opacity.** Show concise outcomes by default with immediately available technical details.
2. **No ambient nagging.** The interface may be quiet; exceptions cannot be buried.
3. **No unwarranted confidence.** An unknown is not a success; missing evidence must be visible.
4. **No permission laundering.** A compelling goal doesn't imply authority to send, delete, purchase, deploy, or access unrelated data.
5. **No forced model literacy.** Expert options are optional, not required for first use.
6. **No always-on aftercare by default.** Rechecking later may be valuable but costs privacy, compute and attention; require clear scope and expiry.
7. **Human takeover on request.** An outcome surface does not disable remote desktop, raw logs, chat, or accessible alternatives.
8. **Accessible comprehension.** Labels describe outcomes and consequences; “Paused” is not a substitute for saying why.
9. **No universal proof.** Subjective goals (“make it elegant”) are not objectively certifiable; offer bounded checks and solicit human evaluation.
10. **No magical inference.** When several plausible targets exist, ask one useful question rather than guessing.

## Three example flows

### Software quality (controlled repository)
Goal: “Make the checkout tests pass; prepare for review, no deployment.”
- Interpret target and allowed changes.
- Execute test/fix/retest (engine outside this research scope).
- Independently inspect exit code + suite results + diff; confirm no remote deployment.
- Result: *Verified locally, no deployment attempted*, or *Unverified/Partial* with gap and recovery path.
- Human intervention only for real ambiguity, material risk, or policy escalation.

### Small-business operations (disposable ledger)
Goal: “Get yesterday's orders reconciled; do not charge or message customers.”
- Use authorized inputs, detect duplicates, stale totals and unsettled payments.
- Verify counts and balances against fixture oracle; keep original source unchanged.
- Present one exception requiring business judgment.
- No email, payment, message or production accounting write.
- Result: *11 records verified; 1 discrepancy on hold*, with record references. Counts are example only.

### Remote computer maintenance (controlled lab device)
Goal: “Make the test machine healthy and show proof; do not restart it without approval.”
- Diagnose with bounded permissions and propose reversible repairs.
- Recheck objective health signals *after* the repair, not just tool acknowledgments.
- Hold on restart/privileged updates until authorized.
- Result: *Verified*, *Partially restored*, or *Unverified* with diagnostic evidence.

## Adversarial design critiques

- **Job selection is itself mental labor:** users may not know what “good” means. Offer examples tied to their context without suggesting unauthorized action.
- **A dashboard can become more work:** the best at-rest state might be nothing to check. Avoid celebratory notifications for routine successes.
- **Autonomy can make people over-trust:** show recent effect, reversibility and uncertainties near consequential decisions.
- **‘Independent’ checks can be circular:** if the same output is merely paraphrased, do not call that verification.
- **Subjective work has no objective oracle:** bound claims, separate tests from taste/judgment.
- **Expert users need escape hatches:** optional logs, remote control, raw tool access, and inspectable state remain important.
- **Context retrieval can invade privacy:** default to consented scopes and minimize retained data.
- **No-market trap:** existing ChatGPT Work, Claude Dispatch, Perplexity and enterprise automation already overlap. Better packaging alone does not guarantee defensibility.

## What is actually being proposed

This document recommends **researching** a primary experience organized around verified outcomes and necessary decisions. It does not recommend merging a new UX into the product today or replacing the agent's existing capabilities.

The only legitimate next deliverable from this document is comparative **evidence**: a measured difference in required supervision and verified outcomes across the same controlled tasks.
