# Personal Commands

A personal-first computer service for **human control, optional AI clients and deterministic automation**. Core Mac implementation is in agent/.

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

## Current private engineering — October 21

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
