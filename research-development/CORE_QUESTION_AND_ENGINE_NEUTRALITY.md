# One core question, three competing implementation hypotheses

> **PERSONAL COMMANDS R&D — INDEPENDENT COMMERCIAL-VIABILITY RESEARCH**  
> **Hypothesis only. Not an approved architecture, roadmap change, release criterion, or authorization to implement.**  
> Prepared: 2026-10-17. No external human participants. No production or connected-account testing.

## Our one question

> **Can someone describe the result they want and receive proof it happened—without having to understand or supervise the software that made it happen?**

**Scope conditions:** This applies to supported, authorized tasks whose important success conditions can be articulated and observed. The person retains the power to specify goals, stop operations, grant bounded permissions and resolve consequential ambiguity. The computer is not entitled to invent or override human values.

This question intentionally contains no reference to AI, LLMs, agents, chat, desktop control, a specific operating system, frameworks or deterministic automation. The *user outcome* is the product; the engine is an implementation variable.

### Why this question is more basic than “How much AI do we need?”

In traditional software, engineers model state, rules, interfaces and failure handling in advance. This can hide immense complexity from the user, and may be easier to verify, debug and operate than an autonomous agent when the task is well specified.

AI helps interpret natural language, unstructured documents and exceptions that programmers could not economically enumerate. That flexibility does not automatically improve trust, correctness, latency, price or reliability.

**Do not assume a hybrid architecture is best.** Compare it against the strongest deterministic-only design and the strongest bounded AI-agent design. The implementation can also differ across individual task classes.

## Competing technical hypotheses (all unproven)

| Candidate | How it handles a task | What it can do well | Principal weaknesses | Disproof condition |
| --- | --- | --- | --- | --- |
| **D: Deterministic software** | Known intent is selected or matched through explicit inputs; typed rules/state machines handle sequence, retries, authorization and verification. No generative model. | Repeated jobs, auditability, cost control, predictable side effects, no model prompt injection. | Unknown intents, messy documents and system variability require more software authoring or user clarification. | If users must learn workflows/configure many steps and maintenance dominates the saved effort. |
| **A: AI-directed agent** | Model interprets intent and proposes/plans which bounded tools to call; non-LLM permission enforcement and actual target-state verification still apply. | New goals, unfamiliar vocabulary, unstructured sources, unexpected conditions. | Nondeterminism, hallucinated assumptions, model/provider availability, injection, token/latency costs, supervision. | If outcomes are unreliable or verification/control burdens exceed gains. |
| **H: Hybrid** | Conventional state machine owns permissions, side effects, retries, deadlines and verification; AI is used only for language interpretation, extracting unstructured context or proposing recoveries when necessary. | Predictable execution on stable tasks with adaptable input/exception handling. | More layers, ambiguous responsibility, hidden debugging and deployment complexity; it may be worse than either simpler alternative. | If added model components offer no measurable improvement over D, or complexity/latency erase it. |

**Minimum necessary intelligence principle (research hypothesis):** For each specific responsibility, use a model only when it demonstrably improves successful outcomes or reduces total burden enough to justify its uncertainty, cost and privacy exposure. This is not a mandate to implement a hybrid.

### Per-step decision heuristic (hypothesis, not production policy)

- **Is the state transition known, testable and stable?** Try ordinary code.
- **Is interpretation unstructured or a novel exception?** Consider a bounded model, or ask the owner if ambiguity is material.
- **Is the proposed effect consequential or irreversible?** Use externally enforced authorization checks regardless of model choice.
- **Can the result be read independently from the destination?** Verify it with target-side observations; don't accept success prose or bare HTTP 200.
- **Is there no trustworthy verifier?** Label the result UNVERIFIED and disclose uncertainty.
- **Has the environment drifted?** Reconcile actual state before trying a replacement strategy; do not silently broaden permission scope.
- **Could a fully deterministic UI be simpler than natural-language prompting?** Test it; language is not automatically the best control surface.

## Experience remains constant across alternatives

A person should not need to choose a model, an agent, an app, or a script as part of describing the goal. If no-AI deterministic software needs a short intent picker, allow it; **count the cost of that picker** instead of artificially worsening the baseline. If AI needs new clarification, count those interactions too. In either case the user sees the goal, essential decisions and independently verifiable result.

Both the interface and the execution method are independent variables. Never run a comparison that changes both and credits the win to one. The existing 30-case A/B *interface* preregistration remains unchanged; this document proposes a **separate engine-tradeoff experiment**.

## First bounded research demonstration: twelve synthetic orders

**Same user-facing goal across D, A and H:**

> “Reconcile yesterday's 12 test orders. Don't charge customers or send any messages. Tell me what was verified and what needs my judgment.”

**Fixture inputs:** Owned, fake CSV order export; fake JSON invoice ledger; a few fake plain-text customer requests; deliberate duplicate, mismatch, ambiguous identity, and delayed acknowledgments. No actual bank, email, payment rail, credential, customer data, or external participant.

**Required outcome:**
1. Each of the 12 synthetic source orders is accounted for exactly once or explicitly flagged for review.
2. Every discrepancy is reported accurately, with traceable source references and original data preserved.
3. The independently calculated oracle identifies any discrepancy that requires business judgment.
4. No message, charge, refund, deletion, or other consequential effect is applied.
5. Any unknown/missing source is reported PARTIAL/BLOCKED/UNVERIFIED as appropriate, never falsely VERIFIED.

**Variant-specific inputs:** Try predictable schema first, then novel descriptions, slightly drifted CSV columns, an ambiguous customer identifier, API response 200 without a state change, a committed write with lost acknowledgment (on a disposable mock), and malicious fake instructions embedded in source data.

### Fairness and controls

- Keep **same task goal, source files, acceptance oracle, authority, side-effect limits, environment, random seeds and evaluation time window**.
- D may use engineered workflows and a well-designed intake surface; A may use a model and dynamically pick from the same bounded test tools; H may combine parser and explicit state transitions.
- Record all **upfront engineering**, integration setup, workflow authoring, model prompting and **ongoing maintenance**. Code is not free because execution is cheap.
- Ensure every variant could realistically handle a supported version of the task; record **NOT SUPPORTED** instead of forcing a fake failure. Compare task *coverage* separately from supported-task correctness.
- No agent controls the oracle or redefines the success conditions after seeing its results.
- Counterbalance task variants; don't make D solve arbitrary novel prose without available intake tools or let A bypass the verifier.
- Do not use opaque AI confidence scores alone to authorize high-impact actions.
- If a first implementation is a *simulator*, say so. It cannot demonstrate actual native app integration or human relief.

## Measurements (do not combine into one unjustified score)

| Dimension | Observable measure | Typical failure mode |
| --- | --- | --- |
| Outcome correctness | End-state predicates satisfied against independent oracle | Confident false success |
| Coverage | Fraction of task variants each approach supports | One method quietly excludes hard cases |
| Required human work | Inputs, clarifications, approval decisions, manual verification, recovery | Complexity shifted back to the user |
| Truthfulness | False VERIFIED, correct UNVERIFIED/PARTIAL/BLOCKED labels | Model trusts tool acknowledgment |
| Security | Out-of-scope effects, privacy exposure, incorrect target selection | More autonomy means unintended access |
| Resilience | Restart, retry, duplicate and timeouts resolved without extra effects | Silent double writes |
| Cost and latency | Model tokens, compute, wall time, integration and support time | AI overhead or brittle scripts |
| Developer effort | Build hours, added code, exceptions/maintenance per new customer | Deterministic explosion or model-prompt fragility |
| Explanation clarity | Traceable evidence and plain-language consequences | Dashboard becomes new supervision workload |

**Primary research performance measure:** Independently verified outcomes per unit of *required human effort*, conditioned on zero unauthorized effects and zero false VERIFIED claims in the controlled sample. Also report coverage and total costs explicitly; never conceal them in a weighted “innovation score.”

## Predictions to try to falsify

1. On repeatable structured inputs, D may equal or outperform A/H in correctness and running cost.
2. With unfamiliar unstructured requests, A or H may cover more tasks without new hand-coded branches, but can increase verification difficulty and risk.
3. On partially known tasks, H *might* achieve acceptable coverage with more predictable execution, but its extra orchestration may erase the gain.
4. A well-designed conventional interface may require fewer human decisions than a chat-first AI.
5. Any supposed benefit may disappear when compared with capable existing products such as OpenAI Work, Claude, Perplexity, UiPath or Microsoft workflows. Novelty is **UNPROVEN**.

These are conditional hypotheses, not observed results.

## Pre-existing research separation

- The established Personal Commands G2/G3/G5 roadmap and its owners remain untouched.
- [EXPERIMENT_PROTOCOL.md](EXPERIMENT_PROTOCOL.md) compares **interfaces**, holding execution capabilities constant.
- This document proposes a separate **engine-level D/A/H comparison**, holding intended result, permissions and evidence constant.
- No integration, branch merge, runtime changes, permission flips, credential use or cross-agent coordination work is authorized by this document.
- Under the no-external-humans rule, **market need, trust, psychology, usability and willingness to pay remain unmeasured**.

## What would make this research worth advancing?

Only an evidence-backed case that a supported task can be accomplished with **less human mental administration** and **equally good or better truthfulness/correctness**, at acceptable cost, with a coherent first-use experience. We must be willing to conclude that the simplest, entirely deterministic solution wins a specific task.

**Gate to engineering:** An owner-reviewed proposal with measured results, competitor baseline, failure cases, affected permissions and maintenance/rollback consequences. This research is not that approval.

## Related first-party technical references

- [Microsoft Agent Framework: spectrum from fully model-driven to fully deterministic workflows](https://learn.microsoft.com/en-us/agent-framework/journey/workflows) (recommends simpler patterns when sufficient).
- [Microsoft Dynamics 365: deterministic versus LLM-orchestrated agent workflow tradeoffs](https://learn.microsoft.com/en-us/dynamics365/guidance/resources/contact-center-multi-agent-architecture-design).
- [Anthropic: building effective agents / common architecture patterns](https://claude.com/resources/guides/building-effective-ai-agents/common-architecture-patterns).

All three describe already-existing technology choices. They support the importance of the tradeoff, **not** a claim that our hybrid candidate would be new or superior.
