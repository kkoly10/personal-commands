# R&D charter — Outcome-First Computing for Personal Commands

**Classification:** RESEARCH & DEVELOPMENT — INDEPENDENT COMMERCIAL-VIABILITY DISCOVERY  
**Decision status:** HYPOTHESIS ONLY; NOT A ROADMAP CHANGE OR IMPLEMENTATION AUTHORITY  
**Date:** 2026-10-17  
**Workstream owner:** Independent product-research track; G2/G3 engineering and validation remain separately owned.  
**Participant policy:** No external human recruitment, interviews, surveys, outreach, or access to real third-party accounts.

## Research assignment

Investigate whether a commercially compelling version of Personal Commands could reduce the *cognitive burden of computing* more effectively than conventional apps, chat-first assistants, remote desktops, and currently available computer agents.

The question is not “How many actions can an AI perform?” It is **“What responsibility can the product remove from the user's mind—not merely from their hands?”**

The broader user problem: *people want to accomplish things without understanding the internal organization of software*. Today's users often remain responsible for app selection, remembering locations and states, deciding how to break down work, monitoring progress, recovering from failure, and checking whether success messages correspond to reality.

## Technology independence — expanded research principle, October 17, 2026

**Our single product-research question:** “Can someone describe the result they want and receive proof it happened—without having to understand or supervise the software that made it happen?”

This is intentionally **not** a question about whether an AI model can operate a computer. Traditional deterministic software may completely solve a supported job, including intent selection, execution, recovery and independent verification. AI-directed execution is only one candidate method. A hybrid is another candidate, **not** the predetermined winner.

The research process must compare at least three alternative implementations where appropriate: **D** — deterministic rules/workflows; **A** — bounded model-directed execution; and **H** — hybrid, with ordinary code controlling critical state transitions. All retain independent outcome checks and appropriate human consent. None is authorized for the production roadmap by this paragraph.

Do not conflate the existing A/B **interface experience** preregistration with a new D/A/H **execution engine** comparison. See [CORE_QUESTION_AND_ENGINE_NEUTRALITY.md](CORE_QUESTION_AND_ENGINE_NEUTRALITY.md).

The Jobs lens is balanced by documented counterexamples: the G4 Cube was discontinued despite design ambition, MobileMe was criticized by Jobs for launch/test shortcomings, and Apple's iPhone third-party development stance evolved between 2007 and 2008. See [JOBS_METHODS_AND_MISTAKES.md](JOBS_METHODS_AND_MISTAKES.md). Product elegance, strong convictions or architectural novelty never substitute for tested customer value.

## Jobs-inspired design filter

This is an interpretation of **public product decisions and interviews**, not a psychological diagnosis of Steve Jobs. Use the design logic critically rather than quoting him as an authority.

1. **Start from customer experience and work backward.** Define a result the user instantly understands. Only then choose implementation.
2. **Challenge necessary-looking interactions.** The fixed keyboard was not improved; the iPhone replaced a fixed input surface with an adaptive one. Here, challenge the necessity of app navigation, persistent chat transcripts, tool picking, and progress babysitting.
3. **Remove rather than accumulate.** Each concept must specify what a person no longer needs to do, know, remember, or decide.
4. **Integrate humanistic and technical disciplines.** Use psychology, cognitive load, accessibility, privacy, safety engineering, HCI, and service design alongside agent tooling.
5. **Create a comprehensible first-use experience.** A user should be able to reach a meaningful result without a tutorial about agents, prompts, tool catalogs, or workflow engines.
6. **Adversarial restraint.** Fewer steps is not automatically better if the product hides critical risks, prevents expert inspection, or changes the user's values into defaults.

## Psychological model (hypotheses, not measured user data)

| Responsibility imposed by typical computing | Possible transfer to product | Retained by human |
| --- | --- | --- |
| Select appropriate app, model, file, menu, command | Context-aware selection of permitted tools | Grant access and set boundaries |
| Remember where information lives and which step completed | Authorized retrieval, durable progress | Correct ambiguity and stale context |
| Translate outcome into ordered steps | Goal decomposition and dependency tracking | Specify goals, priorities and meaningful constraints |
| Monitor endless progress events | Exception-first status with optional detail | Intervene at any moment |
| Detect hidden failure and false “done” | Check observed target state against independent oracle | Accept residual uncertainty and decide material exceptions |
| Recover when interrupted | Reconcile existing effects before retry | Approve compensation or irreversible changes |
| Remember repeatedly supplied information | Consented, provenance-aware reuse | Control retained context and access |
| Worry that AI is acting beyond intent | Bounded permission contracts and evidence | Control what the system may do |

**Design stance:** remove unnecessary monitoring, NOT consequential consent. “Quiet by default” must never mean “silent while doing high-risk work.”

## Research hypotheses

- **H1, primary:** A quiet, outcome-first experience using contracts, exceptions and evidence can reduce *obligatory human interactions per verified outcome* against a fair chat-first baseline without increasing errors or unauthorized effects.
- **H2, secondary:** Explicit consequence previews and reversible-by-design operations can reduce unsafe surprises without causing approval fatigue.
- **H3, secondary:** Outcome aftercare can catch time-delayed regressions without generating a new monitoring burden.
- **H4, adversarial alternative:** A technically strong chat-first assistant may already deliver the same benefit; if true, the concept adds no defensible value.
- **H5, commercialization:** Specific repeatable workflows in individual technical operators or small teams may have a lower acquisition/implementation burden than a universal consumer assistant. This remains untested.

None is presumed novel, patentable, feasible at scale, or commercially desirable.

## What the research must NOT do

- No changes to runtime, macOS settings, repository default branch, roadmap, production databases, keys, billing, deployments, or security policy.
- No extra “Mission Engine” or multi-agent coordinator authorized on the basis of this document.
- No pretending a static UI mock or local state-machine test demonstrates autonomous computer control.
- No pretending 30 simulated tasks equal 30 customers, or that modeled attention counts equal observed psychological relief.
- No use of personal mail, messages, financial information, or credentials as research fixtures.
- No publication, prospect outreach, or customer acquisition from this branch.

## Scientific discipline

For every research claim record: population/context, source/date, what is directly observed, what is inferred, alternative explanations, and evidence status. Pre-register outcomes before testing. Include negative controls, hostile cases, and conditions where the simplest interface performs worse.

Three definitions must remain separate:

- **Correctness:** observed final state actually satisfies explicit acceptance criteria.
- **Effort:** number and severity of *required* human interactions, including recovery work.
- **Confidence/trust:** a subjective human experience that deterministic fixtures cannot measure.

Don't combine these into an invented “innovation score.”

## Proposed stage gates (research-only; not binding on the G roadmap)

1. **Disprove unsafe concepts early:** zero unauthorized side effects and zero false *verified* completions in the defined mock conditions. Any counterexample is a design failure, regardless of average convenience.
2. **Demonstrate favorable tradeoff:** proposed screen/policy should require materially fewer avoidable human inputs than a competent chat-first baseline, at equal verified completion on identical scenarios. A >=40% reduction is a *hypothesized aspiration*, not a measured KPI or launch guarantee.
3. **Benchmark incumbents fairly:** existing Claude, ChatGPT, Perplexity, Microsoft and RPA patterns are recognized prior art. Confirm exact product support/current behavior before claiming a market gap.
4. **Commercial proof remains unavailable without market testing:** ability to implement and synthetic performance are NOT willingness to pay, customer acquisition, retention or product-market fit.
5. **Escalate to owner only with disconfirmable evidence:** include a concise options memo, what was removed from the user's mental workload, measured result, competing implementation, remaining risks and recommended experiment.

## Expected output

Research hypotheses, source ledger, interaction grammar, comparable nonproduction fixtures, independently scored experiment logs, adversarial reviews, and a conditional go/no-go recommendation. The output is **information for the owner** and has **no authority** over active development.

See [OUTCOME_FIRST_EXPERIENCE.md](OUTCOME_FIRST_EXPERIENCE.md), [EXPERIMENT_PROTOCOL.md](EXPERIMENT_PROTOCOL.md), and [EVIDENCE_AND_PRIOR_ART.md](EVIDENCE_AND_PRIOR_ART.md).
