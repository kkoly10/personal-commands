# Repository instructions

## Standing owner Full Control — no local-only task blockers (2026-11-09)

Personal Commands is the owner's remotely operated endpoint agent. The cloud is a relay, not a separate permission authority.

- Verified, locally selected owner Full Control is standing authorization for ordinary remote work. Do not introduce a second local-only default-false flag, a new per-task approval ceremony or an undocumented Terminal edit for routine GUI, coordinate clicks, browser operations or benign administration. Do not mislabel ordinary unavailable functionality as a requirement for a new permission layer.
- Before introducing any new local-only restriction, show why existing owner Full/Restricted selection, exact application targeting, OS authorization, audit, Private Human and Emergency Stop are insufficient. Challenge the restriction with both positive and negative real-device tests.
- Keep credentials, signing keys, private agent state, owner-consent markers and installed runtime/release files protected from generic filesystem tools. **Never bypass protected-root policy through shell, symlinks, helper executables, or unrestricted file-edit APIs.** If legitimate remote administration needs to change routine configuration, implement a narrowly scoped, owner-authenticated, auditable remote operation with independently verified readback; never require the owner to hand-edit a secret-bearing installed .env.
- Verified owner Full activates ordinary coordinate clicking in the **effective policy** even when a legacy Mac .env defaults it off. No privilege is conferred by text/tool arguments. Live revocation or Restricted/Observe mode must remove the inherited grant. Reflect the effective state consistently in policy.status, readiness, and actual actions.
- Preserve the owner's ADP testing, original auth/device bindings, native OS permissions, stop/privacy, human verification, protected updates, independent worktrees and credentials. A Git commit or PR does not install a release; qualify and roll out through the existing signed channel and read back each installed device before reporting success.

- **No customers currently exist.** Read the development-status section at the top of README.md. Focus on the owner's development/test devices; broader cross-account distribution is a later phase. Preserve real owner work and recovery without inventing a live customer base.

- The owner requires local verification. Run applicable builds and tests on the available Windows and Mac computers. Never rely on or wait for GitHub-hosted CI to establish correctness or merge readiness.
- Preserve source-bound local evidence, actual native/device checks and explicit skips. Existing CI files and historical records are supplemental; hosted runner availability or billing is not a prerequisite.
- Read `START_HERE_FOR_CODEX.md` for the current product scope and serial adversarial protocol. Preserve other worktrees and newer native repairs when reconciling branches.
- Run `node agent/scripts/check-roadmap.mjs` before each commit. Keep credentials out of source, logs, screenshots and URLs.
- The web interface is `cloud/connection/public/`; its development and local verification commands are in `cloud/connection/README.md`. A source merge does not update installed desktop agents.
- Deliver agent fixes through one qualified shared fleet release for all compatible enrolled devices. Preserve newer platform repairs in the common source, publish the release to the shared channel, and verify actual device versions. Busy devices defer safely and offline devices catch up; retain explicit pending status until they converge. Keep website downloads aligned with the same qualified release. An installation used to validate one device is an intermediate step in this delivery workflow.
