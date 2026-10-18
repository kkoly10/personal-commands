# Codex implementation brief — Scoped Authorizations

> **Roadmap authority — 2026-10-15:** Follow current foundation/full-stack priorities; these retained exact-approval cases do not impose repeated personal approvals. See [current gates](docs/ROADMAP-REALIGNMENT-2026-10-15.md) and [status](docs/ROADMAP-STATUS.json).

The historical work branch was scoped-authorizations-v0.4. Inspect current worktrees and the source/evidence ledger before continuing; preserve owner WIP and multi-client changes. Do not merge/install based on one isolated suite or obsolete email-first sequence.

Read first:
- docs/SCOPED-AUTHORIZATION-AND-HUMAN-AUTH.md
- agent/src/policy.mjs
- agent/src/runtime.mjs
- agent/src/registry.mjs
- agent/native/Accessibility.swift
- existing adversarial tests

## Personal-owner policy

For Komlan's own installation, do **not** implement the commercial approval matrix as repeated friction.

Standing requirement:
- persistent Full / Trusted Owner is the normal high-autonomy profile;
- normal development, browser, filesystem, Git, terminal, app-management and ordinary communication workflows should run without repeated prompts;
- ASK is reserved for exceptional/high-impact cases;
- BLOCK/HUMAN_HANDOFF remains for hard-danger or provider-owned authentication boundaries;
- commercial/enterprise approval tiers are configurable product capabilities for other users, not mandatory defaults for Komlan.

The implementation must make this difference explicit in policy configuration rather than relying on hidden special cases.

## Objective

Build persistent low-friction Trusted Owner for personal use plus exact-action approval only for exceptional ASK cases. Keep the currently installed Developer service unchanged until the approved candidate passes privacy, owner, recovery and full-stack gates.

Initial scope:
1. one exact semantic UI press, especially an email Send button
2. one exact Apple Mail send action

## Required behavior

- Add a pending authorization request mechanism.
- Every request gets a random opaque ID, short TTL, exact action fingerprint, and policy-generated human-readable summary.
- Do not persist plaintext email bodies or secrets; persist hashes where exact matching is required.
- Add MCP-visible request/status/cancel operations.
- Add a local approval operation that invokes an OS-controlled owner-authentication prompt.
- The AI may trigger the prompt but cannot manufacture a successful result.
- Prefer LocalAuthentication policy supporting biometrics/companion authentication. Password fallback must be an explicit policy choice, not silent.
- One approval is consumed once.
- A changed recipient, body, subject, app, window, origin, semantic control, or other bound parameter must fail with an approval mismatch.
- Expired, cancelled, consumed, or malformed approvals fail closed.
- Private Human mode, kill switch, or owner revoke invalidates active/pending grants as appropriate.
- Do not let the agent permanently self-change AGENT_MODE.
- Raw shell, catastrophic operations, system installs, and unrestricted credential access remain outside this initial scope.

## Restricted-profile email regression (retained, not mandatory routine prompts)

After tests pass locally:
1. Developer mode remains active.
2. Open the existing iCloud Mail draft to comlan11@gmail.com.
3. Verify sender is komlankouhiko@icloud.com.
4. Verify recipient, subject, and body.
5. Attempt Send without approval and confirm it is denied.
6. Request one exact approval.
7. Require owner authentication.
8. Retry Send with that approval.
9. Verify delivery in Gmail.
10. Reuse the same approval and confirm it is rejected.
11. Change recipient and confirm mismatch is rejected.
12. Confirm unrelated dangerous actions are still denied.

## Full mode

Do not enable Full mode merely because the AI requests it.

Implement and verify persistent owner-authenticated Full alongside the exceptional scoped-approval path:
- no mandatory timer;
- owner can choose "remember Full mode on this device" or session-only;
- normal full-stack/developer work remains uninterrupted while Full is active;
- optional capability switches remain available;
- catastrophic/system-root operations remain separately disabled unless explicitly enabled;
- Private Human and kill switch override Full immediately;
- manual revoke always returns to Developer;
- ordinary agent/tunnel restart may preserve Full only when the owner explicitly selected the persistent trusted-device option;
- logout/reboot behavior should be configurable, with secure persistence rather than a plaintext environment edit.

## Authentication roadmap

Do not attempt to transmit or simulate biometrics.

For Personal Commands' own remote approvals, plan a phone WebAuthn/passkey flow where the phone locally verifies the owner and signs an exact-action challenge. This can authorize Personal Commands from anywhere, but must not be represented as satisfying arbitrary macOS or third-party passkey prompts.

Third-party passkey/QR challenges remain human/platform handoffs.

## Required adversarial pass

Attack:
- approval replay and concurrent consumption;
- action mutation after approval;
- forged or directly edited approval state;
- misleading/truncated approval summaries;
- operationId substitution;
- UI target, window, origin, account, or environment changes after approval;
- new recipient/domain vs known recipient;
- one email vs large recipient batch;
- attachment/data-exfiltration changes;
- force-push/protected-branch changes;
- production vs local/staging environment confusion;
- standing permission abused by prompt injection in web/email/file content;
- policy changes attempted from untrusted content;
- Private Human transition;
- kill switch transition;
- agent restart or crash while an external action is committing;
- lost acknowledgment after the external side effect;
- sensitive data in audit logs;
- password-manager/recovery-code/API-key UI snapshots;
- remote approval replay on a different device/session;
- expired policy schema/version reinterpretation;
- general-purpose Node/Python or raw shell attempts to bypass semantic policy.

Also validate scale/velocity boundaries and task-level delegation so a batch can be approved once without granting unlimited authority.

Document what is not resistant to unrestricted trusted-host execution; do not overclaim sandboxing. A commercial hard boundary requires integrity-protected policy/approval state and enforceable mediation for protected external effects.

Finish with tests, live results, and a go/no-go recommendation.
