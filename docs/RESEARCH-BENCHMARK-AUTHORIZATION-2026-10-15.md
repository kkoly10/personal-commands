# Authorization & Remote-Approval Research Benchmark — 2026-10-15

Status: external research synthesis for Personal Commands. This document refines the scoped-authorization / persistent-Full design before implementation.

## Core conclusion

The best commercial design is not per-action approval and not unrestricted ambient authority. It is:

1. persistent owner-selected trust profile;
2. deterministic risk policy;
3. standing permissions;
4. bounded task delegation;
5. step-up approval only when policy says ASK;
6. hard BLOCK/HUMAN_HANDOFF classes;
7. sandbox/mediation for guarantees that must remain enforceable even when the agent can run code.

## Standards / product patterns to borrow

### OAuth Rich Authorization Requests — RFC 9396
Use an Action Manifest analogous to `authorization_details`: structured type/action/resource plus destinations, accounts, amount/count, attachments, environment, and other constraints. Do not authorize from free-form model prose.

### OpenID CIBA
CIBA directly models our remote case: the service-using/consumption device can differ from the authentication device. Borrow:
- backchannel request;
- phone as authentication device;
- ping/push completion;
- short `binding_message` displayed in both contexts;
- request expiry and explicit transaction correlation.

### JAR / PAR / proof-of-possession
Authorization requests and approval receipts should be integrity protected. A signed request/receipt should bind exact action data, nonce, device, policy version, session/task, expiry, and recipient resource. Use proof-of-possession/device-bound keys rather than long-lived bearer approval tokens.

### PSD2 dynamic linking
For the highest-risk classes, authorization should be dynamically linked to the exact consequential fields. A change to payee/amount invalidates a payment authorization. Apply the same principle to:
- recipient/body/attachment hash for email;
- repo/ref/expected HEAD for Git;
- project/environment/artifact SHA for deployment;
- target/amount/payee for payments;
- recipient for calls.

PSD2 also recognizes batch authorization. This strongly supports Personal Commands task-level delegation rather than one prompt per item.

### NIST 800-63-4
Prefer phishing-resistant cryptographic authenticators and challenge/nonces for replay resistance. Avoid designing a product around repeatedly presenting credentials. Persistent sessions/trust are valid UX, but should be device-bound, revocable, and reauthenticated when risk materially changes.

### Apple platform
For the first-party phone approver:
- Secure Enclave P-256 signing keys can sign approval challenges.
- Key access can be protected by LocalAuthentication.
- App Attest can help a server verify that requests come from a legitimate app instance.
For the Mac:
- XPC services support privilege separation and independent sandboxing.
- SMAppService is the modern path for registering bundled LoginItems/LaunchAgents/LaunchDaemons.
- Keychain access-control flags can require user presence/private-key usage.

### AWS / Cedar / OPA
Use a policy model where:
- default is deny when context is insufficient;
- explicit forbid overrides permit;
- authorization input is principal + action + resource + context;
- decision returns determining rule/reason IDs;
- policy bundles/state are signed/integrity protected.

### Tailscale / BeyondCorp
Trust user + device + context, not network location. Useful signals include device identity, app/agent version, signed build state, OS posture, registered authenticator state, project/environment, and current session. Tailscale app capabilities also support the idea that a connection can carry specific application-layer permissions.

### TeamViewer / AnyDesk
Unattended remote access products do not prompt for every action. They use trusted devices, persistent unattended access, permission profiles, conditional access, pre-approved access, and optional MFA. This supports Personal Commands Full as persistent trust, with policy-based step-up rather than repeated consent.

### Modern coding agents
OpenAI Codex and VS Code pair approvals with technical sandbox/network boundaries. VS Code explicitly treats command auto-approval as convenience rather than a hard security boundary and keeps sandboxing independent of approval level. Personal Commands should do the same.

## Product architecture refined

### User-facing trust profiles
- Observe
- Developer
- Full

Full remains persistent until owner changes it. No mandatory timer.

### Internal authorization outcomes
- ALLOW
- ASK
- BLOCK
- HUMAN_HANDOFF

### Risk inputs
- owner/org policy
- mode
- device identity/posture
- client identity
- app/origin
- account/profile
- destination/recipient
- project/repo
- local/staging/prod environment
- data leaving device
- amount/count
- reversibility
- velocity/anomaly
- task/delegation
- policy version
- agent/build identity

### Deterministic policy first
An LLM risk reviewer may escalate ALLOW to ASK, but it must not downgrade a deterministic ASK/BLOCK rule. High-risk enforcement cannot depend only on model judgment.

### Task delegation
A user can approve one bounded manifest for a task/campaign rather than repeated per-item approvals:
- action classes
- recipient/resource set
- sender/account
- attachments/artifact hashes
- max item count / budget
- environment
- completion condition

### Risk-triggered reauthentication, not timer-driven friction
Persistent Full does not expire just because a clock elapsed. Reauthenticate or downgrade when trust materially changes:
- phone/authenticator revoked;
- agent/signature/policy integrity changes;
- device ownership/session changes;
- recovery performed;
- suspicious activity/risk threshold crossed;
- owner explicitly revokes;
- organization policy changes.

### Separate action permission from content trust
A URL/file/email can be permitted to read while its response/content remains untrusted. Track provenance/taint so external content cannot create or widen authority.

### Sensitive Surface Registry
Model-visible inspection is blocked/redacted for password managers, recovery codes, API-key screens, payment credentials, authentication dialogs, Keychain, identity documents, and similar surfaces. Specialized brokers may perform narrow actions without revealing secrets.

### Uncertain external actions
External side effects use:
pending -> approved -> committing -> completed | failed-before-effect | uncertain.
Never auto-replay uncertain operations. Verify remote state first.

## Commercial security boundary

There are two materially different execution guarantees:

### Guarded Full
Full developer UX, but agent terminal/process work executes inside enforceable filesystem/network boundaries and protected external effects go through brokers/policy enforcement points.

### Trusted Host Full
Expert option giving owner-level host execution. Policy remains valuable for accident reduction and UX, but cannot truthfully guarantee that arbitrary code cannot bypass semantic restrictions.

Keep this distinction in Advanced settings; do not burden normal users with security jargon during onboarding.

## New features worth adding

- policy simulator / report-only mode before enforcing new rules;
- policy decision history with "why allowed/asked/blocked";
- standing-rule manager;
- task grant manager;
- device/authenticator inventory + remote revoke;
- emergency remote session revoke;
- approval binding code (CIBA-style short visual cue);
- policy schema/version migrations;
- environment registry (local/staging/prod);
- data-egress manifest for uploads/attachments;
- batch/velocity budgets;
- anomaly/risk step-up;
- trusted-domain + response-content trust as separate settings;
- signed structured audit events;
- optional enterprise dual approval for selected actions;
- optional enterprise session recording, off by default for personal privacy.

## Research-informed implementation order

1. Finish sensitive-surface blocking regression.
2. Define typed Action Manifest schema.
3. Build deterministic policy evaluator + reason codes.
4. Add standing policies and task grants.
5. Build local scoped approval using native signed authority.
6. Live-test the existing iCloud email flow.
7. Build persistent Full trust state.
8. Add remote phone approval modeled after CIBA, with device-bound signing key + App Attest / equivalent integrity checks.
9. Add Guarded Full sandbox/network mediation.
10. Add enterprise policy/dual-approval/report-only controls later.

## Sources consulted

- NIST SP 800-63B-4
- RFC 9396 (OAuth Rich Authorization Requests)
- RFC 9101 (JWT-Secured Authorization Request)
- RFC 9126 (Pushed Authorization Requests)
- RFC 9449 (DPoP)
- OpenID CIBA Core 1.0
- OpenID CAEP / Shared Signals
- Apple LocalAuthentication / Secure Enclave / App Attest / XPC / SMAppService / App Sandbox docs
- AWS IAM / Verified Permissions / Cedar
- Tailscale Grants
- Google BeyondCorp
- TeamViewer Conditional Access / unattended access
- AnyDesk unattended access
- OpenAI Codex safety architecture
- VS Code agent approvals and sandboxing
- EU PSD2 dynamic linking requirements
