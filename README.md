# Personal Commands

> **Grand Vision and current development order (November 28):** [Grand Vision](docs/GRAND-VISION.md) · [short-term milestones and next task](docs/SHORT-TERM-DEVELOPMENT-ORDER.md) · [evidence and agent handoff](docs/GRAND-VISION-HANDOFF-2026-11-28.md). Personal Commands is the intended public execution platform and the foundation for Kocre's AI MSP; local AI supplies optional, qualified inference. The immediate outcomes are dependable owner operation, one complete AI Technician job, and a qualified first commercial offering. Independent AI/backend work can proceed with a qualified target while remaining fleet work is tracked. These documents preserve historical evidence without claiming the future system is already deployed.

> **Primary technical vision:** [AI-Native MSP Primary Technical Vision](docs/AI-NATIVE-MSP-PRIMARY-VISION.md). This supersedes older product-direction assumptions when they conflict, while preserving their evidence and verified requirements.

## Development status — owner confirmed October 26, 2026

**Personal Commands has no customers.** This is an owner-operated development and testing project. The enrolled computers and cloud development worker are test/development resources, not an existing customer fleet. Do not describe hypothetical customer disruption as an existing constraint or postpone authorized experiments on that basis. Preserve the owner's actual work, credentials, device permissions and recovery paths.

The immediate update goal is **one approved release for all eligible agents on the owner's account**, with non-interrupting receipt/staging and locally coordinated activation. Prototype and test busy agents, connection continuity, competing work, failure and recovery before enabling automatic rollout. Distribution to unrelated accounts is a later phase, not part of the current test audience. A source commit, prototype pass or published offer is not proof an installed agent has updated.

See [account-update architecture and prototype](docs/ACCOUNT-UPDATES-PROTOTYPE-2026-10-26.md).

A personal-first workspace for **Mac and Windows, direct human control, optional AI clients and deterministic automation**.

## Core operating contract: Full Control means full task authority

**Product invariant — no invented software blockers.** When the owner has deliberately enabled and the device has verified **Full Control**, Personal Commands treats that as standing authorization for the owner's delegated work, including ordinary desktop commands and administrator-level operations. The agent must be able to complete real work, not just receive a tool success response. A task must not be refused merely because it is labeled `admin`, `privileged`, `destructive`, `production`, `network`, `driver`, `application removal`, `system configuration`, or uses a previously unlisted executable. No new per-command, per-category, per-device, cloud-side, or ChatGPT-invented approval layer may be inserted on top of verified Full Control. Enforce this in the **shared core**, not through a growing list of one-off exceptions.

**Mac and Windows are executors; the cloud is only a relay.** Cloud connection services authenticate and route requests to the explicitly selected computer, carry results and preserve exact-device identity and replay protection. They do not create a second task-authorization policy and do not grant operating-system privileges. The selected device applies the same central Full/Restricted semantics to process, shell, files, applications, Git, browser/UI, maintenance, and administrator operations. New device implementations and tools must obey this invariant from day one.

**Administrator work is a first-class supported capability.** On Windows, this includes legitimate driver install/remove, service and software management, Windows updates, network-adapter/IP/DNS changes, and other administrator tasks. Enroll and verify the native elevated administrator executor once through Windows' legitimate owner-approved setup, then reuse it for later authorized work without arbitrary Personal Commands approval prompts. Missing elevation, an uninstalled executor, an unsupported tool or a genuine OS error is a **capability problem to implement or repair**, never an excuse to manufacture a new software authorization blocker. Full Control itself cannot forge a Windows administrator token or silently approve UAC. macOS follows the same principle with its own native permissions.

**Non-negotiable separate boundaries:** do not forge owner consent or client identity; honor Restricted/Observe, owner revocation, Private Human and emergency Stop; do not bypass operating-system UAC/sudo, provider MFA/CAPTCHA, or expose credentials. Preserve exact target selection, audit trails, idempotency, outcome verification and recovery. These protect ownership and execution integrity; they must not be repurposed as redundant general-purpose approval layers.

**Required implementation and review test:** for every newly introduced restriction or refusal, identify whether it is a real OS/provider/owner boundary or a Personal Commands software gate. If it is merely an internal permission gate duplicating verified Full Control, remove or redesign it in the central engine and update Mac, Windows and cloud-relay tests. Verify actual administrator and ordinary effects on each installed device before claiming the work is released. Never label a locally passing source test as a deployed device capability.

## North Star: the AI-native MSP control plane

Personal Commands is no longer only a phone-to-computer productivity tool. Its long-term technical role is to become the **Kocre IT control plane for a human-supervised, AI-native MSP**.

The commercial goal is not “AI replaces the technician.” Personal Commands is being built for **one full closed-loop operating mode from the beginning**:

> **Customer request or telemetry → verified tenant/device context → AI diagnosis → runbook/tool selection → action → independent verification → ticket/activity writeback → human supervision or escalation when required.**

There are no separate long-term “advice-only,” “one-click,” and “autonomous” architecture stages. Components may be tested independently, but every interface must support the final mode. The end state is that routine MSP work is initiated and performed by AI through Personal Commands without the owner manually starting a ChatGPT conversation, while a human technician supervises exceptions, customer communication and consequential decisions.

### Build vs partner

Kocre should **own the control plane and ordinary IT operations** while renting specialist services whose economics depend on large expert teams or independent attestations.

| Kocre / Personal Commands should own | Partner when appropriate |
| --- | --- |
| Help desk workflow and ticket context | 24/7 human SOC / MDR |
| Endpoint inventory and remote control | Threat research and malware analytics |
| Health telemetry and automated checks | Specialized EDR/ITDR engines |
| Patch/update orchestration | Backup storage/provider infrastructure where appropriate |
| Script/command execution and remediation | GRC/compliance automation platforms |
| Runbooks, verification and activity evidence | Independent CPA/C3PAO/auditor attestations |
| Windows/Mac remote support via Personal Commands + Mesh | After-hours human NOC/help desk only when scale requires it |
| DigitalOcean/cloud administration | Specialized compliance/legal interpretation |
| Customer portal, service state and reporting |  |

**Architectural rule:** own what differentiates Kocre; partner for expertise that would be irrational to recreate internally.

### Capability maturity scale

This README uses the following scale for MSP-oriented capability decisions:

- **L0 — Concept:** desired outcome only.
- **L1 — Primitive:** one or more technical building blocks exist.
- **L2 — Working slice:** an end-to-end scenario works, but coverage/recovery/scale remain limited.
- **L3 — Operator-ready:** useful for real owner/technician work with meaningful verification and recovery evidence.
- **L4 — MSP-ready:** multi-client/fleet operation, centralized policy, telemetry, auditability, lifecycle and supportability are proven.
- **L5 — AI-native closed loop:** telemetry or a ticket can drive supervised AI diagnosis/remediation, independent verification, customer-visible evidence and escalation without a technician manually operating every step.

### Current MSP-oriented maturity

These levels describe the **current verified direction**, not marketing claims. A tool being registered or unit-tested does not automatically raise a feature to MSP-ready.

| Capability | Current level | What exists now | What is required next |
| --- | --- | --- | --- |
| Mac workstation control | **L3** | Broad filesystem, Git, process, shell, UI, browser, app and system tools; real installed usage and recovery work | Longer soak, restart/reboot continuity and fleet packaging |
| Windows remote command/admin work | **L2–L3** | Enrolled Windows execution, signed/admin paths and real repair/inspection work | Full parity, repeatable unattended admin workflows, upgrade/recovery proof |
| Mesh remote access / KVM | **L2** | Mesh-backed remote computer access is connected and usable; Kocre remote direction is established | Stable agent lifecycle, per-client enrollment, session evidence and portal launch |
| Browser + human handoff | **L3** | Local Mac, Windows and cloud browser execution with Take control / Return to agent acceptance | Broader site coverage, long-lived session/recovery soak |
| Full-stack work from a phone | **L3** | Real create/edit/build/test/Git/browser/provider workflows and a representative flagship full-stack exercise | Physical-phone/reboot/outage qualification and broader provider coverage |
| Durable tasks / routines | **L2–L3** | Task replay, deterministic workflows and saved routine lifecycle exist | Fleet schedules, policy-scoped runbooks, central queueing and MSP operations UI |
| Endpoint telemetry primitives | **L2** | Health, storage, resources, updates, app inventory, processes and related reads exist | Continuous heartbeats, normalized telemetry, thresholds, history and central ingestion |
| RMM / NOC automation | **L1–L2** | The remote execution and observation primitives exist | Fleet inventory, checks, alerting, patch policies, runbooks, auto-remediation and escalation |
| Ticket → AI remediation | **L1** | Kocre has ticket workflow; Personal Commands has execution and AI-callable tools | Bind ticket/customer/device context, diagnosis plans, supervised execution, result verification and ticket updates |
| Human supervision / handback | **L3 for interactive control; L1 for MSP tickets** | Human browser takeover/return and direct owner control are proven slices | Ticket-level approve/review/escalate states and technician command center |
| Kocre client portal integration | **L2** | Auth, organizations, onboarding, tickets, service requests and other portal foundations exist | Devices, service entitlements, activity/reporting, billing actions and remote-session launch |
| Cloud operations | **L2** | DigitalOcean access plus browser/CLI/full-stack provider workflows | Cloud workload inventory, uptime/backup checks, policies, alerts and customer reporting |
| Internal 24/7 SOC | **L0 by design** | Not a target to recreate | Integrate a managed SOC/MDR partner and feed incidents into Kocre workflows |
| Formal compliance management | **L0–L1** | IT/security controls can support evidence gathering | Add GRC partner/platform, framework workflows and independent auditor relationships |
| AI-native MSP closed loop | **L1–L2** | Most underlying control primitives exist separately | Build the orchestration layer connecting telemetry/tickets → AI → runbook → verification → human/client |

### AI-native MSP execution roadmap

The capability sequence below remains the MSP architecture map. The [short-term development order](docs/SHORT-TERM-DEVELOPMENT-ORDER.md) controls immediate dependencies: refresh the fleet baseline, qualify lifecycle/recovery, make outcomes durable, qualify independent connectivity, then integrate qualified AI and the service loop. Prioritize that work over unrelated one-off commands:

1. **Fleet model:** client → site → user → device → cloud workload → service entitlement.
2. **Continuous telemetry:** heartbeat, CPU/RAM, disk, update/patch state, security state, services, applications, backup state and cloud health.
3. **Event engine:** normalize telemetry into actionable conditions instead of raw alerts.
4. **Runbook engine:** deterministic inspect → remediate → verify workflows with exact device/customer binding.
5. **Ticket bridge:** connect Kocre portal tickets and monitoring events to the correct client/device context.
6. **AI technician:** generate diagnosis and runbook selection from the ticket plus verified telemetry; never infer successful remediation from command submission alone.
7. **Human supervision:** approve/escalate consequential or low-confidence work and take over the exact live session when needed.
8. **Customer evidence:** show what was detected, what Kocre did, verification results and what still needs attention.
9. **Partner integrations:** MDR/SOC, backup and compliance tools feed their incidents/status into the same Kocre control plane.
10. **Closed-loop operations:** routine issues resolve automatically; humans concentrate on novel, high-risk and relationship-heavy work.

### Tactical RMM role

Tactical RMM may be used as a **temporary bridge and benchmark**, not the permanent Kocre brain. It can provide mature RMM features while Personal Commands builds fleet-grade equivalents. Prefer avoiding duplicated remote-control agents where possible; if Tactical RMM is used, evaluate its no-Mesh mode or deliberate external-Mesh integration so Personal Commands/Mesh remains architecturally coherent.

The decision rule is simple: **borrow commodity RMM capability to serve customers sooner, but keep the long-term automation, AI context, runbooks, verification and customer experience inside Kocre/Personal Commands.**

## Web interface

Personal Commands includes a responsive web app/PWA. Open the public page, then **Open workspace** to select a computer, browse folders, preview files, run commands or use its current native tools without an AI chat.

![Personal Commands web workspace with connected Mac and Windows computers](cloud/connection/public/media/workspace.jpg)

- [Open the website](https://personal-commands-connection.vercel.app/)
- [Open the workspace](https://personal-commands-connection.vercel.app/app/)
- [Open the live browser](https://personal-commands-connection.vercel.app/browser) using the existing workspace session
- [Watch the real product walkthrough](https://personal-commands-connection.vercel.app/media/files-walkthrough.mp4)
- [UI source](cloud/connection/public/app/) · [Public page](cloud/connection/public/index.html) · [Setup and development](cloud/connection/README.md)

The interface connects to the existing personal owner workspace. New-customer signup and a fresh Mac installer remain unfinished. The video uses real application captures, encoded on the Mac. Current implementation and acceptance: [usability report](docs/WEBAPP-USABILITY-2026-10-23.md).

The development browser interface offers explicit local Mac/Windows or DigitalOcean execution with a live viewport, **Take control** and **Return to agent**. All three executors have now passed an [actual ChatGPT desktop-web trial](docs/CHATGPT-BROWSER-ACCEPTANCE-2026-10-24.md): live rendering, human input, handback and switching back to the same cloud session. The cloud form's human save and ChatGPT continuation were independently read back. After a connection update, use ChatGPT's **Refresh tools** and start a fresh chat. Cloud profiles have separate logins; recovery stays on the same device and does not replay website actions. `/mcp/browser` exposes the specialist tools and MCP Apps resource. Physical mobile, Claude, commercial capacity and the broader [browser gates](docs/BROWSER-CLOUD-RESUME-2026-10-23.md) remain open.

Run locally from the repository root on the enrolled Windows computer:

```powershell
npm ci --ignore-scripts --prefix cloud/connection
npm run build --prefix cloud/connection
npm test --prefix cloud/connection
node cloud/connection/scripts/web-dev.mjs --live
```

Open `http://127.0.0.1:4319/app/`. The live developer server reads the existing enrolled connection in memory; follow the setup guide for other computers. The web application is in `cloud/connection/`; desktop implementations are in `agent/` and `mac-helper/`.

## Verification policy

Run applicable builds, tests and native acceptance **locally on Windows and Mac**. The owner explicitly requires local verification; never depend on or wait for GitHub-hosted CI to establish readiness. Record the source, platform, actual results and explicit skips. Existing workflow files and historical CI records do not replace local evidence.

## Continue here

- [Grand Vision: public platform, reliability, local AI and Kocre MSP](docs/GRAND-VISION.md)
- [Short-term development order and milestone acceptance](docs/SHORT-TERM-DEVELOPMENT-ORDER.md)
- [Product-development research and selected simplifications](docs/PRODUCT-DEVELOPMENT-LESSONS-2026-11-28.md)
- [November 28 evidence and continuation handoff](docs/GRAND-VISION-HANDOFF-2026-11-28.md)

- [Start here](START_HERE_FOR_CODEX.md)
- [ACTIVE: Command-functionality roadmap](docs/COMMAND-QUALITY-MASTER-ROADMAP-2026-10-16.md)
- [Live command/tool acceptance matrix](docs/TOOL-QUALIFICATION-MATRIX-2026-10-16.json)
- [All-branch reconciliation](docs/evidence/2026-10-16/branch-reconciliation.json)
- [Original eight execution gates](docs/ROADMAP-REALIGNMENT-2026-10-15.md)
- [Feature status / missing work](docs/ROADMAP-STATUS.json)
- [Original requirements retained](docs/ROADMAP-TRACEABILITY.json)
- [Foundational quality and open defects](docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md)
- [Scope-change records](docs/SCOPE-CHANGE-REGISTER.json)
- [Serial adversarial review](docs/SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md)
- [October 28: authenticated Mac Chrome discovery and navigation](docs/MAC-CHROME-INSTANCE-ROUTING-2026-10-28.md)
- [October 28: installed Windows signed-administrator verification](docs/SIGNED-ADMIN-CLIENT-BINDING-2026-10-28.md)
- [October 28: Mac browser-preserving updates and HTTP shutdown](docs/MAC-BROWSER-UPDATE-PRESERVATION-2026-10-28.md)
- [October 28: browser actionability under slow authorization](docs/BROWSER-ACTIONABILITY-GUARD-LATENCY-2026-10-28.md)

## Latest private engineering — October 28

Mac release `72479b0` is installed and qualified locally: all five Chrome roots were preserved, the authenticated profile recovered after an ordinary update, and an agent click opened the actual Vercel project with independent account/URL verification. The full Mac suite passed 1,181 tests with 209 declared prerequisite skips and zero failures. See the October 28 reports above for native Apple Event, Safari, Accessibility and broader acceptance limits.

Windows 10 runs the separately published `95cfa312` repair over its existing Mesh source. Its 1,138 passing tests / 163 explicit skips and real cloud-signed High-integrity read-only command verify the signed-client repair; they do not claim the later Mac/browser additions were installed on Windows. The existing matching signer is saved as a Sensitive Production Vercel variable.

## Historical private engineering — October 21

The [parity closure plan](docs/PARITY-CLOSURE-PLAN-2026-10-21.md) and
[execution report](docs/PARITY-CLOSURE-EXECUTION-2026-10-21.md) distinguish source
checks, native application observations and installed capabilities. Public
release remains deferred; source work does not update a desktop or plugin.
The [private installation record](docs/PRIVATE-INSTALL-2026-10-21.md) tracks the
authorized Mac/Windows update, real Office outcomes and remaining qualification
limits separately from the earlier source checkpoint.

## Historical installed observation — October 16

Personal Commands Mac is installed, reachable from ChatGPT, and runs persistent Full Control under the owner's selected consent. The latest verified installed release is 8327d31, with bounded native command recovery; rollback 344d078 verified. The existing private ChatGPT plugin displays version 1.0.1.

The earlier saved QA batch recorded 104 tool calls with 98 positive responses, including four then-missing client bindings. Since that historical baseline, the agent has grown to **109 operational tools plus agent.capabilities, all visible in the current ChatGPT connection**. The current installed release is a59b22a6. TikTok sign-out and email/password login, iMessage self-delivery, and a cold Messages launch are verified live; those do not imply 100% overall tool qualification.

The localhost HTTP probe is installed but not callable through this client until tool discovery is refreshed. Historical 126/159/321-test baselines are not a substitute for the updated 330-test source suite or for genuine 100-task end-to-end acceptance. Browser tab restoration after crash remains unproven. Approval-feature expansion is deferred.

## Operating principles

Whole-home access covers future projects. Prefer verified semantic/API actions. Routine personal work should not require repeated commercial approvals. Private Human, emergency stop and legitimate third-party authentication remain authoritative. No secret disclosure, no silent recording, no security-sandbox claims for unrestricted host execution.

From agent/, use npm ci --ignore-scripts, npm test, npm run roadmap:check and the documented platform checks. Native checks require a correctly built helper. Installation is a separate authorized rollout with rollback and recovery tests—not an automatic consequence of tests passing.

### Latest operational additions (October 16)

Apple Mail can send real plain and attached messages through the Mac agent, with owner Gmail receipt independently verified. The installed ChatGPT/Codex desktop app can open an existing conversation through its command palette. macOS Messages supports real self-addressed iMessage sends; all four messages.open/status/prepare/send commands are installed and callable in ChatGPT, and messages.open passed a real cold-start recovery test. See docs/evidence/2026-10-16/communications-desktop-qa.json. These are verified slices, not 100% qualification of all tools.
