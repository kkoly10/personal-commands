# Trusted Owner rollout milestone — October 15, 2026

## Intent and current checkpoint

Carry forward the tested foundation-repair checkpoint `5dd3449`. Deliver a reversible first installation of the repaired runtime, a direct native owner-authentication handoff, and subsequent disposable cloud verification. Persistent personal Full remains owner-selected, with no mandatory timeout. Commercial enrollment/RBAC/billing/guarded execution remain deferred.

This document is written before the live switch. Implementation/tests below are not a claim that owner enrollment or all cloud tests have completed. Record actual post-rollout evidence separately.

## Implemented safeguards

- Native Owner Controls app: opening the window does not enable Full. The local owner must press Enable and complete macOS LocalAuthentication. Arguments to the app permit only noninteractive status/version, not remote enrollment.
- The exact native executable that enrolls the owner also supplies its silent status probe. Read-only key lookup explicitly disallows interaction. The signed record checks schema and policy version and has a bounded file size.
- Native status proves the local signed owner record, not an AI-provided Boolean. Neither an environment profile name nor the setup script can create that proof.
- The mode configuration continues to say `AGENT_MODE=developer`; the independently verified owner profile determines effective Full. Local revocation removes the signing key and returns configuration to Developer.
- AI UI/credential tools cannot operate the first-party owner controls.
- Exact installed commit and tree digest are exposed in health. A generic HTTP 200 from an older process cannot validate a new release.
- Managed release directories and their private configuration are excluded from ordinary filesystem tools. The working repository stays editable. This is not containment against arbitrary same-user host code.

## Reversible installation

`stage-local-release.mjs` requires a clean source checkpoint and verified native build consistency. It copies only the runtime/dependencies/native artifacts into a separate versioned directory. It preserves the existing installation and copies private configuration locally without printing it. Initial staging deliberately selects Developer, not Full.

`release-preflight.mjs` verifies the staged manifest, checks a copied execution journal, starts an isolated runtime, writes/reads a disposable file, runs Node and verifies that the unenrolled shell remains denied. It does not mutate the real journal, enroll an owner or administer cloud services.

`rollout-local-release.mjs` changes only the known per-user LaunchAgent after preflight. A separate supervisor remains alive through service restart. Three consecutive authenticated health responses must identify the candidate commit and expected mode. Failure restores the saved LaunchAgent and previous installation; execution history is never replaced with a stale backup. Private state is preserved conservatively on rollback.

This is a local first-migration rollout path, not a finished commercial auto-updater. Crash recovery beyond the tested transaction paths and future migration formats still need their own acceptance.

## Local owner handoff

After the repaired Developer service is verified, open the staged `bin/Personal Commands Owner.app`. Click **Enable Trusted Owner**, then authenticate only in the native macOS dialog. The app uses a separate script to verify native proof, change the installed profile and restart the service. It claims success only after Full-mode health is independently verified. Failed activation restores the prior working configuration.

This one local authentication is not a repeated approval requirement for normal development. It does not override Private Human, emergency stop, provider-owned passkeys/biometrics/CAPTCHA, or catastrophic-action blocking.

## Verification distinctions

- Build consistency checks are not independent publisher attestation. Ad-hoc local signing is appropriate for this development milestone, not a commercial signing/containment claim.
- Simulation and source tests do not prove actual owner enrollment. Preserve a separate LIVE / HANDOFF / PARTIAL status.
- Passing installation/reconnect is not Mac reboot qualification.
- A Windows shared-core workflow remains unexecuted; no native Windows support claim is added here.
- Vercel/Supabase/GitHub tests must be executed through the installed authorized profile against disposable or Development-only targets. Do not use another connector or interpreter to circumvent a denied CLI.

## Next tests after enrollment

1. Fresh Personal Commands health/policy identifies this installed release and verified owner Full.
2. Ordinary filesystem/Node/Git/browser actions run without per-action owner prompts; raw terminal and approved cloud CLIs use the profile normally.
3. Vercel Development env marker create/presence/remove/absence, with no deployment.
4. Supabase account/scope reconciliation without returning a token, then a verified test project read/link/migration inspection and harmless object cleanup only where authorized.
5. Disposable Git remote push/SHA verification and the original flagship workflow after those gates.

Native authentication design references: Apple LocalAuthentication LAContext, `interactionNotAllowed`, and Secure Enclave key access-control documentation. These establish implementation APIs, not empirical acceptance of this installation.

## Live outcome

The repaired runtime was installed from commit `5c00aabc585b96927f924aeadc93cf3a2fc7b270`. Three consecutive authenticated readiness checks and a fresh Personal Commands health call identified that exact release in Developer mode. Two disposable live file/Node tests passed and their folder was moved to Trash.

The first candidate (332d89f) rolled back to the original service. Its last-phase-only journal lost the initial cause; do not infer a definitive root cause. Startup handling was given bounded same-operation retries and durable phase history; the next candidate completed the verified switch. The original installation remains available for recovery.

The source suite passed 254/254 tests three consecutive times, with no skipped/excluded files. This is not 254 real-world capability cases.

Native enrollment remains **HUMAN_HANDOFF_PENDING**. A Desktop shortcut named **Personal Commands Owner.app** points to the installed native controls. The owner must open it, click Enable Trusted Owner, and complete macOS authentication directly. An attempted automated app launch was denied by the local owner-control policy; no alternate automated launch or consent interaction was used. The installed control status reports ready in Developer mode, not owner-enabled.

A direct Vercel version call remains EXECUTABLE_DENIED until legitimate owner activation. No production changes, real emails, cloud env changes, deployments or Git pushes were performed. Windows execution and Mac reboot remain unverified.

Evidence: [live result](evidence/2026-10-15/owner-rollout/live-rollout-result.json), [repeated source qualification](evidence/2026-10-15/owner-rollout/retry-qualified-tests.json).
