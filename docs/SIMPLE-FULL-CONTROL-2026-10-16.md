# Personal Commands — Simple Full Control (2026-10-16)

Status: **source implementation verified; installed rollout and direct owner selection pending**.

## Product decision

Replace the abandoned Secure Enclave/Xcode/weekly-development-profile gate with a local, persistent **Trusted Host** selection. Installing Personal Commands should not require an Apple developer team, cryptographic owner enrollment, Xcode, privileged daemon, subscription or weekly authentication.

The simple local window offers **Enable Full Control** and **Restricted**. It asks one clear in-app confirmation before enabling Full, explains the consequences, and remembers the selection until changed. The interface never prompts for a Mac password. It is NOT a security sandbox and does not promise protection against arbitrary malicious code already running under the same macOS user or against malicious AI with unrestricted host shell.

## Architecture

- `agent/native/PersonalControlPanel.swift`: first-party local UI, native confirmation, Restricted button, restart and authenticated health verification with rollback of a failed change.
- `agent/src/authorization/local-consent.mjs`: validated, chmod-600, local-user-owned setting `~/.komlan-agent/full-control.json`. All values are treated as user-consent preference; none is a cryptographically authenticated hardware key.
- `agent/src/config.mjs`: installed builds default to Restricted until local user consent. Selected Full enables the **existing** personal_trusted_owner policy; Observe and Restricted continue to override it.
- `agent/src/runtime.mjs`: consults the local consent provider instead of the old native Secure Enclave owner authority, reports whether Full was selected locally.
- `agent/scripts/local-control-status.mjs`: read-only agent-health bridge; no enable/disable command line interface.
- `agent/scripts/build-local-control.mjs` and `src/authorization/local-control-build.mjs`: compile and verify the local Mac app with ordinary ad-hoc signing, no Xcode team/provisioning.
- Release package excludes legacy Secure Enclave enrollment app, native helper, and activation script; prior source/history is preserved for research but not offered to users.
- `agent/src/privacy-state.mjs`: null-filename filesystem events no longer manufacture Private Human transitions when actual privacy state is unchanged. Named privacy-marker changes still fence in-flight AI results.

## User workflow (after verified rollout)

1. Open **Personal Commands.app** from the Mac Desktop.
2. See the current permission mode.
3. Select **Enable Full Control** and acknowledge a plain-language warning about broad computer control, or choose **Restricted**.
4. The Mac service restarts automatically, verifies its release and mode, and reports success. No Apple developer account, Touch ID or password is required for this *Trusted Host* opt-in.
5. Later choose Restricted in the same app. The setting persists through ordinary agent restarts and is a local user preference, not a timed session.

The live agent must remain Restricted until the human clicks the button. Do not create or edit the actual live preference remotely on the owner's behalf.

## Retained safeguards

- macOS TCC permissions for Accessibility, screen recording, credential providers, etc. remain independent and are never bypassed.
- Private Human and kill switch override Full; they are not cleared by selecting Full.
- The existing action policy continues to reject known catastrophic requests, provider-owned CAPTCHA/passkey/MFA automation and inappropriate disclosure. Broad shell access makes those software restrictions advisory rather than a hard sandbox against arbitrary same-user code.
- Production/destructive cloud changes, unknown account/project targets and high-volume outbound actions still follow separate risk/target rules.
- Existing resource coordination, audit, task ownership, idempotency and secret-aware output handling remain intact.

## Testing completed before rollout

- Native Mac control app compiled, ad-hoc signed, and build hashes recorded.
- Focused local consent/privacy tests: **14 passed**.
- Full source test suite, including tunnel cases: **273 passed, 0 failures, 0 skips**.
- Proven false-positive watcher behavior and implemented its targeted fix (without touching the running agent).
- Verified that the original installed service remains Developer mode before rollout.

## Acceptance gate for installation

Use the existing versioned release/rollback pipeline. Initial replacement stays Restricted, regardless of prior Developer configuration. Never install a Full preference remotely. Verify release source SHA, launchd restart, sustained authenticated health, native UI launch, and ordinary disposable developer tasks; record exact evidence and retain previous release.

After local user selection of Full, prove effective mode, ordinary Node/Git and cloud CLI authorization, persistence, Restricted revocation, privacy override, and emergency stop without increasing approval friction. Real-world cloud project writes follow the original disposable-only benchmark with independently verified target identity.

## Commercial applicability

Reuse the same local UI and policy engine for ordinary end-user computer-control permissions, with sequential reasoning as standard and extra parallel AI workers optionally premium. Strong enterprise containment and managed policy are separate optional backend profiles, not activation prerequisites for personal use. Market claims must distinguish high-trust host control from hard isolation.

## Post-install watcher refinement

Initial installed Restricted release `98f9215` passed health and a 1.5-second process test, but one longer regression still received an unwarranted `PRIVATE_HUMAN_TRANSITION`. Additional review found that duplicate *named* privacy-marker notifications could advance the generation without a real state change. The refinement now compares actual privacy state for both named and unknown events. Real marker changes and remote privacy epochs still fence AI operations; no privacy preference was reset.

Expanded focused tests pass **15/15**; the full source suite passes **274/274**, including tunnel tests. This correction must be installed and live-verified before closing F19. The local Full Control app and Desktop shortcut are unchanged.

## Installer-owned Desktop shortcut across updates

The versioned rollout now updates only the known `Desktop/Personal Commands.app` symlink after starting a new release and restores the previous target during rollback. It will also retire the exact obsolete `Desktop/Personal Commands Owner.app` symlink after verified health, without deleting the older installed release or touching unrelated Desktop items. A nonmanaged file/shortcut is always preserved. Six disposable shortcut/rollback tests pass. Full integrated source suite: **280/280 passed**, including tunnel tests. No new owner Full selection was made during these installer changes.

## Verified installed release — 2026-10-16

The final repaired version **`971b034`** is installed and healthy. The signed Mac local control panel and launchd service are ready, and the installed agent reports Restricted/Developer mode until the owner clicks **Enable Full Control** locally. The versioned updater atomically updated `Desktop/Personal Commands.app` and retired the obsolete `Desktop/Personal Commands Owner.app` symlink. Rollback candidates remain intact.

After the update, three repeated focused privacy/control suites (15 tests each) and three additional 1.2-second process calls all completed without the false `PRIVATE_HUMAN_TRANSITION` denial. The complete source suite is 280/280. Native local owner selection and its real restart verification are the only remaining activation acceptance; **Full has not been enabled by the assistant**. No production cloud action was taken. See [installed evidence](evidence/2026-10-16/simple-control-installed-verified.json).
