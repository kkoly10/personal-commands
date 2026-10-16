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

## Current reality

**Installed reality as of October 16:** Personal Commands Mac is healthy under persistent owner-selected **Full** on versioned source fd76e9d. The private native HTTP/tunnel is working and the branded control release is installed. It is **not yet qualified as perfectly reliable**. The agent reports 104 normal operational tools, but ChatGPT currently exposes only 101 of them plus agent.capabilities. Three tool bindings remain missing in the client.

Measured command baseline: 70 connected-tool probes, 69 successful and one unmet FaceTime-running precondition, across 58 distinct passing tools. macOS reported a genuine Chrome SIGSEGV and earlier tab state was not verified restored. New source-only localhost HTTP probing addresses a reproducible concurrent development-server read failure. Older 126- and 159-test baselines remain historical; the newer 321-test release baseline is still not 95% real-task acceptance. See the active command matrix and FS-0 through FS-9 qualification.

## Operating principles

Whole-home access covers future projects. Prefer verified semantic/API actions. Routine personal work should not require repeated commercial approvals. Private Human, emergency stop and legitimate third-party authentication remain authoritative. No secret disclosure, no silent recording, no security-sandbox claims for unrestricted host execution.

From agent/, use npm ci --ignore-scripts, npm test, npm run roadmap:check and the documented platform checks. Native checks require a correctly built helper. Installation is a separate authorized rollout with rollback and recovery tests—not an automatic consequence of tests passing.
