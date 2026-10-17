# Personal Commands — Kill-switch activation defect and UI-owned repair

Date: October 17, 2026
Status: **SOURCE PREPARED IN AN ISOLATED GITHUB BRANCH — NOT INSTALLED OR MAC-VERIFIED**
Branch: `fix/kill-switch-qa-safety-diagnostics-20261017`

## Roadmap authority and product decision

The preserved Master Product Plan defines distinct Human Remote, optional AI control, and deterministic automation. The current G1/PRIV-03 acceptance calls for emergency stop and human takeover semantics, including queued commands, streams, input and explicit handback. The October 16 Simple Full Control design delegates permission selection to the first-party local Mac UI and expressly retains human/private overrides. G2 prioritizes useful real work and prohibits repeated routine approval friction.

**An emergency stop is a human action, not an autonomous system action.** A protected runtime failure may require a separate **safety hold** (denying tools until diagnosed), but it must not be presented as proof that the owner clicked Stop. Full Control by itself must not activate or clear either state. Remote AI/tools never activate or release the emergency stop through an MCP permission action. Future authenticated phone Human Remote should expose an appropriately authenticated human control, not an AI-issued button click; this branch implements the existing first-party Mac UI only.

## Live incident and concrete implementation defect

The active Personal Commands Mac service reported healthy, `mode:full`, owner trust active, and `killSwitchActive:true`; the owner explicitly said they had not activated a stop. All remote work became blocked as intended by the old file-presence switch.

Original `agent/scripts/live-validation.mjs` wrote `live-validation` **directly to the real** `~/.komlan-agent/KILL_SWITCH`, tested the result, and attempted removal in JavaScript `finally`. The installed runtime's 100ms stop watcher uses `SIGKILL` for managed processes upon detecting the switch. If the validator was killed before its `finally` ran, the QA marker would be left behind indefinitely. This is a reproducible **race/design defect**, but the actual bytes, creator and modification time of the current marker remain unread from this chat due to the active safety boundary. It is a plausible cause, not established attribution.

## Implemented source design on the isolated branch

### 1. Only explicit first-party Control UI activations

`agent/native/PersonalControlPanel.swift` now has a separate emergency-stop section with:

- **Stop AI, automation and remote tools**: one deliberate local click. It exclusively creates a bounded, private `KILL_SWITCH` JSON record (version 1, action `stop_ai_and_automation`, origin claim `local_control_ui`, `confirmedOnDevice:true`, timestamp). No startup, status refresh, release installation, mode selection or validation automatically creates it.
- **Resume tools**: an explicit local confirmation removes a known local-UI stop and preserves the existing Full/Restricted selection.
- **Review & clear QA hold** or **Review & clear unknown hold**: legacy `live-validation` and other readable but unrecognized markers are visibly identified as abnormal safety holds, not owner actions, and need **two deliberate local confirmations**. A changed/unreadable/symlinked/unsafe marker cannot be silently cleared.
- A best-effort private local `emergency-stop-events.jsonl` records UI stop/resume events. The stop is not made dependent on successful optional logging.
- The Control app itself is independent of MCP/the phone and remains available when the agent's stop has blocked remote tools. Existing agent policy already rejects AI attempts to press owner UI controls.

No mandatory macOS authentication, certificate or Secure Enclave setup was added, consistent with Simple Full Control. This is a local-user preference boundary **not hardware-backed proof against arbitrary malicious programs running under the same macOS user**, a limitation already acknowledged by the personal roadmap.

### 2. Stop state is no longer falsely attributed to the human

`agent/src/policy.mjs` preserves the fail-closed enforcement but reads the stop marker with lstat, bounded non-symlink-following open and inode confirmation, and reports two distinct causes:

- `OWNER_UI_STOP_RECORDED`: a well-formed local UI record. `ownerEmergencyStopActive:true`, `safetyHoldActive:false`.
- `ORPHANED_LIVE_VALIDATION_MARKER`, `UNRECOGNIZED_STOP_MARKER`, `MARKER_CHANGED_DURING_INSPECTION`, or `MARKER_STATE_UNREADABLE`: **not** proof of human activation. `ownerEmergencyStopActive:false`, `safetyHoldActive:true`.
- `MARKER_ABSENT`: both inactive, tool use may continue under existing policy.

Existing `killSwitchActive` is retained as the overall **blocking** Boolean for backward compatibility. Read-only `system.health` also exposes `ownerEmergencyStopActive`, `safetyHoldActive`, and the classification object. An anomalous state stays protective, but is no longer called a deliberate owner stop.

### 3. Remove automatic writers

`agent/scripts/live-validation.mjs` initializes MCP and checks read-only health before creating even disposable test artifacts. It no longer writes to or removes the real owner stop marker. Existing isolated tests in temporary folders still exercise the stop policy safely.

The old `kill-switch-on.sh` and `kill-switch-off.sh` are intentionally non-mutating and direct the local human to the first-party app. They cannot themselves activate or clear a stop, including when called by an unattended validator.

### 4. Regression coverage

The new `agent/tests/kill-switch-diagnostic.test.mjs` covers absent state, validated UI-shaped state, legacy orphaned QA marker, empty and malformed markers, symlinks/unsafe file states, no automatic validation/script writes, and first-party-only UI handlers. Existing policy tests continue to demand that a stop or abnormal safety hold block tools and prevent normal AI access.

## Current installed Mac and recovery boundary

At incident time, the last observed installed Mac source was `55df73d15413e0633cd7beec63035cc072573247`. This proposed source patch lives on a separate GitHub branch based on an earlier clean QA commit and **has NOT been compiled on macOS, merged with newer unpublished local work, staged, installed or acceptance-tested through the Mac**.

The live owner-selected stop is still active. **Do not bypass it with a different computer connector, automatically remove it, or claim the new UI is already available.** A local owner must inspect the actual effective marker (default `$HOME/.komlan-agent/KILL_SWITCH`; `AGENT_STATE_DIR` or `KILL_SWITCH_FILE` can override). For a known accidental `live-validation` fixture, a human can preserve evidence and clear that exact local marker. For unknown/unsafe state, inspect first; never blindly erase a genuine stop.

After legitimate human-local recovery:
1. Re-check `system.health` from ChatGPT.
2. Reconcile this isolated branch with the **newer installed/local working tree** and any unrelated untracked files, without merging into `main`.
3. Compile the AppKit UI with `npm run build:control`, run complete Node/roadmap regressions and native build checks, then staged immutable release preflight and rollback tests.
4. Install only with the standard safe release workflow. Verify Full Control and the private tunnel are preserved.
5. Human acceptance: open the installed Control app, observe no stop by default, **personally click Stop**, verify `ownerEmergencyStopActive:true` and paused AI, then personally click Resume, verify `MARKER_ABSENT`. Independently test a simulated legacy QA marker only in a disposable **isolated state directory**, not in the live home state.
6. Record exact browser/UI/MCP recovery and unexpected-stop provenance before marking G1/PRIV-03 complete.

**Success criteria:** The system never creates a real stop marker without an intentional local human action; all autonomous test paths use isolated fixtures; a genuine stop immediately blocks AI and waits for explicit human release; anomalous state is independently visible and cannot be mistaken for the human selecting Stop. Real Mac installation and acceptance remain the next gate.
