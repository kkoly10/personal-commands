# Personal Commands — Grand Vision

**Owner direction recorded and simplified November 28, 2026. Status: adopted product direction and development plan; implementation and commercial qualification remain incomplete.**

Personal Commands will become a reliable, publicly available computer-execution platform and the shared execution foundation for **Kocre IT's human-supervised AI MSP**. Kocre's AI Technician will use it to turn tickets and telemetry into verified work. The local AI work supplies qualified inference options for that technician and other clients; the endpoint runtime remains useful and reliable without an LLM.

This document is the canonical Personal Commands synthesis of the November 28 architecture, reliability, commercial and local-AI discussions. Read the [short-term development order](SHORT-TERM-DEVELOPMENT-ORDER.md) for execution priorities and the [dated evidence and handoff](GRAND-VISION-HANDOFF-2026-11-28.md) for what was actually observed. The existing [MSP primary vision](AI-NATIVE-MSP-PRIMARY-VISION.md) remains the concise definition of the service loop. [Kocre's primary vision](https://github.com/kkoly10/IT-Support-E-commerce/blob/main/docs/AI-NATIVE-MSP-PRIMARY-VISION.md) controls its application and service architecture.

## 1. One platform, two commercial uses

| Product or capability | Intended customer outcome | Relationship to the shared platform |
| --- | --- | --- |
| Personal Commands | A person or organization can reliably operate its enrolled computers through direct controls, supported AI clients and deterministic automation. | Owns endpoint identity, native tools, authenticated routing, execution integrity, result evidence, lifecycle and updates. |
| Kocre IT AI MSP | A ticket or monitoring event can receive diagnosis, remediation, verification and useful service records under human supervision. | Uses Personal Commands as its execution foundation and adds service context, orchestration, runbooks, customer workflows and operations. |
| Local AI capabilities | Appropriate tasks can use qualified inference near the data or on controlled infrastructure. | Optional model backends behind the same interfaces; do not create a separate execution authority or incompatible tool system. |

Personal Commands must support customers outside Kocre as well as Kocre-managed endpoints. Share the runtime and execution contracts; keep product branding, tenant enrollment, purchased service entitlements and application experience explicit. Do not require a Personal Commands customer to buy the MSP, and do not require an MSP customer to install ChatGPT.

**Current audience:** the owner's development/test fleet. No existing customer fleet was established by this investigation. Public availability is a real product destination, not a claim that onboarding, licensing, fleet operations or support are ready today.

Preserve the historical roadmap invariants: `personalFirst` means the owner's useful direct workflow remains intact; `aiOptional` means the execution platform works without AI; `commercialDeferred` records unqualified commercial release, not cancellation of the public-product destination. This vision changes development priority explicitly without erasing original requirements or closing their defects.

## 2. The full operating loop

The single intended MSP operating mode is:

> **Ticket or telemetry event → verified organization, device/workload and service context → AI diagnosis → deterministic runbook or bounded tools → Personal Commands action → independent verification → ticket/activity/customer evidence → human supervision or escalation.**

Routine work must be able to start from an event without the owner opening a chat. Human supervision remains permanent: people handle exceptions, novel situations, service decisions, takeover and cases that require human authentication or judgment. Development milestones qualify components of this one target mode; they do not create permanent “advice-only,” “one-click” and “autonomous” architecture tiers.

```mermaid
flowchart TD
    Events["Tickets and telemetry"] --> Technician["Kocre AI Technician"]
    Atlas["Atlas and service portal"] --> Events
    Technician <--> Models["Selected model backend"]
    Models --> Local["Controlled local inference"]
    Models --> Hosted["Hosted model providers"]
    Technician --> PC["Personal Commands"]
    Clients["Human controls and other AI clients"] --> PC
    PC --> Endpoint["Enrolled endpoint tools"]
    Endpoint --> Verify["Independent verification"]
    Verify --> Technician
    Technician --> Records["Ticket evidence and escalation"]
    Records --> Human["Human supervisor and takeover"]
    Human --> PC
```

This is the target relationship between components, not a diagram of a fully deployed service. Start with one qualified model backend; local and hosted inference are alternatives, and automatic model routing is deferred. Provider/cloud actions also need exact workload identity, receipts and independent verification through their appropriate integrations.

## 3. Responsibilities and the meaning of “agent”

| Component | Responsibility | Boundary |
| --- | --- | --- |
| Kocre AI Technician | Bind events to verified service context; gather evidence; diagnose; select runbooks; coordinate tools; verify; record or escalate. | A persistent backend worker, not a browser tab or a technician's personal laptop. |
| Personal Commands service | Authenticate principals and devices; route exact requests; carry telemetry, status and receipts; support enrollment and fleet lifecycle. | Relay and identity infrastructure; does not invent a second per-command authorization matrix over verified owner Full Control. |
| Native endpoint agent | Apply current owner/tenant authority and native OS controls; execute tools; maintain lifecycle, journal and result delivery; expose truthful health. | Connectivity, startup, Stop/privacy and recovery cannot depend on LLM availability. |
| Model runtime/adapter | Run one qualified backend through a thin interface. Add backend selection only when measured quality, data constraints or operating cost justify it. | Model text proposes work; it cannot grant ownership, scope, credentials or OS privilege. |
| Atlas | Customer-facing intake, explanations and access to permitted service information. | No unrestricted endpoint authority merely because a customer can chat with it. |
| Mesh | Interactive remote KVM and human takeover. | Preserve one deliberate ownership/session model and existing owner controls. |
| Tactical RMM | Possible temporary monitoring, inventory, patch and alert bridge. | Avoid duplicate Mesh ownership and a second permanent orchestration brain. |
| ChatGPT, Codex and other development clients | Build, operate and qualify the system through supported interfaces. | They are clients of the product, not a required customer-production dependency. |

“Agent” can mean four different things: **native endpoint software**, **a model-serving process**, **a logical AI Technician role**, or **a development session/worktree**. Always name which one. An Ollama process, a benchmark folder or another worktree is not evidence of an autonomous technician or a currently active development session.

Logical technician roles may include triage, diagnosis, planning, critique, execution coordination, verification and documentation. These roles need clear inputs and outputs; they do not require seven separate models or seven always-running services. Start with the smallest implementation that preserves the complete loop and its evidence. Give each remediation condition one execution owner: an AI workflow, local agent and scheduled automation must not independently apply the same fix. Other components may supply observations or explanations without becoming another execution owner.

## 4. Reliability is part of the product

The November 28 investigation showed why capable native tools are insufficient when a shared cloud entry point fails, recovery access is not qualified, or endpoint lifecycle differs across devices. The [handoff](GRAND-VISION-HANDOFF-2026-11-28.md) records the HTTP 402 incident, later Windows recovery, SSH limitations and the remaining home-desktop fleet-adoption gap. Those are dated observations, not permanent device-health claims.

The reliability initiative is **PC-REL-001**. It must provide:

- A qualified native startup, supervisor, worker, update, rollback and recovery path on supported platforms.
- Stable operation identity and durable execution/result records across disconnects, process restarts and endpoint reboots.
- Truthful distinctions between not started, running, completed, failed and outcome unknown; receipt delivery and postcondition verification are separate facts.
- Qualified recovery using existing routes whose critical dependencies and authenticated access are understood. Automatic alternate-provider transport is a conditional later capability, not an initial launch prerequisite.
- Readiness that separates service liveness, dependencies, endpoint reachability, tool availability and actual execution acceptance.
- Source-bound fleet releases with explicit per-device installed readback, safe busy-device deferral and offline catch-up.
- Incident visibility and support procedures that identify the failing layer without requiring the failed primary route to diagnose itself.

### Operation identity and outcomes

Use one **workflow ID** for a ticket/runbook and a distinct stable **operation ID** for each tool action. Retries of that same action keep the ID and immutable request fingerprint. Changed arguments or a different target are a different operation, not a disguised retry. Bind the fingerprint to the authenticated principal, organization/tenant, exact device/workload, tool and canonical arguments, with the applicable authorization/session context.

Audit and extend existing Personal Commands journals and receipts before introducing replacement storage. The target is a durable local intent/execution record, a durable result outbox, acknowledgments and reconciliation. A database transaction cannot atomically include every arbitrary OS or third-party effect: a crash after an effect but before its receipt can leave a genuinely unknown outcome.

Therefore, broker delivery guarantees do not prove exactly-once effects. Use domain idempotency where supported and independent readback where possible. Reconcile an uncertain mutation before another effect; do not fail over and re-run it just because a response was lost. State expiry, retention, disk pressure, storage corruption, cancellation, conflicting operations and session replacement need defined behavior where relevant. Test the affected contract and consequential failures; do not build a universal fault matrix for every small change.

### Authority across every route

Verified owner Full Control remains standing task authorization for ordinary work. Preserve the common Full/Restricted semantics; do not add routine local-only or per-command approval ceremonies. Commercial tenancy adds authenticated organization/device/service binding, not a reason to weaken an existing owner's control or pretend that a model supplies consent.

Current owner revocation, Stop, Private Human, native OS permissions, provider MFA/CAPTCHA, credential protection and protected update/state boundaries remain authoritative. Local model inference, Mesh, SSH, a second broker and recovery tooling cannot bypass them. A policy denial must not be relabeled a transport outage.

If automatic alternate transport is later introduced, its design must resolve authorization freshness when the primary control service is unavailable. Define bounded credential validity, revocation propagation, trust/session epochs, device-local controls and what cannot proceed without fresh authority. Do not claim both indefinite disconnected execution and immediate centrally initiated revocation without an explicit, tested mechanism.

## 5. Commercial infrastructure direction and unresolved choices

The current implementation uses a Vercel-hosted connection service and Supabase-backed coordination. Keep and qualify the existing stack for the next useful workflow. Persistent endpoint transport and long-running technician jobs may later need different hosting; a measured requirement must drive that change. The options below preserve earlier research without turning every option into near-term work. **No new provider was provisioned or qualified by the planning work.**

| Area | Current default or deferred option | Trigger or remaining decision |
| --- | --- | --- |
| Persistent command transport | Keep the current path. MQTT 5, AWS IoT Core and EMQX remain deferred options. | Evaluate when observed outages, network requirements, service commitments or measured cost/capacity justify migration. No automatic multi-provider requirement for the first offering. |
| Compatibility and recovery | Qualify existing authenticated command, Mesh and appropriate SSH recovery routes. | Prove exact-target access and supported recovery. Add another protocol only for an actual network or availability gap; preserve replay authority. |
| Portal | Vercel can remain appropriate for web experience. | Portal availability must not be the only route to every execution/recovery function. |
| Technician/event workers | Portable long-running workers; DigitalOcean is the existing preferred hosting direction in Kocre's vision. | Capacity, process supervision, queue ownership, persistence, secrets and disaster recovery. |
| Tenant/service state | PostgreSQL/Supabase remains a candidate and existing foundation. | Independent dependency and recovery design; a shared unavailable database can defeat two otherwise healthy brokers. |
| Local durability | Reuse existing journals and receipts; fix a demonstrated gap. SQLite is an option, not an assigned migration. | Show which required persistence or recovery behavior existing mechanisms cannot provide before replacing storage. |
| Large artifacts and media | HTTPS/object storage/CDN for files and signed updates; purpose-built media/KVM transport. | Retention, egress, privacy and capacity; do not route bulk video through the command broker. |
| Internal event fabric | Consider NATS/JetStream only when backend needs justify it. | Defer extra infrastructure until a measured requirement exists. |

Before claiming automatic provider independence, review **ingress, DNS, authentication, enrollment, certificates, tenant state, job state, release signing, result storage and billing/account failure domains**. Two brokers behind the same unavailable API or credential issuer are not independent recovery. A self-hosted secondary also introduces patching, backup, monitoring and on-call work; it is not free just because software license cost is zero.

Desktop Commander is a useful comparative design and an existing operator route. Its public documentation, separate local-agent code and observed successful Mac access help identify failure domains. Its remote repository contains documentation/manifests, while the hosted service is proprietary; its hosted dependencies and unqualified installed recovery behavior prevent treating it as an availability guarantee. See the [product-development research](PRODUCT-DEVELOPMENT-LESSONS-2026-11-28.md). Keep the product's execution contract portable across providers.

## 6. Where the local AI work fits

The **PC-AI-001** initiative turns the existing Windows experiments into reproducible model qualification and a common technician adapter. It is not a claim that the autonomous service is installed.

The investigation found historical harnesses on both Windows computers, a Qwen 4B llama.cpp CUDA experiment that coordinated **two real read-only Personal Commands calls**, and a separate **12/12 synthetic tool-selection** result. Other configurations had tool-selection failures, HTTP 500 responses, timeouts or semantic review still pending. At the later snapshot neither Ollama server had a loaded model; the desktop's current model inventory was empty despite historical successful downloads. See the handoff for exact paths and limits.

The next step is one reproducible useful configuration: version the relevant harness, preserve its evidence, pin its backend/model settings and verify actual task outcomes. Requalify a promising existing configuration rather than rerunning every historical download. Use the first real workflow and observed failures to select checks for tool use, targeting, evidence, verification and practical resource needs. A successful model download or fluent answer does not establish qualification.

The current development assistant can provide qualitative comparison now. A repeatable frontier API baseline is optional when it answers a concrete quality, cost or fallback question. Neither a second backend nor a model router is a prerequisite. Compare equivalent disclosed tasks and actual outcomes; do not treat agreement with a frontier model as ground truth. The [development order](SHORT-TERM-DEVELOPMENT-ORDER.md#frontier-model-comparison-without-another-platform) defines the small manual-first approach.

Use model-independent typed tools and normalized results. Models may change without changing device authority or operation identity. Model critics can provide an additional check but cannot replace deterministic identity, scope, policy, replay protection or independent outcome verification.

Inference can run in three places:

1. **Kocre-controlled hosting** for routine service work when measured economics and quality justify it.
2. **Hosted model APIs** for complex tasks, fallback or capabilities the qualified local models lack, within customer data and service constraints.
3. **Optional customer-local inference** where hardware, privacy, latency, licensing and support justify it.

The default endpoint package should remain lightweight. Do not require every customer computer to run a large model, and do not make Komlan's personal computers permanent production dependencies. The approximately 8 GB laptop and 16 GB/6 GB VRAM desktop are useful development resources; they do not establish production serving capacity.

Model output, retrieved logs, tickets and customer attachments are untrusted inputs. Tool schema validation, target binding, bounded orchestration, data minimization, output limits and independent verification live outside the model. Record model/backend versions in evidence so regressions and cost changes can be investigated.

## 7. Commercial economics and release evidence

Keep **connectivity cost**, **AI/service cost**, **engineering investment** and **customer pricing** separate. The earlier numbers were conditional planning allowances, not actual billing or provider quotes:

| Historical planning number, discussed November 28 | What it covered | What it did not establish |
| --- | --- | --- |
| About $30–40/month incremental | Small owner-fleet reliability infrastructure allowance. | A complete MSP, GPU serving, model API spend or support labor. |
| About $75–95/month total small development setup | Illustrative combination of portal/database and reliability services. | Current subscriptions, taxes, measured usage, capacity or a procurement commitment. |
| About $150–250 at 100 devices; $200–500 at 1,000; $750–2,000+ at 10,000 | Earlier coarse infrastructure envelopes. | Load-qualified operating budgets; AI, media/browser workloads, support and labor were excluded. |

Reprice all providers and signing requirements from primary sources before a purchasing decision. Do not convert these dated figures into a promise. Reliability still requires billing alerts, ownership of service accounts, recoverable credentials, backups and operational coverage.

Measure **cost per successfully resolved ticket**: infrastructure allocation + inference + retrieval/verification + retries + partner charges + human escalation/support. Track resolution quality and recurrence alongside cost; cheap incorrect answers can be more expensive than a stronger model. Public Personal Commands pricing and Kocre's service catalog are separate decisions.

Earlier candidate targets were **99.9% control-plane availability over a defined 30-day window**, qualified alternate-route recovery within **30 seconds**, and worker recovery within **15 seconds** in explicitly defined eligible scenarios. These remain deferred planning candidates, not achieved metrics, customer SLAs or mandatory initial release gates. Adopt a target only when the offered service and measured operating need justify it. Define the measurement location, denominator and exclusions first. Distinguish platform outage from an offline/asleep/unreachable endpoint; report both instead of hiding either. Zero duplicate effects and zero cross-tenant access are requirements in the defined qualification suite, not universal proofs.

Public release needs evidence for tenant isolation, enrollment/revocation, signing and updates, restart/recovery, applicable load and mixed-version behavior, incident operations, usable customer onboarding, licensing/data handling, and sustainable support. Qualify the actual offered scope; hypothetical 1,000-device load or an unused second provider is not automatically a launch gate. Personal Commands can reach its own public release when those product gates pass; it does not depend on completion of Kocre's AI Technician. Kocre MSP release additionally requires the verified service loop and service operations. A source merge, cloud deployment, release publication, endpoint installation and endpoint acceptance are five different records.

## 8. Development priority and ownership

The controlling short-term order is three useful outcomes:

1. Make the current owner setup dependable: finish the actual lifecycle/adoption repair, qualify existing recovery, and repair only demonstrated execution/result gaps.
2. Complete one real AI Technician job using existing organization/ticket records, one qualified model backend, Personal Commands and independent verification/writeback.
3. Qualify the first offered commercial scope, with distinct Personal Commands and MSP release evidence.

Independent AI/backend work can proceed with a qualified target while fleet rollout obligations remain explicitly pending. Reuse existing journals, Mesh and native recovery. Defer automatic multi-provider failover, storage migrations, mandatory second-model support and speculative scale infrastructure until a measured need justifies them. The owner-fleet signed-release/readback obligation remains intact; a useful first workflow does not falsely close fleet qualification.

Use the full ADP with proportional effort. Each extra abstraction or test must resolve a concrete requirement, changed behavior or consequential failure. Stop optional expansion when the agreed outcome, relevant regressions and applicable release gates pass. Research lessons are recorded in [Product Development Lessons](PRODUCT-DEVELOPMENT-LESSONS-2026-11-28.md).

Personal Commands owns execution, endpoint lifecycle, transport and shared tool contracts. Kocre owns ticket/event orchestration, service context, customer records and technician operations. Put the experimental model harness under version control and decide its durable repository placement based on those responsibilities; do not silently scatter another untracked copy across desktops.

The [development order](SHORT-TERM-DEVELOPMENT-ORDER.md) defines milestone IDs, prerequisites, evidence and the exact next task. Follow the owner's ADP: **Understand → Challenge → Research → Challenge → Plan → Challenge → Implement → Challenge → Test → Challenge → Correct → Retest → Release review.** Keep the evidence, challenge conclusions and next action in the repository so a new agent can continue without chat history.
