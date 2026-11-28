# Personal Commands — AI-Native MSP Primary Technical Vision

This is the **primary MSP operating-loop direction** for Personal Commands. The [Grand Vision](GRAND-VISION.md) is the current synthesis covering the public platform, reliability, local AI and commercial architecture. Use the [short-term development order](SHORT-TERM-DEVELOPMENT-ORDER.md) for immediate dependencies and the [dated handoff](GRAND-VISION-HANDOFF-2026-11-28.md) for observed implementation state. This document's full closed-loop target remains intact.

Personal Commands is the endpoint and control-plane substrate for Kocre IT's human-supervised, AI-native MSP. Its original personal remote-computing purpose remains valuable and must keep working, but new architecture should converge on the Kocre AI Technician rather than treating ChatGPT or any other chat client as the permanent brain.

The commercial/system architecture is defined in Kocre IT's `docs/AI-NATIVE-MSP-PRIMARY-VISION.md`.

## Single target mode

There is one target runtime:

> **Event/ticket → Kocre AI Technician → exact tenant/device context → Personal Commands tools/runbook → action → independent verification → ticket/activity writeback → human supervision/escalation.**

Do not design separate long-term “advice-only,” “one-click,” and “autonomous” product stages. Components may be isolated during testing, but all core interfaces must support the final closed loop from the start.

The AI Technician must be capable of operating without the owner opening ChatGPT or manually issuing the first command. Human supervision remains first-class for escalation, takeover, exceptions and consequential decisions.

## Separation of responsibilities

- **Kocre AI Technician:** cloud reasoning/orchestration brain.
- **Personal Commands cloud:** authenticated routing, device identity, tool dispatch, telemetry and receipts.
- **Kocre/Personal Commands endpoint agent:** persistent eyes/hands on each managed computer.
- **Mesh:** interactive remote KVM/takeover.
- **Tactical RMM:** temporary commodity telemetry/patch/inventory bridge.
- **Atlas AI:** customer-facing Kocre copilot, not the privileged endpoint executor.
- **ChatGPT:** current operator/development client and proving ground, not production runtime.

## Endpoint requirement

Managed client computers should install a branded Kocre endpoint package based on Personal Commands. Clients do **not** need ChatGPT installed.

The endpoint must eventually support secure organization/device enrollment, persistent connectivity, telemetry, exact-device execution, verification, Mesh integration and lifecycle/update/recovery suitable for many independent customer environments.

## Core engineering priority

These are the retained capability gaps. Their immediate implementation order is governed by the linked short-term plan: use a short relevant target/source/recovery check and the existing safe operation contracts, then complete the first qualified AI workflow alongside independent fleet repairs. Automatic alternate transport remains conditional on a demonstrated need. New work should preferentially close these gaps:

1. Multi-tenant organization/site/user/device/workload identity.
2. Secure commercial endpoint enrollment and lifecycle.
3. Continuous normalized telemetry.
4. Event/alert ingestion.
5. Deterministic inspect → remediate → verify runbooks.
6. Ticket/event context binding.
7. AI Technician tool interface.
8. Independent result verification.
9. Human takeover/escalation.
10. Customer-visible activity evidence.
11. Partner incident/status ingestion.
12. Fleet reliability, reconnect, reboot, update and failure recovery.

Adding isolated commands is secondary unless the command closes a real gap in that operating loop.

## Reliability doctrine

Build one complete useful instance of the full closed loop. Preserve the target architecture while keeping implementation and testing proportional to the actual change. Reuse existing organization/ticket records, one model backend and supported tools; additional providers, model roles or infrastructure need demonstrated value. The [current development order](SHORT-TERM-DEVELOPMENT-ORDER.md) controls sequencing and stopping criteria.

Qualification must cover the applicable consequential failures below. Use focused existing cases and real workflow evidence; this list does not require every scenario to be rerun for an unrelated edit:

- wrong tenant/device selection;
- stale telemetry;
- duplicate/replayed jobs;
- partial execution;
- network loss;
- endpoint restart/reboot;
- cloud worker restart;
- conflicting operations;
- verification disagreement;
- service-entitlement mismatch;
- unsafe or low-confidence diagnosis;
- human takeover during active work;
- partner outage;
- false success reporting.

A command returning successfully is not proof of remediation. The final state must be independently observed.

## Success condition

Personal Commands reaches its MSP purpose when Kocre's AI Technician can receive a routine ticket or monitoring event, investigate and remediate the exact managed environment, independently verify the outcome, write back useful evidence, and involve a human only when the work actually requires supervision or escalation.
