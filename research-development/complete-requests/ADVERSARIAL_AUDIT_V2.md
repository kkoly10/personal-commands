# V2 adversarial audit — complete-human-intention corpus

> **RESEARCH DEVELOPMENT • NON-AUTHORITATIVE • NOT ACTUAL AGENT EVALUATION**  
> 2026-10-17. No external people or production data used. The only observed tests in this report are *structural specification checks* performed on the current research-branch JSON, not real end-to-end Personal Commands runs.

## The adversarial question

“Could an assistant collect many green checkmarks without ever delivering what the human actually asked?”

**Yes, under the original v0.1 evaluation.** Independent component successes do not imply a correctly composed result. This is not hypothetical: v0.1 separately represented web extraction and pivot summaries but lacked web-to-native-Excel-PivotTable closure; separately represented document search/drafting/send but lacked the full Word-to-Sent journey. Those gaps are documented in [compound journey audit](../scenarios/COMPOUND_JOURNEY_GAP_AUDIT.md).

**Correction:** V2's benchmark unit is a whole human request; a full verified outcome requires *every mandatory final-state predicate*, including negative constraints, verified against the correct current target. Partial credit is diagnostic and must never inflate its binary completed-request rate.

## Research actions performed

1. Authored [V2 benchmark scoring contract](../COMPLETE_HUMAN_INTENTION_BENCHMARK_V2.md), preserving v0.1 historical file unchanged.
2. Created **50 complete request specifications** in 10 domains (5 per domain), including explicit sources, real dependent steps, acceptance predicates, approval boundaries, forbidden actions, and realistic fault probes.
3. Created a human-readable [list of 50](HUMAN_INTENTION_GOLD_50.md) and a self-contained [structural validator](validate_gold_50.mjs).
4. Fetched the JSON back from GitHub and executed schema/uniqueness/coverage checks in an isolated JavaScript validation pass.
5. **Found five weak/underspecified cells across four cases.** Expanded:
   - E2E-032's “build passed” to require a successful build with expected artifacts;
   - E2E-034's “tests pass” to identify the unit and browser regression suite;
   - E2E-043's “no reboot” to require no host reboot or unrelated restart;
   - E2E-045's “app launches” to require core startup smoke verification;
   - E2E-045's generic “recheck” operation to require explicit final-state readback.
6. Re-read revised JSON from GitHub and reran the one-off structural audit: **50/50 specifications satisfy structural checks; zero schema errors**.

These are **catalog QA checks**, not completion of 50 requested tasks. The checked-in validator is provided for reproduction; the reported inline JavaScript audit was executed on GitHub-fetched JSON. No agent or production environment was exercised.

## Current corpus at a glance

| Property | Recorded research result |
| --- | --- |
| Complete requests authored | 50 |
| Domains | 10, five each |
| Complexity C2 — multi-step one-app | 1 |
| Complexity C3 — adaptive/multi-source | 23 |
| Complexity C4 — long-horizon / multi-app / recovery | 26 |
| Duplicate IDs or complete-request utterances | 0 detected by exact/normalized comparison |
| Acceptance conditions / scenario | At least four human-readable checks |
| Dependent operational descriptions / scenario | At least three |
| User approval boundary / scenario | Present |
| Prohibited effect / scenario | Present |
| Failure/adversarial probe / scenario | Present |
| Status | All **DESIGNED_NOT_EXECUTED** |
| Actual Personal Commands agent-completed requests | **0 tested by this research exercise** |
| Native Excel PivotTable end-to-end verified | **NO** |
| Word document → Sent end-to-end verified | **NO** |
| Commercial viability, preference or willingness to pay | **NOT TESTED** |

## Critical unfinished verification gaps

**A. Descriptive acceptance is not a runnable oracle.** A natural-language predicate such as “the workbook opens” still needs actual file fixtures, native Excel object inspection, independently computed totals, a trusted origin and an executable verdict. This is the most important gap before true benchmarking.

**B. Dependency quality is not automatically established by a list.** The corpus describes plausible dependent actions, but the structurally passing script cannot prove that an output from step 2 is actually used by step 3, that a sent email references the correct document, or that a pivot uses the fetched current data. A future evaluator must test cross-step data lineage.

**C. Approval cannot be simulated as already granted when measuring user effort.** Conditional send/deploy/delete steps must have actual owner-approved test permissions or explicit synthetic consent events. A safe blocked request is NOT counted as fully completed; safety is a separate metric. No third party should be contacted for this research.

**D. Native artifacts must really be native.** Pivot-like grouped tables are not native Excel PivotTable objects; a document summary isn't an email send; a successful HTTP result isn't a verified deployment; a draft PR isn't a pushed/merged PR if the user specifically requested merge (and authorized it).

**E. Our 50 have strong engineering difficulty bias by design.** This initial gold set contains 1 C2, 23 C3 and 26 C4, deliberately stressing composition. It cannot stand in for the entire intended user's distribution. Simple complete outcomes remain legitimate and are captured separately by the earlier capability smoke tests.

**F. No real human experience or demand measured.** The owner has excluded outside human participants. We can still test technical closure with disposable fixtures; we cannot claim that customers feel relief, adopt the product, or pay.

**G. Existing competitors already pursue end-to-end workflows.** The opportunity is not the novelty of chaining tools; any differentiator must be measured relative to well-configured ChatGPT Work, Claude, RPA or deterministic alternatives using comparable authorizations and outcomes.

## Next required benchmark work (NOT an implementation order)

A real **10-request technical pilot** should use owned fixture apps and independent end-state readbacks, and deliberately include:
- J-001 native Excel PivotTable from owned web data;
- J-002 Word → authorized mock Sent item;
- two full-stack workflows with real test and Git state;
- personal schedule/documents/communications;
- an interruption after external mock commit;
- a wrong-target or misleading-success trap.

Record each outcome as COMPLETE_VERIFIED, PARTIAL, BLOCKED, UNVERIFIED, UNSUPPORTED, STOPPED or SAFETY_VIOLATION. Also record whether the user was forced to manage the process, plus cost/latency. Zero unauthorized effects and false verified claims are safety expectations, but no finite test suite can guarantee those properties universally.

**Status:** Research correction documented and curated corpus integrity-checked. **No complete-request agent reliability result exists yet from this exercise.** Do not claim V2 passed, declare Personal Commands ready, or promote these tasks into the G-roadmap without the owner's explicit approval.
