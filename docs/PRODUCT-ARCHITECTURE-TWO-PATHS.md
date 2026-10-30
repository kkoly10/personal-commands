# Personal Commands — One Shared Core, Two Independent Product Paths

**Owner-approved product-direction clarification — October 30, 2026.**

This document defines product scope and decision ownership. It does not declare new functionality implemented, replace installed permissions, change execution gates, reprioritize concurrent work, or authorize a deployment.

## The principle

Personal Commands is a **model-independent computer-control and execution foundation** used by two independently valuable products:

1. **Personal Commands Personal:** a downloadable computer assistant and remote-control product for individuals, developers and other operators. It offers direct computer control, deterministic workflows and, where hardware supports it, built-in local open-weight AI reasoning without requiring a ChatGPT, Claude or paid inference subscription.
2. **Kocre IT:** a human-supervised, AI-native managed service provider (MSP) that reuses the Personal Commands endpoint/control-plane technology to serve multiple customers. The MSP AI Technician runs centrally, not as a mandatory local LLM on customer computers.

The products share core technology **but not customer accounts, permissions, commercial entitlements, private data, UI, or product roadmaps**. Neither product is merely a feature or a tier of the other.

## Shared Personal Commands Core

Reuse the same reviewed, model-agnostic substrate:

- Windows/macOS endpoint inspection, native computer operations, files, terminal, browser/UI control and supported maintenance;
- authenticated device identity, exact-target routing, remote sessions, manual/AI takeover and recovery;
- typed tool and runbook contracts, durable tasks, receipts, bounded retries and independent outcome verification;
- existing authorization, local privacy and stop behavior appropriate to the deployment;
- optional model-provider interface: scoped observations in, proposed plans/tool requests out, **no independent privileged execution path**.

Manual remote control and explicitly supported deterministic workflows must work without any model or AI account. Local or external AI can request capabilities through the ordinary execution runtime. A model cannot substitute its confidence for an observed result or rewrite actual permissions. Do not create a new privileged endpoint process per model or per product.

## Product path A — Personal Commands Personal

**For:** an authorized owner/operator of one or more computers.

**Promise:** install Personal Commands and perform useful remote or local computer work directly, or through natural language, without first buying a Claude/OpenAI subscription.

Three user options:

- **Manual/no AI:** remote screen, files, terminal, direct actions and supported deterministic routines.
- **Built-in AI:** a downloadable appropriately licensed open-weight model with a local inference runner, on sufficiently capable hardware, and a replaceable model adapter. No compulsory external AI key or subscription.
- **Optional connected AI:** user-chosen external AI clients or APIs with their own terms, pricing and explicit context-sharing controls.

The local model's real-world competence, download size, response speed, hardware requirements and tool accuracy must be benchmarked. Do **not** promise a small model performs as well as frontier Claude/OpenAI systems, runs acceptably on every computer or makes internet remote/relay infrastructure free. Manual/explicit automation remains useful on devices unsuitable for LLM inference.

The standalone installer, onboarding, account system, privacy experience, remote desktop, model acquisition/management and pricing are **Personal product concerns**. Their launch is governed by [the Personal commercialization plan](../COMMERCIALIZATION_PLAN.md) and its evidence gates—not Kocre customer activation.

## Product path B — Kocre IT AI-native MSP

**For:** small businesses and other customers buying explicitly defined managed IT services.

**Promise:** a ticket or monitoring event triggers an AI Technician that binds the correct customer, service entitlement and device; obtains current evidence; diagnoses and chooses a runbook/tool; executes supported work through Personal Commands; independently verifies actual remediation; updates the ticket/customer; and brings in a human when needed.

Deployment boundary:

- **Kocre Portal / Atlas AI:** customer interaction, requests, ticket visibility and explanations; Atlas is not the privileged endpoint executor.
- **Kocre AI Technician:** centrally operated, event-driven backend intelligence and orchestration, with replaceable cloud or Kocre-hosted models.
- **Personal Commands broker and Kocre-branded endpoints:** verified tenant/device dispatch, native actions, telemetry, receipts and outcome checks.
- **Mesh:** technician interactive takeover; **Tactical RMM:** a qualified temporary monitoring/patching bridge, not the permanent decision-maker.
- **Human technician:** supervision, customer relationships, exception handling and consequential decisions.

**Customers do not need ChatGPT, Claude or a local model installed.** Kocre owns the service's inference and operating economics. Its [MSP architecture is controlled in the Kocre IT repository](https://github.com/kkoly10/IT-Support-E-commerce/blob/main/docs/AI-NATIVE-MSP-PRIMARY-VISION.md), with a [Personal Commands-specific integration note](AI-NATIVE-MSP-PRIMARY-VISION.md). For Kocre, there is one intended *closed-loop* operating mode—not separate permanent advice-only and autonomous architectures. Incremental tests do not establish the loop is currently deployed.

## Responsibilities must remain separate

| Concern | Shared foundation | Personal path | Kocre MSP path |
| --- | --- | --- | --- |
| Intelligence | Provider-neutral model adapter, optional to core | Built-in local model when supported; optional connected model | Central AI Technician, no per-client model requirement |
| Action authority | Authenticated executable tool contracts and receipts | Exact owner-selected personal devices/sessions | Exact organization, device, role, and service-entitlement bindings |
| Work initiation | Commands, jobs, events, routines | Direct interaction and owned scheduled tasks | Tickets, telemetry alerts, service requests and planned maintenance |
| Completion | Independent evidence of requested state | Human-visible verified task result or uncertainty | Verified remediation and ticket/customer activity update |
| Product experience | Core SDK/agent and control semantics | Downloadable assistant / personal workspace | MSP portal, fleet console, service business and managed agent |
| Business | No compulsory model subscription at execution layer | Standalone pricing and distribution | Kocre's commercial contracts and managed service plans |

Owner-selected unrestricted personal Full Control is **not** permission to operate on another customer's computer. Do not pool personal/customer secrets or tenant context. Preserve current privacy, emergency stop, actual OS/provider authentication, target identity and session controls; product documentation is not a runtime authorization change.

## Research, priorities and evidence

The owner's separately researched personal decision model may eventually plug into the same provider-neutral reasoning interface. It is **not** a prerequisite for either product, nor a reason to write an untested symbolic brain or large RAG service before benchmarking existing open models.

Maintain two independent delivery questions:

- **Personal:** Does a nondeveloper or power user actually complete tasks with fewer interruptions, no mandatory AI subscription, reliable manual fallback and correct observed outcomes?
- **Kocre:** Does a real ticket/alert reach the correct entitled managed endpoint, produce verified remediation and a truthful customer update with appropriate technician supervision?

Practical sequencing: Kocre can acquire and serve its first customers through genuine supervised service while progressively closing one ticket-to-verification loop. Personal Commands Personal can separately validate its installer, remote-work experience and local reasoning on owned hardware. **Neither business must await completion of the other's product roadmap.**

## Authority, noninterference and adversarial review

- This document and the top of [README](../README.md) / [START_HERE_FOR_CODEX](../START_HERE_FOR_CODEX.md) define the two-path **product scope**.
- Kocre IT's primary vision defines **MSP-specific** behavior, customer service and the centralized AI Technician.
- Existing release/roadmap gates, current owner instructions, source evidence and native acceptance remain applicable to their respective work.
- This clarification does **not** alter ongoing signed-update PR #49, existing worktrees, release publishing, permissions, customer data, installations or deployment.
- Evaluate whether an added AI layer truly improves measured task correctness, interruptions, recovery and costs against the best simpler alternative. Do not confuse an agent's success message with verified target state.
- Verify no forced external AI subscription, accidental MSP tenancy in the consumer download, local-LLM mandate for client endpoints, or privilege/data sharing across products.

**Status:** Approved product direction and documentation only. No claim of implemented local intelligence, commercial onboarding, fully autonomous MSP remediation or live acceptance is implied.
