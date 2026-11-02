# Repository instructions

- **No customers currently exist.** Read the development-status section at the top of README.md. Focus on the owner's development/test devices; broader cross-account distribution is a later phase. Preserve real owner work and recovery without inventing a live customer base.

- The owner requires local verification. Run applicable builds and tests on the available Windows and Mac computers. Never rely on or wait for GitHub-hosted CI to establish correctness or merge readiness.
- Preserve source-bound local evidence, actual native/device checks and explicit skips. Existing CI files and historical records are supplemental; hosted runner availability or billing is not a prerequisite.
- Read `START_HERE_FOR_CODEX.md` for the current product scope and serial adversarial protocol. Preserve other worktrees and newer native repairs when reconciling branches.
- Run `node agent/scripts/check-roadmap.mjs` before each commit. Keep credentials out of source, logs, screenshots and URLs.
- The web interface is `cloud/connection/public/`; its development and local verification commands are in `cloud/connection/README.md`. A source merge does not update installed desktop agents.
- Deliver agent fixes through one qualified shared fleet release for all compatible enrolled devices. Preserve newer platform repairs in the common source, publish the release to the shared channel, and verify actual device versions. Busy devices defer safely and offline devices catch up; retain explicit pending status until they converge. Keep website downloads aligned with the same qualified release. An installation used to validate one device is an intermediate step in this delivery workflow.
