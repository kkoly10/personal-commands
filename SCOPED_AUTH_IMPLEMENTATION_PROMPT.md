# Codex implementation brief — Scoped Authorizations

Work on branch `scoped-authorizations-v0.4`. Do not merge directly to main until the scoped-authorization tests and live email test pass.

Read first:
- docs/SCOPED-AUTHORIZATION-AND-HUMAN-AUTH.md
- agent/src/policy.mjs
- agent/src/runtime.mjs
- agent/src/registry.mjs
- agent/native/Accessibility.swift
- existing adversarial tests

## Objective

Keep normal operation in Developer mode while allowing the owner to approve one exact consequential action without enabling broad Full mode.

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

## Email live test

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

Do not enable permanent Full mode as part of this change.

After scoped authorization is proven, implement a separate time-bounded elevation design:
- authenticated
- default 5 minutes, max 15
- optional capability subset
- automatic return to Developer
- catastrophic operations remain separately disabled
- invalidated by Private Human, kill switch, logout/reboot, or manual revoke

## Authentication roadmap

Do not attempt to transmit or simulate biometrics.

For Personal Commands' own remote approvals, plan a phone WebAuthn/passkey flow where the phone locally verifies the owner and signs an exact-action challenge. This can authorize Personal Commands from anywhere, but must not be represented as satisfying arbitrary macOS or third-party passkey prompts.

Third-party passkey/QR challenges remain human/platform handoffs.

## Required adversarial pass

Attack:
- approval replay
- action mutation
- TTL boundary
- concurrent consumption
- forged request file
- prompt summary mismatch
- operationId substitution
- UI target changes after approval
- browser origin changes
- Private Human transition
- kill switch transition
- agent restart
- sensitive data in audit logs
- general-purpose Node/Python attempts to mint/modify approvals

Document what is not yet resistant to the trusted-host execution model; do not overclaim sandboxing.

Finish with tests, live results, and a go/no-go recommendation.
