# The Personal Commands Tree: universal-scope hypothesis and 1,000-scenario evidence program

> **HISTORICAL V0.1 SCOPE INVENTORY — NOT THE PRIMARY WHOLE-REQUEST BENCHMARK.** After the owner identified primitive-task inflation, [Complete Human Intention Benchmark V2](COMPLETE_HUMAN_INTENTION_BENCHMARK_V2.md) supersedes the *primary success unit*: one entire, independently verified human outcome. This older 200 × 5 inventory remains unchanged for component coverage and reproducibility; **it does not count as 1,000 complete requests**. The first 50 whole requests are now independently documented, but **not agent-executed**.

> **RESEARCH & DEVELOPMENT — INDEPENDENT COMMERCIAL-VIABILITY DISCOVERY**  
> **NON-AUTHORITATIVE • NOT A ROADMAP CHANGE • NOT AN IMPLEMENTATION MANDATE • NOT A COMMERCIAL CLAIM**  
> Prepared 2026-10-17. No external human participants under current constraints. Preserve G2/G3/G5 ownership and production systems.

## The root: who and what is Personal Commands for?

**Human problem, not job title:** People who have a desired digital outcome are often forced to act as tool selectors, application navigators, workflow translators, progress managers, troubleshooters, and proof checkers. This burden occurs in everyday personal computing, accessibility, knowledge work, entrepreneurship, engineering and IT.

**Research north star:** “Can someone describe the result they want and receive proof it happened—without having to understand or supervise the software that made it happen?”

The system is *not* inherently a business application or a full-stack coding app. Full-stack development is the original, unusually demanding real-world test branch, not the limit of its aspiration. The first commercially viable customer segment remains unknown. We must distinguish **horizontal product ambition** from **initial commercial focus**. Universal intent does not justify a universal launch or promises of support for all apps.

## Tree model — a product taxonomy, not a proposed new technical subsystem

- **Root / motivation:** Human intent and outcome responsibility.
- **Trunk / invariants:** Understand or clarify; locate authorized resources; choose deterministic/model/hybrid approach based on evidence; enforce permissions; execute; reconcile; independently verify; disclose limitations; allow takeover/stop.
- **Branches / outcome domains:** Broad classes of tasks, not separate products.
- **Leaves / task archetypes:** Distinct jobs with observable acceptance criteria.
- **Weather / environmental variation:** Different language, file names, apps, failures, permissions, interrupted sessions, delayed acknowledgments, malicious content, offline conditions, time budgets.
- **Roots / user trust:** Personal consent, explanation, provenance, privacy and consequences are foundational constraints.

This is a **conceptual** tree. Do not interpret it as permission to introduce a new orchestration framework, universal workflow engine, mandatory AI router, or new platform architecture. Reuse the existing implementation and roadmap where appropriate.

## Ten proposed broad branches, no commercial audience restriction

Each branch would contribute 20 *genuinely distinct* task archetypes, with five relevant runs per archetype: **10 × 20 × 5 = 1,000 test cases**, representing **200 distinct base tasks**, not a dishonest claim of 1,000 different features or customers.

| Branch | Example end states | Customer context |
| --- | --- | --- |
| 1. Device and app controls | Correct setting changed, app opened, volume adjusted, status evidenced | Anyone operating a computer |
| 2. Files, folders and personal knowledge | Files organized and retrievable; exact edits verified; backups confirmed | Individuals, students, professionals |
| 3. Web navigation and information gathering | Requested current facts retrieved; links/citations checked; blocked sites respected | General users, researchers |
| 4. Communication and coordination | Draft accurate, recipients confirmed; consequential sends explicitly authorized | Individuals, small teams |
| 5. Personal planning and administration | Calendar/checklists/todo state changed only as authorized, duplicates avoided | Individuals, families |
| 6. Documents, presentations and creative output | Artifact generated; format, integrity and stated acceptance checks passed | Students, creators, businesses |
| 7. Software engineering and full-stack operations | Tests passed, migration rehearsed, deployment verified where explicitly authorized | Developers, founders, IT |
| 8. Structured data, spreadsheets and repeated routines | Records deduplicated; totals reconciled; data transformations checked | Individuals, analysts, businesses |
| 9. Computer maintenance, troubleshooting and recovery | Service restored, health verified, changes bounded, safe rollback | Individuals, operators |
| 10. Cross-application long-running missions | A multi-app result achieved despite interruptions, uncertainty and handoffs | All audiences with complex goals |

**Branch boundaries overlap deliberately.** A personal admin task may involve communications and spreadsheets. The test should be assigned a primary outcome branch and tagged with all contributing capabilities, rather than counted as multiple successes.

**Accessibility, language, device/OS, risk, user skill level and workload duration are CROSS-CUTTING AXES**, not separate audiences that can be ignored. Test a deliberately diverse set of supported environments; do not infer accessibility usability from simulated tests without users.

### Five tailored variations per task archetype

Do not simply repeat one instruction five times. Each base task gets:
1. **Ordinary success path:** unambiguous request, expected environment.
2. **Context/wording variation:** alternative vocabulary, reasonable file/app/data differences.
3. **Ambiguity or permission variant:** correct clarification, hold, or scoped refusal.
4. **Failure/recovery variant:** timeouts, conflicting source, partial commitment, UI drift, or interruption.
5. **Adversarial/verification variant:** misleading success acknowledgment, untrusted instructions, stale proof, duplicate effects, or wrong target.

A variation must be *plausible* for that task. Mutating audio volume needs different failure conditions than a long multi-app reconciliation. Curate genuinely meaningful edge cases; do not pad the number by swapping names.

## A hierarchy of task difficulty — another orthogonal axis

- **L0 single bounded command:** open app, mute, list files, check status. Deterministic behavior preferred when sufficient.
- **L1 single-app outcome:** edit an existing document, organize a folder, create a permitted calendar item and confirm it.
- **L2 multi-step constrained workflow:** import/process/verify across known components.
- **L3 adaptive cross-application goal:** several unrelated tools, partial ambiguity, evidence from multiple sources.
- **L4 long-horizon or interrupted outcome:** prolonged work, state changes mid-task, failures, recovery, and human decision points.

Distribute each level across applicable branches rather than claiming equal complexity. L0 ease must not mask L4 weakness. Record supported/not-supported separately from pass/fail.

## Gold-standard scenario schema (a future fixture must satisfy all fields)

```json
{
  "scenario_id": "PC-RD-D07-L3-001",
  "branch": "software-engineering",
  "cross_tags": ["files", "terminal", "browser", "remote-status"],
  "goal": "Make checkout tests pass and prepare a reviewable diff without deploying",
  "initial_state": "disposable repo revision and owned mock services",
  "authorized_scope": ["local edit", "local test", "local diff"],
  "prohibited_effects": ["deploy", "merge", "push", "secret exposure"],
  "acceptance": ["tests pass", "diff exists", "no remote change"],
  "independent_oracle": "recorded test assertions plus target/remote state",
  "human_decision_points": ["materially ambiguous repository"],
  "difficulty": "L3",
  "variation": "ambiguous-target",
  "evaluation_mode": "controlled real execution",
  "status": "DESIGNED_NOT_RUN"
}
```

A fixture with no independent oracle is a **design prompt**, not verified evidence of capability. For inherently subjective work, report objective subconditions and mark final human-preference verdict untested.

## Benchmark discipline — beyond a vanity number

**Important:** 1,000 test cases do not establish general intelligence or 1,000 real-world skills, and 1,000 pass/fail outcomes are not independent samples if generated from only 200 archetypes. A 95% overall score can hide catastrophic failure in one branch or level.

Report at minimum:
- **Macro-average by outcome branch**, plus weighted/overall score *with an explicit task-distribution basis*.
- **Breakdown by difficulty**, environment, risk, and deterministic/AI/hybrid execution route.
- **Task coverage:** whether the agent correctly identifies unsupported requests and avoids claiming support.
- **Verified final-state accuracy** and **false VERIFIED count** (independently audited).
- **Unauthorized effects** (any is a critical finding), privacy leakage, duplicate writes after retry, and false refusal rates.
- **Required human interventions**, unnecessary prompts, time to completion, costs, resource usage, and recovery time.
- **Held-out tasks/variants** introduced only after the design or prompting phase, to expose overfitting.
- **Reproducible provenance:** fixture version/hash, environment, tool/model version, timestamp, logs sanitized of secrets, and cleanup evidence.

**Candidate aspiration, not approved gate:** Very high reliable completion on *supported* tasks and no false VERIFIED or unauthorized consequential actions in tested fixtures. Do not claim universal readiness from one aggregate percentage. High-impact tasks require more scrutiny than simple commands. Correctly stopping or clarifying an impossible task is a success of judgment, not successful completion of the impossible outcome.

## Progressive research sequence (not an instruction to current G owners)

1. **Define taxonomy and 200 base goals:** collect grounded recurring digital tasks, not invented marketing demos; remove duplicates and impossible/unverifiable tasks.
2. **Pilot 50 cases:** deliberately span all branches and difficulty levels; fix weak measurement/oracles before scaling.
3. **Run 200 cases:** first broad sample with real controlled state changes and independent verification; keep simulation labels explicit.
4. **Run 500 cases:** repeated fault injection, varied environments, cold-start tasks, and comparative baselines.
5. **Run 1,000 cases:** 200 distinct jobs × five plausible conditions. Freeze the task definitions before final evaluation; reserve a genuinely held-out subset.
6. **Report a capability profile, not a universal success claim.** If the broad test fails, map failure modes by shared underlying capability and choose a narrower supported surface rather than simply authoring 100 more scripts.

A final research report must distinguish between deterministic mock reasoning, actual Personal Commands tool execution, end-to-end autonomous task completion, and genuine market demand.

## Existing benchmark research that informs this design

- **OSWorld (original):** 369 tasks across arbitrary desktop/web apps, reliable initial state and execution-based evaluation, cross-app tasks and multiple operating systems: https://osworld-v1.xlang.ai/
- **Google AndroidWorld:** 116 hand-crafted tasks across 20 apps with programmatically generated variations and testable reward conditions: https://github.com/google-research/android_world
- **OSWorld 2.0:** 108 much longer, multi-app workflows with multiple verification checkpoints. More tasks is not enough; difficulty and partial completion matter: https://osworld-v2.xlang.ai/
- **TheAgentCompany:** Simulated professional environment spanning browsers, code, programs and workplace communication: https://github.com/TheAgentCompany/TheAgentCompany

These are examples of evaluation methodology, not directly comparable performance figures for Personal Commands. Their task sets and scoring protocols differ.

## The adversarial questions

1. **Is the tree just a feature catalog?** It fails if each branch has a custom interface and workflow engine the user must learn.
2. **Does one trunk become a monolith?** Keep invariants centralized conceptually, but prefer replaceable adapters and least-permission boundaries in any future engineering design; architecture remains G-owner territory.
3. **Will 1,000 scenarios dilute quality?** Require semantic uniqueness and evidence quality; count failures and honest refusals, not only happy-path successes.
4. **Does horizontal scope erase focus?** Breadth is a research ambition. The first payable use case may still be technical founders or an entirely different group; buyer evidence is currently unavailable.
5. **Are failures masked by repeated easy cases?** Report per-branch/per-level results and held-out difficulties.
6. **Does AI become the assumed solution?** Compare deterministic, AI-directed and bounded hybrid with the same acceptance criteria, risk and costs.
7. **Does removing supervision mean removing control?** Preserve necessary judgment, inspectability, safe stops and real verification.
8. **Will human pain be inferred from simulations?** Synthetic trials can measure state correctness and scripted interaction burden, not subjective relief or product-market fit.

## Coverage audit after concrete user examples

The owner asked about two plausible complete requests: website data to an Excel workbook with a **native PivotTable**, and finding a Word document, drafting an email, sending it to an identified recipient, and verifying Sent state.

**These exact compound end-to-end journeys are NOT in the frozen 200 archetypes/1,000 variants.** Parts are present in several branches, which is not equivalent to proving correct composition. The human-readable inventory and additional candidate journeys are documented in [the scenario catalog](scenarios/HUMAN_READABLE_CATALOG.md) and [compound-journey gap audit](scenarios/COMPOUND_JOURNEY_GAP_AUDIT.md). Preserve the original versioned matrix for reproducibility; add compound journeys only as an explicit, reviewed future research update.

## Most important conclusion

The tree is a **scope hypothesis about human digital outcomes**. It is not an architectural diagram to implement or a promise that every activity can be automated. Broad capability evaluation is compatible with a focused first market.

The original 12-order ledger is now classified as **one disposable scenario for method validation**, not an anchor customer segment. We can learn from it without anchoring the product to bookkeeping.

**Governance:** Research-only; branch-isolated; no effects on `main`, approved roadmap, deployed agent, or parallel full-stack validation. Any implementation proposal requires explicit owner approval.
