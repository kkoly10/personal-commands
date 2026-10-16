# Personal Commands

A personal-first computer service for **human control, optional AI clients and deterministic automation**. Core Mac implementation is in agent/.

## Continue here

- [Start here](START_HERE_FOR_CODEX.md)
- [Authoritative execution roadmap](docs/ROADMAP-REALIGNMENT-2026-10-15.md)
- [Feature status / missing work](docs/ROADMAP-STATUS.json)
- [Original requirements retained](docs/ROADMAP-TRACEABILITY.json)
- [Foundational quality and open defects](docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md)
- [Scope-change records](docs/SCOPE-CHANGE-REGISTER.json)
- [Serial adversarial review](docs/SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md)

## Current reality

The Mac service is still Developer mode. The low-friction owner-authenticated Full profile is the intended personal default, but its WIP and the committed multi-client prototype have not been released as one verified installed build. Read the source-specific evidence before claiming readiness.

Independent local test baselines: owner WIP 159 passes; multi-client 126 passes and one native-helper skip, with tunnel files included. New adversarial probes expose unresolved defects. Unit counts do not establish cloud completion, persistent owner activation, PWA delivery or 95% real-task success.

## Operating principles

Whole-home access covers future projects. Prefer verified semantic/API actions. Routine personal work should not require repeated commercial approvals. Private Human, emergency stop and legitimate third-party authentication remain authoritative. No secret disclosure, no silent recording, no security-sandbox claims for unrestricted host execution.

From agent/, use npm ci --ignore-scripts, npm test, npm run roadmap:check and the documented platform checks. Native checks require a correctly built helper. Installation is a separate authorized rollout with rollback and recovery tests—not an automatic consequence of tests passing.
