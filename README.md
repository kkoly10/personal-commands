# Personal Commands

> **Product architecture — October 30, 2026:** [One shared core, two independent product paths](docs/PRODUCT-ARCHITECTURE-TWO-PATHS.md) defines Personal Commands product identity. The [Kocre MSP technical vision](docs/AI-NATIVE-MSP-PRIMARY-VISION.md) governs **Kocre-specific** decisions, not the separate standalone product. Existing execution gates, current owner controls, acceptance evidence and active workstreams remain preserved.

Personal Commands is a model-independent Mac/Windows remote-computing and computer-execution foundation. A human can use its controls directly; deterministic workflows and optional AI clients share the supported native capabilities.

## One shared core, two independent product paths

### Path A — Personal Commands Personal

A standalone, downloadable remote-computing assistant for individuals, developers and operators. It supports direct screen, file, terminal and workflow controls **without any AI subscription**. On supported hardware, a built-in, locally downloaded open-weight model can interpret natural-language requests and propose tool actions **without requiring ChatGPT, Claude or a paid inference API**. External AI remains optional, and manual/explicit deterministic operation must remain useful without a model. Model intelligence, compatibility, installation and observed success are not guaranteed until measured.

### Path B — Kocre IT AI-native MSP

A separately operated managed IT business uses the same endpoint/control-plane technology. Kocre's centrally hosted AI Technician receives an alert or support ticket, binds exact tenant/device and service-entitlement context, investigates, selects runbooks, acts through Personal Commands, independently verifies outcomes, updates the customer record and escalates as needed. Kocre-managed endpoints do not require a local LLM or a customer's ChatGPT subscription.

**The products share core execution technology, not customers, entitlements, billing, model deployment, private data or authority.** Personal Full Control is not an MSP tenant grant. See [the product boundary and ownership contract](docs/PRODUCT-ARCHITECTURE-TWO-PATHS.md) before making cross-product changes.

## Kocre IT path — technical direction and maturity

The following Kocre-focused architecture and capability-maturity sections apply to **the MSP path only**. For Kocre, one full closed-loop operating mode is the target:

> **Customer request or telemetry → verified tenant/device context → AI diagnosis → runbook/tool selection → action → independent verification → ticket/activity writeback → human supervision or escalation when required.**

Components may be tested incrementally; no separate long-term advice-only and autonomous MSP architectures are implied. This is not a claim that the complete MSP loop is currently deployed. The standalone product's distribution and monetization live in [its commercialization plan](COMMERCIALIZATION_PLAN.md).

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

Prioritize this sequence over adding unrelated one-off commands:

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
