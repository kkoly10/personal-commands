# Personal Commands — Master Product Plan

## Current authority

**October 30 product scope:** [One core, two independent paths](docs/PRODUCT-ARCHITECTURE-TWO-PATHS.md): Personal Commands Personal and Kocre IT. The personal-first acceptance gates below do not defer the independent Kocre service/AI Technician architecture. Historical evidence and all existing execution requirements remain preserved.

**Personal-first; evidence-gated; AI optional.** Follow [current execution gates](docs/ROADMAP-REALIGNMENT-2026-10-15.md) and the [status ledger](docs/ROADMAP-STATUS.json), not chronological version headings as a to-do queue. Original requirements are retained in [traceability](docs/ROADMAP-TRACEABILITY.json) and the [complete prior master plan](docs/roadmap-history/2026-10-15/MASTER_PRODUCT_PLAN.md).

## North star

One local computer service supports human remote control, optional AI clients and deterministic automation. The personal agent must become useful enough for Komlan to choose it for real work before commercialization. Build neither one privileged daemon per plugin nor an AI dependency into ordinary email/download commands.

## Personal policy

Persistent owner-authenticated Full / Trusted Owner, no mandatory timeout, low approval friction. Routine work follows standing owner permission. Exceptional/high-impact changes may ask; catastrophic operations, secret disclosure and provider-owned human verification remain block/handoff cases. Private Human and stop override the profile. Broad host execution is not a security sandbox.

## Current release reality — refreshed October 16

The personal Mac agent is healthy under persistent Full Control. Latest installed source: 8327d31. Prior rollback source: 344d078. The existing ChatGPT plugin is version 1.0.1. The agent exposes 105 operational tools, but this ChatGPT tool catalog currently exposes 101 plus agent.capabilities.

Current evidence contains 104 tool calls: 98 positive responses, one Chrome-modal focus failure, one FaceTime-not-running precondition, and four client tool-discovery gaps. There are 71 distinct operational tools with at least one positive response. These metrics are preliminary and do not prove 95% real-world task success.

All owner-signing research branches are preserved but deferred. The read-only localhost HTTP tool is installed in the agent and passes local concurrency tests, but is still missing from ChatGPT callable discovery. Chrome crash-modal recovery worked in post-install testing; previous tab restoration and recurrence recovery remain unqualified.

See the command-quality master roadmap, live qualification matrix, and preserved branch inventory.

## Current execution priority

**NOW:** verify every command using real disposable work and independent postconditions; repair browser crash/reconnection and missing client bindings; qualify FS-0..FS-9. **NEXT:** at least 100 distinct real tasks, with supported-task success >=95% and accurate failure recovery. **DEFER:** new approval UX, signing experiments, native remote viewing, commercial controls. Keep already-installed safety intact without introducing fresh approval requirements for normal testing.

## Delivery order

| Gate | Focus |
| --- | --- |
| G0 | Evidence and source reconciliation |
| G1 | Personal privacy, owner control and safe Full activation |
| G2 | Original full-stack benchmark FS-0 through FS-9 |
| G3 | Safe concurrency and AI-independent personal workflows |
| G4 | Original personal remote experience and remaining integrations |
| G5 | Personal Assistant 1.0 qualification |
| G6 | Conditional commercialization |
| G7 | Deferred platform expansion |

## Preserved component/version targets

| Legacy target | Retained scope | Current placement |
| --- | --- | --- |
| v0.4 Whole-Mac agent | Files, Git, terminal, browser, apps, credentials, audit and recovery | Existing foundation; revalidate G1/G2 |
| v0.5 Human remote foundation | Continuous capture, display metadata, input, encrypted viewer, pairing, privacy and takeover | G4; safety pieces brought forward into G1/G3 |
| v0.6 Secure personal remote | Private network, iPhone cellular, reconnect, PWA, telemetry, file transfer | G4 |
| v0.7 Thin cloud | Device/account identity, presence, signaling, P2P, TURN and revocation | Personal fallback independently tracked; commercial control plane G6 |
| v0.8 Collaboration | Observe/control scopes, leases, takeover/handback, privacy barrier and active-controller indicator | Minimum G1/G3; complete experience G4 |
| v0.9 Productization | Signed installer/update, permission health, recovery, logs and devices | Personal recovery G1; broad onboarding G6 |
| v1.0 release | Human remote, optional AI, workflows, PWA, files/terminal, history and privacy | Requires personal qualification G5 before commercial priority |
| Later expansion | Windows, conditional native iOS/iPadOS, optional local AI and self-hosted/enterprise | G6/G7; not deleted |

AI-independent schedules/event triggers remain a real backlog item; two dispatcher templates do not complete the automation engine. No frame recording by default. No public remote-control rollout before local safety, no paid pilot before useful personal operation and external review, and no FileVault/OS-login bypass.

Run the [serial adversarial protocol](docs/SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md) after every meaningful change and update evidence and scope records before marking it done.

## Personal activation correction — October 16, 2026

The current personal Trusted Host profile is selected in a first-party **Personal Commands Control** window, not by Secure Enclave/Xcode enrollment. One local Full Control risk acknowledgement is enough until explicitly turned off, without weekly provisioning or repeated password prompts. Private Human, macOS TCC, emergency stop and action risk rules remain. Strong managed guarded containment is a separate later edition. Older owner-authenticated signing research is historical, not a user installation prerequisite. See [simple control](docs/SIMPLE-FULL-CONTROL-2026-10-16.md).
