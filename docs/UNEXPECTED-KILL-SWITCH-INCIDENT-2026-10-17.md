# Unexpected stop repair — October 17, 2026

## Preserved evidence and attribution

The installed release was `55df73d15413e0633cd7beec63035cc072573247` with Full Control selected. The effective installed `.env` sets `AGENT_STATE_DIR=~/.komlan-agent` and `KILL_SWITCH_FILE=~/.komlan-agent/KILL_SWITCH`. Launchd runs that immutable release; no LaunchAgent override of these paths was present.

At inspection, the live marker was a regular mode-0600 file containing exactly `STOP` (four bytes), inode 38680271, created/modified October 17 at 13:41:53.760 America/New_York. SHA-256: `04dedf8afeb8a4177a009f41bb78018af601e341ed4322d4073911c9ac879726`. The marker, metadata, Full Control preference, launch plists, audit and service logs were copied into private local evidence before any change. Raw logs are deliberately not committed.

The live audit contains a `simple-full-control` fixture call against `/var/folders/.../pc-simple-full-iHYUeN` failing `KILL_SWITCH_ACTIVE` at 17:41:53.762Z, immediately followed by the interrupted `final-regressions-roadmap-and-evidence-69` invocation failing at 17:41:53.812Z. Earlier health calls in that same second and the fixture's `FULL_MODE_REQUIRED` negative case match the consent suite's execution order.

**Proven source defects:**

1. `tests/simple-full-control.test.mjs` changed `AGENT_STATE_DIR` but inherited explicit `KILL_SWITCH_FILE`, `AUDIT_LOG_FILE`, `IDEMPOTENCY_FILE` and human-verification paths from the managed terminal's installed environment. Its emergency-stop test wrote `STOP` through `config.killSwitchFile`. The inherited explicit path wins over the temporary state directory. The recorded audit was itself written into the live audit rather than an isolated test audit.
2. `scripts/live-validation.mjs` independently wrote `live-validation` to the real owner marker. Runtime cancellation can SIGKILL its managed process, preventing JavaScript `finally` cleanup. This is a serious reproducible architecture defect even though the current marker does not contain that string.

**Historical conclusion:** The current bytes and sub-millisecond timestamp/audit correlation strongly identify the inherited-path consent-test leak as the current incident's cause. There is no OS-level writer-PID audit, so this is not represented as forensic proof of the historical writer. The `live-validation` bug is proven in source, but is not asserted to have created this particular `STOP` artifact. No evidence establishes that the owner pressed Stop.

The owner subsequently explicitly instructed recovery of this exact artifact (“You run it!”, followed by “Clear the live stop…”). Only after rechecking its original inode, mtime, ctime, bytes and digest was it archived to `~/.komlan-agent/KILL_SWITCH.owner-recovered-20261017`. This one-off owner-directed legacy recovery is not a new remote control API. Full Control was not changed. Connected health then reported `killSwitchActive:false`, `mode:full`, `ownerTrustActive:true`.

## Repair scope

- Reuse the preliminary branch's read-only stop diagnostics, native Control UI and retirement of mutating shell toggles; do not merge its stale Git implementation or remove newer credential-staging tests.
- Separate running, recorded local-UI stop and abnormal/unattributed hold. Read errors, symlinks and unknown artifacts remain safely blocked and never become a claim that the owner clicked Stop.
- Stop is a direct local UI action, with no network or authentication dependency. Resume/legacy recovery requires deliberate local confirmation. Startup, refresh, install and tests never manufacture a human stop. Full/Restricted is independent.
- The UI checks the installed configured state paths, persists genuine stops across restarts, records a minimal local event history, and checks the observed marker identity before clearing it. It has no CLI/URL stop or resume endpoint. Ordinary AI UI interaction with this Control app remains refused by the existing policy.
- Consent fixtures override every mutable state path. The npm test runner additionally preloads an isolated state environment in the runner and each worker. Regression tests inject fake installed-owner paths and verify every sentinel's bytes, inode and mtime remain unchanged.
- Live QA only reads stop health and aborts before creating QA resources when stopped. The retired on/off scripts only tell the owner to use the local Control UI.
- Fix the preliminary repair's undefined `killSwitchActive` reference in `policyStatus`. Preflight now checks the configured stop path, including abnormal states; rollout refuses a stop activated since preflight. Installed configuration reads clear inherited state-path overrides before loading the intended release.

## Adversarial coverage and limits

Isolated tests cover absent state, genuine UI-format records, empty/unknown/malformed records, symlinks, oversized files, unreadable paths, restart persistence, managed-process cancellation, resumed filesystem operations, policy status and consent preservation. No test writes the real owner stop marker. Native Swift compilation and release rollback tests are required before staging. Native Control UI appearance and deliberate human Stop/Resume need installed acceptance, recorded separately below or in the acceptance evidence.

This is a same-user preference and execution barrier, not a sandbox against arbitrary programs running with the owner's host privileges. No new authentication infrastructure, mandatory expiry or commercial approvals were added. FS-6/FS-8 evidence is preserved; G2, FS-9 and the distinct 100-task reliability benchmark remain open.

## Native adversarial follow-up

A bounded no-follow native reader prevents marker replacement from causing a symlink read or an unbounded allocation. Optional local audit opens are nonblocking and validate regular-file ownership: an unexpected FIFO cannot hang the Control UI after Stop. `npm run test:native-stop` compiles and executes the exact native transaction methods extracted from the production Swift source against temporary state; it introduces no live-app test flag, URL scheme or remote toggle. It verifies running/startup, stop/restart, existing-stop preservation, resume, independent Full preference, legacy recovery, replacement-stop refusal, symlink/oversize holds and an audit FIFO. The disposable fixture never references the owner's stop file.

The old broad validator also had stale MCP presentation and policy expectations: UTF-8 `filesystem.read` is exposed as `text`, and unverified Git push under Full is refused with `AUTHORIZATION_REQUIRED`. The harness now matches these established contracts without loosening authorization. A validator invoking MCP must run from an independent local orchestrator; running it inside `terminal.exec` holds the opaque-host lease that its nested side effects need. An observed managed run timed out without creating a stop. Independent rerun passed **13/13** checks.

## Installed acceptance

Installed executable source: `2e4c5317cd92d532f65208b25c0bbeed94ed1c17`. Immutable staging, isolated preflight and rollback-protected rollout succeeded. The final installed Control process path was independently inspected. It displays Full Control enabled, Running, Stop and a disabled Resume button. Connected health, tools/list (110), filesystem/Git/terminal, screenshot and semantic Chrome focus/type/click all worked. Agent restart retained Full Control and no stop; the Full preference digest was byte-for-byte unchanged. The full 420-test source suite was then run through the installed MCP terminal without creating a live stop. The broader installed checklist passed 13/13; the native fixture passed 17 checks; release/rollback cases passed 20/20.

**Deferred by the owner on October 17:** the actual physical Stop/Resume cycle in the installed UI. The owner asked to continue the remaining work without clicking Stop now. This remains untested, rather than passed, and does not block this repair handoff. No live stop was generated for automated QA, and no genuine human stop/resume is falsely claimed. Native transactions were exercised against disposable state. See [machine-readable acceptance](evidence/2026-10-17/kill-switch-repair-installed-acceptance.json).

### Final integrity and cleanup audit

A fresh connected health call at 20:09:33Z reported the same installed executable SHA, Full Control, active local consent and no stop or abnormal hold. Independent release verification matched all **1,725** manifest entries and the recorded tree digest. The launch configuration and Desktop shortcut point to this release, the rollout journal ends in `verified`, and no rollout lock remains. Only the final Control executable was running. Full Control and the archived incident marker retain their recorded digests; all four retained test-log digests match the acceptance evidence.

The managed process inventory contained no running QA sessions. The four disposable validation folders and test HTTP listener remain absent. The clean temporary release-build worktree was removed; installed releases and rollback records remain available. The active development worktree, private incident evidence and unrelated untracked Mail evidence were preserved. Final audit details remain in the private incident evidence as `owner-deferred-final-audit.json`. FS-6/FS-8 interrupted verification and documentation recovery are complete for the recorded cases; their broader qualification limits, G2, FS-9 and the 100-distinct-task benchmark remain open.

Changed implementation files: `agent/native/PersonalControlPanel.swift`, `agent/package.json`, `agent/scripts/{kill-switch-on.sh,kill-switch-off.sh,live-validation.mjs,release-preflight.mjs,rollout-local-release.mjs,test-native-stop.mjs}`, `agent/src/{policy.mjs,tools/system.mjs,installation/service-ops.mjs}`, and consent/isolation/stop regression tests. Existing FS-6/FS-8 roadmap and evidence files were recovered in the same branch. Raw incident logs and screenshots stay local; the unrelated untracked Mail evidence is preserved and excluded from commits.
