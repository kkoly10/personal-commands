# Product Development Lessons — November 28, 2026

**Decision record:** apply the owner's request for simpler development and proportional testing to the [Grand Vision](GRAND-VISION.md) and [current development order](SHORT-TERM-DEVELOPMENT-ORDER.md). This research adds useful references, not another milestone chain.

Official product documentation establishes documented capabilities and design patterns. It does not reveal every company's internal testing effort or independently prove reliability, commercial results or suitability for our deployment. The project choices below are our inferences from those sources and the existing Personal Commands/Kocre work.

## 1. Public Personal Commands: deliver useful remote operation

**Remote Desktop Commander** connects supported AI clients to paired computers through a hosted MCP service using Streamable HTTP and OAuth. Its remote repository contains documentation/manifests; the hosted implementation is proprietary, with a separate open-source local server. [Official repository](https://github.com/desktop-commander/remote-desktop-commander).

**MeshCentral** explicitly supports embedding remote desktop or file-transfer features in another website while that website handles accounts and business processes. [Official embedding guide](https://docs.meshcentral.com/meshcentral/#embedding-meshcentral).

**Lesson selected for our product:** make the existing pair-device → select exact target → perform useful work → retrieve and verify result experience dependable. Keep using existing AI clients and Mesh where they already fit. Personal Commands can offer value without a new chat interface, proprietary model or completed MSP application. Verify our identity, authority and result integration rather than reimplementing remote display or terminal infrastructure.

**Recovery detail:** traditional SSH over a Tailscale network is distinct from Tailscale's built-in SSH server. The latter currently serves Linux and the macOS open-source CLI variant; a Windows SSH recovery design must use an appropriate Windows SSH server. Network reachability alone does not prove authentication or recovery. [Tailscale SSH documentation](https://tailscale.com/docs/features/tailscale-ssh). Our immediate task is to qualify the existing backup, not automatically deploy another broker.

## 2. Kocre AI MSP: complete a service workflow using existing records

**Atera Playbooks** use triggers, conditions and actions for support scenarios, including escalation. Its documentation explicitly warns that overlapping scheduled automation, auto-healing and AI playbooks can apply the same fix twice. [Official Playbooks guide](https://support.atera.com/hc/en-us/articles/24187197163036-AI-Center-Playbooks).

**Rewst Crates** package reusable automations containing workflows, triggers and often forms, with the relevant integrations configured first. [Official Crates documentation](https://docs.rewst.help/documentation/crates).

**Thread** adds an AI service desk to an existing PSA; its setup begins by connecting that PSA. [Official documentation](https://docs.getthread.com/).

**Lessons selected for our product:**

- Reuse the existing Kocre organization/ticket records and Personal Commands tools.
- Choose one useful runbook and demonstrate the complete ticket → action → independent verification → result/escalation loop.
- Give each remediation condition one execution owner. Kocre, a local agent and scheduled maintenance must not independently retry the same fix. Other components may contribute evidence or explain the result.
- Build a small maintained set of useful runbooks as demand appears. A workflow marketplace, replacement ticket platform, general workflow designer and many independently acting agents are deferred.

These lessons do not require buying Atera, Rewst or Thread. They show patterns to adapt using work already present in our repositories. Existing integrations still need our own task and authority verification.

## 3. Local AI: one useful model and an explicit tool loop

Ollama's documentation demonstrates a direct loop: provide tools, receive a proposed call, execute the application function, supply the result and continue. Its OpenAI-compatible API supports a subset of that API, not guaranteed interchangeability across every feature. [Tool calling](https://docs.ollama.com/capabilities/tool-calling); [compatibility](https://docs.ollama.com/api/openai-compatibility).

Anthropic's *Building effective agents* recommends simple implementations and adding complexity when warranted. It warns that frameworks can obscure underlying behavior. The article was published December 19, 2024 and now flags changes in the tooling landscape; its design principles are useful without adopting its historical framework examples. [Primary article](https://www.anthropic.com/research/building-effective-agents).

**Lesson selected for our product:** reproduce one promising existing local configuration, version the relevant harness and integrate the exact tools needed by the first technician job. Keep authorization, target identity, operation identity and outcome checks outside the model. Logical diagnosis, planning and verification roles can be functions in one worker. There is no immediate need for a multi-agent framework, automatic model router, another model download campaign or a separate comparison platform.

Compatibility is a possible implementation shortcut if a second backend becomes useful. Verify the specific request/tool-result features used by the workflow before assuming that changing a base URL makes two providers equivalent.

## 4. Evaluation: grow from real tasks and failures

Anthropic's January 9, 2026 evaluation article distinguishes an agent's transcript from the actual resulting environment state. It describes Claude Code's early use of dogfooding and narrow evaluations, including checks for over-engineering. OpenAI's current guidance likewise emphasizes scoped, task-specific evaluations and cases drawn from real operation. [Anthropic](https://www.anthropic.com/research/demystifying-evals-for-ai-agents); [OpenAI](https://developers.openai.com/api/docs/guides/evaluation-best-practices). These methodological lessons do not require adopting an evaluation service.

Rewst's troubleshooting documentation separates expression checks against recorded execution context from rerunning an actual workflow. This is a useful way to shorten diagnosis. [Official troubleshooting guide](https://docs.rewst.help/documentation/automations/workflows/troubleshoot-workflow-executions-and-task-results).

Google's SRE guidance describes partial deployment and evaluation before wider rollout, while cautioning against excessive investment in detailed test models. [Canarying releases](https://sre.google/workbook/canarying-releases/).

**Our application:**

- Use saved observations to check parsing, diagnosis and decision changes without repeatedly touching a real computer.
- Check actual effects when changing execution, recovery or the complete workflow; recorded output cannot establish live behavior.
- Keep focused regression cases for consequential failures we actually encounter.
- Qualify an appropriate initial device before the intended signed fleet delivery, then read back the intended installations. A successful first device is not a finished rollout.
- Keep exploratory experiments separate from permanent release gates.
- Stop optional expansion when the agreed outcome, relevant regressions and applicable gates pass. Additional checks need a concrete remaining risk.

The [development order](SHORT-TERM-DEVELOPMENT-ORDER.md#testing-proportional-to-the-change) gives the authoritative change-to-verification table. No fixed number of tests is the target. Existing useful coverage remains; identity, authorization, duplicate-effect handling and actual outcome verification retain their necessary checks.

## 5. Frontier comparison: useful now, controlled only when needed

The development assistant already helps review output, challenge a diagnosis and suggest an alternative approach. That is useful qualitative evidence, not a benchmark of an API deployment or an authority on what an unobserved local model actually did.

Start with one real technician task when its behavior raises a question. Save a sanitized packet containing the task, relevant observations, permitted tools and expected outcome. Ask for independent decisions before cross-review where practical. Compare the choice of target/action, use of evidence, handling of missing information, stopping/escalation and verification. The chat's surrounding instructions and history remain uncontrolled, so label the result exploratory.

If that exercise exposes a decision worth measuring—such as whether a frontier model improves resolution enough to justify its cost—add one optional API backend through the existing thin adapter. Record the actual available model identifier/version and settings; align task context, tools, starting environment, turn/retry budgets and outcome criteria. Distinguish model decision quality from the quality of the complete agent system.

Anthropic's February 5, 2026 study shows that runtime resource conditions can influence agent evaluation outcomes. [Infrastructure-noise research](https://www.anthropic.com/research/infrastructure-noise). Record relevant resource limits and separate model mistakes from transport errors, timeouts or exhausted memory.

Do not execute the same production-changing action twice merely to compare models. Use saved observations for decision comparison or resettable equivalent environments for live execution. Judge success through independently observed outcomes and human review where needed; agreement between two models is not ground truth. A few diagnostic cases do not establish a reliability percentage.

## 6. Changes adopted and deliberate stopping point

| Area | Adopted now | Reopen when |
| --- | --- | --- |
| Development order | Three useful outcomes; short relevant preflight; independent work can proceed in parallel. | New evidence changes a real dependency. |
| Recovery and transport | Qualify existing routes and repair demonstrated lifecycle/result gaps. | Measured limitations or the offered availability commitment justify another provider/protocol. |
| AI Technician | One full workflow, existing records/tools and one qualified model. | A real second task or backend needs an additional capability. |
| Testing | Relevant existing checks, focused consequential failures and actual effect verification. | A change, observed failure or release commitment creates additional risk. |
| Frontier model | Qualitative comparison with the development assistant when useful. | A repeated quality/cost question warrants a controlled API comparison. |

SCOPE-084 records this planning correction. The historical evidence and original requirements remain intact. This documentation change does not implement a runtime repair, install a fleet release, run a new model benchmark, buy a provider or close commercial qualification. Continue with the concrete next action in the current plan.
