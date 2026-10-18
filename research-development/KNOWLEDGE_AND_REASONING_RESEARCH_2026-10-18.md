# Personal Commands — Knowledge, Reasoning and the Brain/Body Analogy

**2026-10-18 | Independent research development | NON-AUTHORITATIVE**

Research findings, not an approved architecture, production implementation, new workflow framework, commercial claim or prerequisite for S2/S3. Preserve ongoing Codex implementation and independent review. No live Mac, native app, production data, external user, real message or installed-runtime changes were used in this investigation. The only new repository artifact in this delivery is this research document. A standalone stdlib Python model, tests and detailed memo are supplied as conversation research artifacts, not installed product code.

## 1. Research question and verdict

The owner's progression is coherent: a tool-using assistant can act; deterministic workflows can repeat established procedures; a knowledge/reasoning layer might choose and compose procedures from evidence rather than requiring every complete request to have a bespoke script.

> Can Personal Commands combine established skills, current evidence and explicit action models to solve complete requests that were not individually scripted, with less human supervision and honest final-outcome verification?

The useful technical analogy is **cognitive architecture**: interacting mechanisms for memory, perception, reasoning, planning, action and learning. Borrow functional principles; do not assume a biological brain is equivalent to one hand-written program or that assembling modules creates human-equivalent cognition.

Symbolic reasoning and planning are themselves AI. The accurate distinction is **with or without a generative language model at runtime**, not intelligence versus ordinary programming. Conventional code can implement inference and search; its reasoning is limited by the supplied concepts, rules, action models and observations.

## 2. Most relevant research

### NASA Remote Agent: a powerful precedent without modern language models

NASA's 1999 Deep Space 1 experiment combined a planner/scheduler, executive and Livingstone model-based diagnosis. Controllers supplied goals rather than detailed commands. The planner could revise activity plans after degraded capabilities, while the executive monitored operations. This establishes programmable goal-directed reasoning in a carefully modeled environment, not arbitrary open-world desktop competence.

Sources: https://www.jpl.nasa.gov/news/computer-program-assumes-spacecraft-command/ and https://www.jpl.nasa.gov/nmp/ds1/tech/autoraFAQ.html

### Cognitive architectures: knowledge, episodes and procedures are different

Soar explicitly separates working memory, semantic knowledge, episodic experience and procedural learning. Its chunking mechanism can summarize successful problem solving into reusable rules. ACT-R is a computational theory for modeling human cognition. The 2017 Standard Model of the Mind paper synthesizes architectural ideas while explicitly describing a proposed, incomplete model—not a proven full human mind.

Sources:
- https://soar.eecs.umich.edu/home/About/
- https://soar.eecs.umich.edu/soar_manual/06_SemanticMemory/
- https://soar.eecs.umich.edu/soar_manual/07_EpisodicMemory/
- https://soar.eecs.umich.edu/soar_manual/04_ProceduralKnowledgeLearning/
- https://act-r.psy.cmu.edu/
- https://ojs.aaai.org/aimagazine/index.php/aimagazine/article/view/2744/0

### SHOP/SHOP2: a reusable planner still needs domain knowledge

Hierarchical task-network planning starts from goals and decomposes them using supplied methods and action preconditions. Different valid decompositions can be explored. UMD's project also documents information gathering and web-service composition. The planner need not encode a separate complete sequence for every instance, but the methods and action semantics do not appear magically.

Source: https://www.cs.umd.edu/projects/shop/description.html

### RAG: knowledge supply, not a complete brain

RAG retrieves external material for a language-generation model. It is not inherently an action planner, truth verifier, skill learner or permanent weight update. Retrieval at query time normally does not train weights; the original RAG research nevertheless included a training/fine-tuning recipe, so saying RAG never involves training would be inaccurate. Keyword search can complement embeddings; exact identifiers and contextual source metadata matter.

Sources: https://arxiv.org/abs/2005.11401 and https://www.anthropic.com/engineering/contextual-retrieval

### Grounded intelligence and learnable skills

Google's SayCan connects proposed language-level actions to actual skill feasibility. Voyager uses model-assisted executable skill memory in Minecraft. DreamCoder learns program abstractions and neural search guidance. These are meaningful precedents for tested reusable procedures and compositional learning, not proof that the same performance transfers to arbitrary user computers.

Sources:
- https://research.google/pubs/do-as-i-can-not-as-i-say-grounding-language-in-robotic-affordances/
- https://voyager.minedojo.org/
- https://arxiv.org/abs/2006.08381

### Particularly close prior art: Agent2World

First posted December 26, 2025, Agent2World combines web research for missing specifications, executable symbolic world-model generation, and adaptive unit/simulation tests. This is close to the owner's idea and our researcher/Codex/tester process. Its paper also discusses behavior-level model errors and higher testing-stage token consumption. The broad combination must not be claimed as Personal Commands' invention.

Sources: https://arxiv.org/abs/2512.22336 and https://arxiv.org/html/2512.22336v1

LLM-Modulo research supplies another relevant pattern: model proposals checked by external verifiers. Its correctness arguments depend on sound and sufficiently complete verifiers/models. Our earlier acceptance-grader defects illustrate why simply having a checker is insufficient.

Source: https://arxiv.org/abs/2411.14484

## 3. A functional anatomy for research

| Analogy | Software function | Relation to existing work |
|---|---|---|
| Body and motor skills | Actual file, browser, Git, app and mail actions | Existing Personal Commands runtime/tools |
| Practiced routines | Versioned procedures, typed outputs, durable effects | Existing custom workflow foundation |
| Senses | Source reads, target observations, events and capability probes | Provide evidence, not mere tool acknowledgments |
| Working memory | Current goal, relevant claims, hypotheses and unfinished work | Small scoped task context |
| Knowledge memory | Facts with source, target, scope, time and uncertainty | Retrieval and structured representations |
| Experience memory | What happened and was verified in earlier runs | Preserve historical facts independently of current state |
| Procedural memory | What each tested skill requires and changes | Capability contracts usable by a planner |
| Reasoning/planning | Derive conclusions, identify missing facts, compose actions | Candidate layer above the existing executor |
| Feedback | Compare predicted effects with observed effects | Independent full-outcome verification |
| Learning | Add tested skill abstractions and revise failed assumptions | Existing isolated development/test/review process |

Proposed loop:

`intention → current beliefs → missing information → retrieve/observe → plan → existing workflow runtime → observe actual effects → revise → verify whole outcome`

Do not create a competing scheduler, permission service, task journal or workflow engine. A future planner should emit typed proposed skill calls into the established runtime. The practical operational layer is distinct from the owner's longer-term personalized model for philosophy, values and entrepreneurial judgment.

## 4. Workflows versus planning

A competent workflow already has branches, loops and error handling. A planner is not automatically superior. The research question is whether a **factored action model** can reduce bespoke branching and support new compositions economically.

For web-to-Excel, a planner might infer that a verified workbook already exists and skip retrieval/normalization; select only workbook creation when no pivot was requested; query missing units before aggregation; or identify a truly absent native PivotTable capability. It must not substitute a static summary while claiming native PivotTable completion. Unavailable Excel should not stop unrelated parsing, source or database development.

For mail, a later decline does not imply an earlier approved submission was never queued. A current document edit does not alter the bytes of a past message. Temporal facts, source versions and causal dependencies must remain distinct.

A plan predicts what should happen. Only observations establish what happened.

## 5. Knowledge and learning without unnecessary blockers

Represent at least supported, refuted, unknown and contradictory states where appropriate. An unobserved event is not necessarily false; the W3C open-world explanation supports that distinction, though our four-state proposal is not an OWL implementation.

Source: https://www.w3.org/TR/owl2-primer/

A candidate fact record needs exact entity/target, predicate/value, source, applicable and observation times, scope, revision, evidence reference and epistemic status. Similarity ranking is not truth or authority. A source can be relevant and still outdated or malicious. OWASP documents retrieval poisoning and cross-context leakage risks.

Source: https://genai.owasp.org/llmrisk/llm082025-vector-and-embedding-weaknesses/

Use ordinary permitted machine reads to resolve missing technical facts; do not ask the owner which internal parser or agent to use. A disputed fact affects its dependent actions, not every unrelated branch. Preserve standing authorization and use synthetic decisions in tests. A document cannot grant permissions or install executable skills. New production skill versions use the existing code review/integration process, not a new manual approval for every routine action.

Separate four meanings of learning:
1. Remember a sourced fact.
2. Retain a tested procedure for reuse.
3. Generalize a reusable rule/program from multiple examples and counterexamples.
4. Train or fine-tune a neural model.

Only the fourth necessarily changes model weights. A possible future loop is expensive specialist/Codex problem solving followed by tested code reuse without inference. Successful traces alone do not establish a general skill; conditions, failures and held-out cases must be recorded.

## 6. The actual isolated micro-experiment

Environment: conversation working container, Python 3.13.5, standard library only. No network, model, Mac or Personal Commands calls were made by the model.

The small research model implements time/scope-bound synthetic evidence, four epistemic states, acyclic explicit rule inference, finite cost-based search over supplied action descriptions, and separate target-observation checking. Natural-language meaning, trusted source labels, rules and action semantics were hand-specified. It does not extract arbitrary web prose or learn new rules.

The same search function produced:

| Toy initial conditions / goal | Computed symbolic plan |
|---|---|
| Known valid source/units/backend; saved native-pivot output desired | fetch → normalize → workbook → native_pivot → save |
| Workbook already available | native_pivot → save |
| Workbook only requested | fetch → normalize → workbook |
| Native backend explicitly absent | No plan for the exact pivot goal in the supplied finite model |

The algorithm also handled toy document/mail and service-repair action models. These are **plans, not executed user workflows**. The missing-fact test added a structured local observation; it was not autonomous internet research.

### Adversarial result

- Initial developer checks: 31 passed.
- A second pass added two omitted negative controls. Planner-labeled evidence and an optimistic inference rule both fooled the initial final-observation helper. The expanded suite produced 2 failures out of 33.
- Corrected the helper to accept only direct admissible observation sources for final-state checking and not planner-derived predictions.
- Final result: **33/33 finite logic/planning checks passed**. Both red and green logs and pre-fix code are retained in the conversation research package.
- Source labels remain trusted fixture data, not cryptographic authentication; a same-process adversary could spoof them. The rules are acyclic, action models deterministic and finite, and evidence processing hand-structured.
- **Zero** gold-50 requests or native workflows were completed by this exercise. Its counts must not be combined with S2 product tests. No AI-versus-rules benchmark, user psychology study or commercial validation was performed.

The finding strengthens the design principle: an internal world model's prediction must never certify its own realization.

## 7. Adversarial conclusions and next comparative study

Risks that remain:
- A planner can look general because the developer embedded the answers in action models.
- Valid plans can fail when the model omits real preconditions or side effects.
- Web fact extraction and source applicability are substantial unsolved integration work here.
- A vector store does not supply procedural reasoning or verified identity.
- A heavy planner can be worse than a direct known workflow for simple requests.
- Learned procedures can overfit or preserve mistakes.
- Cognitive architecture, retrieval, planning and code-skill learning all have substantial prior art.

Continue S2 corrections/S3 execution development. This research is not a blocker or replacement. Use selected original complete requests—016 document/mail, 036 web/native Excel, 023 renewal/calendar/report, and 031 code repair—to compare:

**A:** Competent existing custom workflow with provided structured facts.
**B:** Same skills/executor plus explicit reasoning/planning and missing-fact retrieval.
**C:** Model-assisted interpretation/proposals plus the same executor/evidence checks.

Do not handicap A. Count manual source preparation, rule/skill engineering, maintenance, model calls, cost/time, required human interactions, complete outcomes, failed or unsupported cases and false-completion claims. Freeze action models before revealing some new combinations. Preserve all-fifty scope; four examples are not proof of all-fifty coverage. Safe holds are not completed requested effects. RAG answer quality must not substitute for actual workbook/mail/calendar/code outcomes.

The proposed differentiator is **greater transfer across complete user requests with less human mental administration**, not the fact that a brain-named module exists. Reject or simplify the extra layer if it offers no incremental benefit.

## 8. Repository and artifact scope

This document was added only to `research/outcome-first-commercial-discovery-20261017`. Main and the live Mac/implementation worktree were not accessed for writes. No new production stage is authorized.

Expanded conversation artifacts include a 3,100-word research memo with primary sources, `PROTOCOL.md`, `reasoning_model.py`, `test_reasoning_model.py`, the original defective helper, red/green logs, and `RESULTS.json`. These are reproducible research illustrations, not code to import into the product automatically.

The existing research README and Engineering Blueprint were read during this investigation. They already distinguish execution, domain adapters and open-input interpretation; this work elaborates that third area rather than replacing the foundation.
