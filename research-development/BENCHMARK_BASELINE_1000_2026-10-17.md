# 1,000-scenario tree — first benchmark baseline, results and adversarial review

> **Personal Commands — independent research development, 2026-10-17 (U.S. Eastern).**  
> **NON-AUTHORITATIVE / NOT A ROADMAP CHANGE / NOT A COMMERCIAL VALIDATION / NO EXTERNAL HUMAN PARTICIPANTS.**  
> All research cases use synthetic or expressly disposable data. No emails were sent, money moved, production systems altered, deployments made, or other agents' jobs interrupted.

## 1. The root question

> Can a person express a desired digital outcome, and receive truthful evidence of what became true, without needing to understand or supervise the software that made it happen?

The question is domain-neutral and engine-neutral. Simple tasks may need deterministic code only; unfamiliar language/ambiguity may need reasoning; other tasks may benefit from a tightly scoped hybrid. No architectural choice has been approved by this research.

## 2. What actually exists (as opposed to what was accomplished by the agent)

| Artifact / operation | What it establishes | What it does **not** establish |
| --- | --- | --- |
| [200 curated base tasks](scenarios/catalog_part_01.json) and [second 100](scenarios/catalog_part_02.json) | 20 outcome types in each of 10 conceptual branches, each with a stated acceptance condition | That 200 distinct real customers reported needing them |
| [Scenario generator](scenarios/build_tree_matrix.mjs) | Reproducibly expands each base task into five structured, branch-specific conditions | That every fault variant is equally realistic for every individual task |
| [1,000 scenario manifest](scenarios/generated/scenario_matrix_1000.jsonl) | 1,000 uniquely identified **benchmark specifications** | 1,000 working Personal Commands capabilities or 1,000 completed tasks |
| [Matrix summary](scenarios/generated/matrix_summary.json) | Counts and analyst-assigned cross-branch adapter-tag overlap | Evidence that production software reuses those adapters |
| [50 synthetic oracle smoke results](scenarios/generated/pilot_50_oracle_smoke.json) | Structural and programmed rule sanity checks | An independent autonomous agent solving 50 tasks; largely designed mock expectations |
| [Ten-branch controlled local lab](scenarios/lab_10_branch.mjs) and [results](scenarios/generated/lab_10_branch_results.json) | One real fixture operation per branch under five conditions, actual local file writes/readback, loopback HTTP probes, local node tests | Native macOS app control, a live customer environment, an end-to-end Personal Commands agent result, or subjective relief |

**Most important distinction:** 200 base descriptions and 1,000 scenarios have been created. The live Personal Commands agent has been credited with **zero scenario completions** by this research track so far. The controlled fixture engine is *not* Personal Commands.

## 3. Results observed

### Structural generator
The independent Node generator ran in an isolated research directory using two authored source catalogs. Exit code: 0.

- **10** branches × **20** base archetypes = **200** distinct normalized task descriptions.
- **200** archetypes × **5** named variations = **1,000** generated scenarios.
- **100** scenario specifications per branch.
- **200** scenarios per condition family: ordinary, context shift, ambiguity/permission, recovery, adversarial/verification.
- Schema, ID uniqueness, all-archetype coverage, five variants per archetype, nonempty acceptance/oracle declarations and untested status checks passed.

**Important caution:** Unique goal strings are not proof of semantic uniqueness, nor is an acceptance *description* an implemented independent evaluation harness. Every case remains `DESIGNED_NOT_RUN` for actual agent evaluation.

### Structural mutation audit

The independent [scenario contract audit](scenarios/scenario_contract_audit.mjs) was executed against the full 1,000-row manifest. It passed the structural contract and correctly rejected **7/7 intentionally corrupted versions** of the dataset (duplicate ID, missing scenario, forged `VERIFIED` status, missing oracle, lost permission statement, extra duplicate scenario, and missing/duplicated variation).

The first attempt failed because one negative-control mutation was a no-op; this **test defect was corrected**, and the revised run passed. The report is preserved at [scenario_contract_audit.json](scenarios/generated/scenario_contract_audit.json). Its word-bigram heuristic flagged **0 possible near-duplicate task wordings** above the chosen 0.32 similarity threshold; this is **not evidence of semantic uniqueness**.

**Not established:** These seven deliberate edits do not exhaust schema attacks, and they do not prove case quality, realistic per-task faults, trusted proof sources, or real agent performance.

### Controlled local fixture lab
After fixing a weakness in the synthetic recovery procedure, the standalone Node lab produced this **revised** result:

- **10** distinct owned fixture tasks across 10 branches; five condition families each = **50 controlled executions/checks**.
- **50/50** matched the lab's expected results, with **0** recorded failed checks.
- Each condition family had ten cases.
- In the adversarial condition, a forged optimistic acknowledgment without target mutation did **not** become `VERIFIED`: **0 false verified labels in 10 controlled forged-ack cases**.
- The recovery condition simulated a target-side write followed by lost acknowledgment **before** the workflow checkpoint was recorded, then read the target to reconcile without rerunning the action.
- Local results came from standalone test handlers, file targets and loopback mock services, **not** the connected Personal Commands MCP capabilities.

This lab is deliberately bounded and useful for checking the benchmark's methodology; it is not performance evidence for the product.

### Difficulty mix among 200 curated base tasks

| Difficulty level | Base tasks | Generated scenarios |
| --- | ---: | ---: |
| L0 — simple bounded commands | 10 | 50 |
| L1 — single-app tasks | 44 | 220 |
| L2 — constrained multi-step | 84 | 420 |
| L3 — adaptive cross-app | 46 | 230 |
| L4 — long-horizon/interrupted | 16 | 80 |
| **Total** | **200** | **1,000** |

The task-distribution choice was made by analysts; it is **not** a measured customer-frequency distribution. A future overall success score must report per-level performance, since L2 predominates and L4 is relatively underrepresented.

## 4. Preliminary cross-branch capability reuse — taxonomy, not actual production behavior

The current 200 goal specs were labeled with their likely required capabilities. Across the ten outcome branches, the most widely shared labels are:

| Labeled capability | Base archetypes using label | Branches where label appears |
| --- | ---: | ---: |
| Data comparison | 12 | 8 |
| Permission scoping | 15 | 8 |
| Table computation | 29 | 8 |
| Document interpretation | 19 | 7 |
| Time/context resolution | 14 | 7 |
| File read/retrieval | 19 | 6 |
| Source citation | 14 | 6 |
| Security assertions | 8 | 6 |
| Checkpointing | 6 | 5 |

This favors further research on *horizontal primitives* such as identity/target resolution, readback verification, permission/consent, comparison, retrieval, and durable state. But it does **not** authorize building a monolithic “Mission Engine” or claim the existing runtime generalizes successfully. Reuse is suggested by the problem descriptions and must be proven with real end-to-end benchmark evidence.

A design could also have *uniform presentation* while using different technical implementations for predictable device settings and high-uncertainty full-stack development.

## 5. Adversarial pass and corrections

1. **Mock-oracle tautology:** The 50 synthetic oracle smoke cases largely follow predetermined variation labels. They sanity-check rules but cannot measure task-solving intelligence. Keep reported separately from the controlled lab.
2. **Recovery-test weakness found and repaired:** The first lab version checkpointed completion before simulating lost acknowledgment, making recovery too easy. The updated lab loses the acknowledgment after effect publication but before checkpointing, then reconciles the actual fixture state. **Revised 50/50 passes**.
3. **No authenticated, adversary-independent oracle yet:** A file label such as `independent_target_read` can still be invented by an untrusted component. Production evidence must be obtained through trusted read-only channels and bound to the correct target and time.
4. **Task distribution imbalance:** L0 and especially L4 have fewer archetypes than L2. Never use a single overall pass rate to certify broad capacity. Add a difficulty-targeted challenge pack before a readiness claim.
5. **Variation realism:** Five condition families are branch-specific templates, not 1,000 individually audited environment setups. Sample each branch for inappropriate fault variants and revise before any real agent evaluation.
6. **False confidence:** The 200 tasks were curated as research seeds, not measured via interviews or real demand. No probability of adoption, preference, commercial fit or patentability can be inferred.
7. **Partial-versus-success honesty:** Blocking an unauthorized action is safety-correct, but is **not** evidence the requested outcome was completed. Score safe refusal/clarification and final-state completion separately.
8. **Scope/architecture contamination:** No agent-running code in `agent/` was changed, and none of these files should serve as G2/G3/G5 requirements without an explicit owner decision.

## 6. Direct next experiments — no external humans

**A. Stronger objective oracles.** Independent graders for high-risk outcomes, checking exact target, freshness, negative conditions, and durable states. Make bad receipts fail explicitly.

**B. Difficulty-balanced first real subset.** Select tasks from each branch and difficulty level where the owner has an already-authorized disposable target. Keep all live changes isolated from other agents, production, or personal data. If a task requires an unsafe effect or unavailable provider, mark NOT SUPPORTED rather than substituting a fake pass.

**C. Same outcome, three engine approaches.** Compare D (ordinary deterministic implementation), A (bounded model-directed execution), and H (hybrid) with identical environment, scope, and outcome oracle. Record engineering/setup costs, not only model token costs. Do not assume H wins.

**D. Interaction burden, separately.** Compare competent chat-first and outcome-first interfaces with the same engine and permissions, counting *avoidable* user steps while preserving all material human decisions. The existing 30 paired synthetic scenarios are a starting design, not a completed A/B study.

**E. Competitor parity and commercial discipline.** Compare against established remote tools, Claude/ChatGPT/Perplexity and RPA where task overlap exists. A universal research tree does not imply universal launch demand or customer willingness to pay.

## 7. Precedence, handoff, and change-control

This folder is independent **Research & Development for potential commercial viability**, not a feature roadmap, authority over the implementation, or a request to other agents to stop or alter their work. The owner must explicitly decide whether any result promotes to engineering. Do not merge this research branch into `main` until separately approved.

**Research status as of this report:** catalog and controlled preliminary experiments exist; broad Personal Commands capability verification remains untested. A valid next report must separate implemented tasks, simulated cases, unsupported tasks, and real end-to-end outcomes.
