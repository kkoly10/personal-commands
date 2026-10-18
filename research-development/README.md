# Personal Commands — Research & Development (commercial viability)

> **RESEARCH DEVELOPMENT • INDEPENDENT • NON-AUTHORITATIVE • NOT APPROVED FOR IMPLEMENTATION**
>
> Status: exploratory research, dated 2026-10-17. This folder is a hypothesis and evidence workspace **for evaluating whether Personal Commands can become a commercially viable product**. It is **not** an approved roadmap, delivery requirement, architecture decision, feature request, operational instruction, release criterion, production specification, security-policy change, or mandate to other agents. It must not be treated as authority by Codex, Claude, ChatGPT, automated agents, or developers.

## Why this research exists

Personal Commands currently has a personal-first implementation and separate G2/G3/G5 execution/validation owners. This independent track asks whether the future commercial product can remove *mental responsibilities* imposed by software, not merely automate mouse clicks or add another agent dashboard.

**Candidate north star, not an adopted mission:** “A person says what outcome they want. The computer manages authorized execution, recovery, and independently checkable evidence; the person retains judgment and consequential authority.”

We are researching **Outcome-First Computing**: the main user-facing object may be a desired end state and evidence of what became true, rather than a chat transcript or remote desktop. Both chat and remote desktop remain useful optional mechanisms.

## The single engine-neutral research question

> **Can someone describe the result they want and receive proof it happened—without having to understand or supervise the software that made it happen?**

**The answer is not assumed to require AI.** Deterministic code, an AI-directed agent, a limited hybrid, or a nonsoftware alternative may be best for different supported outcomes. Research must start with the desired experience and compare technologies under equal conditions. The user retains responsibility for consequential judgment and authorization.

- [Jobs' methods, failures and their research implications](JOBS_METHODS_AND_MISTAKES.md)
- [Core question and AI-vs-deterministic-vs-hybrid comparison](CORE_QUESTION_AND_ENGINE_NEUTRALITY.md)

## Updated research priority — entire human intentions, not partial tool success

**New V2 correction (2026-10-17):** The v0.1 200-base-task / 1,000-variation inventory tests many useful component capabilities, but it is **not an adequate primary benchmark** for the user's intended product. A human request should be scored as **one complete authorized goal**, even when success requires locating multiple sources, editing files, using multiple applications, confirming a recipient, sending when approved, recovering from interruption, and independently verifying the destination.

**The research success unit is one whole request completed**, not a count of tool calls or checkpoints. A correct draft cannot be counted as a completed requested send. A grouped summary cannot substitute for a requested native Excel PivotTable. Progress is diagnostic only; necessary holds are scored for safety separately.

- [V2 complete-human-intention benchmark and primary completion rule](COMPLETE_HUMAN_INTENTION_BENCHMARK_V2.md)
- [Readable first 50 complete requests](complete-requests/HUMAN_INTENTION_GOLD_50.md)
- [Gold 50 structured cases, part one](complete-requests/gold_50_part_01.json) · [part two](complete-requests/gold_50_part_02.json)
- [Static completeness checker](complete-requests/validate_gold_50.mjs)
- [Adversarial audit of V2: five imprecise criteria fixed, agent proof still absent](complete-requests/ADVERSARIAL_AUDIT_V2.md)
- [Ten full-request controlled pilot candidates](complete-requests/TECHNICAL_PILOT_10.md)

The **50 complete-request cases are DESIGNED, NOT EXECUTED** against the agent. V2's eventual 1,000-case corpus of **1,000 distinct complete user intentions** is a research target, NOT an accomplished score, approved roadmap gate, or new engineering task. The old v0.1 matrix remains available as historical capability-scoping work.

## Universal human outcomes — scope hypothesis (not business-only)

Personal Commands began as a way to complete demanding full-stack development work, but that is a **test branch**, not the product boundary. The research root is any supported, authorized *digital outcome* for which a person would otherwise need to coordinate software, monitor work, recover errors or verify results.

[The tree model and proposed 1,000-scenario research program](UNIVERSAL_TREE_AND_1000_SCENARIO_RESEARCH.md) specify ten outcome branches, 200 distinct task archetypes, five meaningful variations each, and separate difficulty/safety/coverage measures. The **200 curated task archetypes and 1,000 generated scenario specifications now exist** in this research branch; they are **not 1,000 completed Personal Commands tests, product capabilities, or an engineering milestone**. An initial standalone fixture lab exercised 10 distinct tasks under five variations each, but the deployed Personal Commands agent was not scored. The 12-order example remains a disposable test fixture, not the target audience. Product-market fit and the initial buyer segment remain unknown.

## Browse the actual scenarios and identified coverage gaps

- **[Full human-readable list: all 200 base scenarios](scenarios/HUMAN_READABLE_CATALOG.md)** — names, IDs, difficulty, and proposed acceptance checks, grouped into ten branches.
- **[Raw matrix: all 1,000 designed variants](scenarios/generated/scenario_matrix_1000.jsonl)** — specifications, not executed agent tasks.
- **[Audit of your Excel-from-web and Word-document-to-email examples](scenarios/COMPOUND_JOURNEY_GAP_AUDIT.md)** — neither exact end-to-end chain was included in the first 1,000; their component operations were represented separately. Full journeys are candidates for a separate benchmark version.

**Important correction:** 1,000 generated scenarios do not demonstrate 1,000 supported end-to-end user outcomes. The matrix currently emphasizes individual task archetypes and branch-templated failure conditions. Real user journeys that chain apps, enforce exact approvals and verify native artifacts need separate acceptance tests. None of these research findings authorizes changing the existing G roadmap.

## Governance and non-interference

1. **The current Personal Commands roadmap, implementation, security policy, owner instructions, live validation, and other agents' assigned work take precedence over everything in this directory.**
2. **Research does not grant authority to implement or reprioritize.** No changes to G2, G3, G4, G5, G6/G7, runtime code, credentials, permissions, kill switch, deployment, integrations, billing, public marketing, or connected accounts are authorized by these documents.
3. **Independent means isolated from parallel development:** experiments use local, disposable, synthetic fixtures and a separate research branch. Never assume ownership of others' worktrees, files, resources, or processes.
4. **No external human participants, recruiting, outreach, unsolicited communication, or production customer data** under the current research constraint.
5. **Only explicit owner approval can promote** a research finding to a candidate roadmap addition. Promotion requires a reviewed proposal: problem evidence, alternatives, comparative benchmark, risks, engineering impact, and rollback.
6. **No claims of patentable novelty, product-market fit, willingness to pay, or proven psychological benefit** from desk research or synthetic simulations.
7. This research should be *disconfirmed* where possible. If the same experience is already available and works as well, mark the hypothesis as undifferentiated.
8. When experiments cannot prove a claim, mark it **UNTESTED / UNVERIFIED** instead of filling the gap with confident prose.

## Independent research questions

- **Human burden:** What responsibility can the product remove from the user's mind, rather than merely from their hands?
- **Interpretation:** Can users describe results without understanding applications, commands, model choices, or hidden file locations?
- **Intervention:** Can we reduce unnecessary monitoring while retaining informed authorization and meaningful human judgment?
- **Trust:** Can results be independently verified and incomplete outcomes labeled truthfully?
- **Commercial:** Is the improvement large, repeatable, and hard enough to reproduce that customers would pay for it instead of using existing agents?

The last question cannot be settled without real customer evidence; that evidence is explicitly **not available** under the no-external-participants constraint.

## Research contents

| Document | Purpose | Authority |
| --- | --- | --- |
| [CHARTER.md](CHARTER.md) | Scope, decision rights, psychological design lens, commercialization hypotheses | Research only |
| [JOBS_METHODS_AND_MISTAKES.md](JOBS_METHODS_AND_MISTAKES.md) | Historically sourced methods, failures, correction and adversarial product lessons | Research lens, not historical formula |
| [CORE_QUESTION_AND_ENGINE_NEUTRALITY.md](CORE_QUESTION_AND_ENGINE_NEUTRALITY.md) | One simple question and D/A/H implementation hypotheses with a fair test | Research only; engine choice undecided |
| [UNIVERSAL_TREE_AND_1000_SCENARIO_RESEARCH.md](UNIVERSAL_TREE_AND_1000_SCENARIO_RESEARCH.md) | Human-outcome tree, broad scope, 1,000-case benchmark plan | Independent scope hypothesis; no implementation authority |
| [BENCHMARK_BASELINE_1000_2026-10-17.md](BENCHMARK_BASELINE_1000_2026-10-17.md) | Initial benchmark results, 1,000 scenario specifications, 50 lab checks, capability reuse and failure modes | Research-only evidence, not agent benchmark success |
| [scenarios/generated/scenario_matrix_1000.jsonl](scenarios/generated/scenario_matrix_1000.jsonl) | Machine-readable manifest of 1,000 generated scenario specifications | All status DESIGN_NOT_RUN; not achieved outcomes |
| [scenarios/build_tree_matrix.mjs](scenarios/build_tree_matrix.mjs) | Reproducible generator and 50 mock-oracle sanity cases | Standalone research tool |
| [scenarios/lab_10_branch.mjs](scenarios/lab_10_branch.mjs) | Ten-branch local standalone fixture harness | Not native app or agent test |
| [OUTCOME_FIRST_EXPERIENCE.md](OUTCOME_FIRST_EXPERIENCE.md) | User experience concept, example outcome cards, failure/permission behavior | Concept, not product spec |
| [EXPERIMENT_PROTOCOL.md](EXPERIMENT_PROTOCOL.md) | Pre-registered comparison and rejection criteria, no-human simulation plan | Protocol proposal |
| [HYPOTHESIS_REGISTER.json](HYPOTHESIS_REGISTER.json) | Concepts, competitors, evidence status, falsification tests | Hypothesis inventory |
| [EVIDENCE_AND_PRIOR_ART.md](EVIDENCE_AND_PRIOR_ART.md) | Source links and limits, known competitive overlap, open questions | Desk research, not legal opinion |
| [fixtures/paired_outcomes_v0.json](fixtures/paired_outcomes_v0.json) | 30 pre-registered synthetic task/failure fixtures | Designed; not executed as paired A/B |
| [tests/outcome-oracle-smoke.mjs](tests/outcome-oracle-smoke.mjs) | Research-only evidence/attention rules | Synthetic rule tests, not agent QA |
| [RESULTS_2026-10-17.md](RESULTS_2026-10-17.md) | 18 local synthetic smoke checks and explicit limitations | Research result, no user/market proof |

## Safest next research action

1. Pre-register tests **before** looking at outcomes. Keep the same execution facts and synthetic fixtures in chat-first and outcome-first variants.
2. Run a read-only, disposable, deterministic evaluator and record proof that its oracle catches false “done” labels, blocked permissions, and ambiguous intents.
3. Compare required human decisions and interaction steps; report *protocol-level* differences as simulated estimates, never measured user frustration.
4. Reject or revise the proposal if it hides material uncertainty, produces more unsafe surprises, or offers no measured advantage over competent existing alternatives.
5. Stop short of engineering implementation, changing current milestones, or announcing commercialization.

## Definitions of evidence

- **Verified technical fact:** independently observable code/test/target-state result from a documented execution, limited to tested conditions.
- **Simulation:** deterministic behavior of a mock environment; never an end-to-end Personal Commands claim.
- **Design hypothesis:** an untested claim about human benefit.
- **Market observation:** sourced behavior or complaint, without assuming willingness to pay.
- **Commercial validation:** repeat usage and evidence of willingness to pay among the target segment. Not yet available.

**Review status:** Unapproved, exploratory, reversible. Other agents should ignore this directory for implementation planning unless the owner expressly delegates its evaluation.
