# Personal vs Commercial Authorization Policy and Delivery Roadmap

> **Roadmap authority — 2026-10-15:** Owner authentication is a prerequisite to trusted activation, not a later security retrofit. Current priority is G1 safety/owner then original full-stack G2. Historical phase estimates below are retained only for context. See [current gates](ROADMAP-REALIGNMENT-2026-10-15.md) and [status](ROADMAP-STATUS.json).

Date: 2026-10-16 (execution priority refreshed; existing policy retained)
Status: **command reliability first; expansion of approval/security features deferred**

The owner explicitly wants existing tools verified before further permission-control work. Persistent Full is already active. Maintain current protection for genuinely exceptional or provider-owned actions, but do not build further approval/signing infrastructure or impose local-Mac involvement as a prerequisite to test normal commands. All earlier commercial policy requirements stay recorded and deferred. [Command-quality master](COMMAND-QUALITY-MASTER-ROADMAP-2026-10-16.md) is the current execution priority.

## Owner profile — Komlan's personal installation

Komlan's personal Mac is **not** the place to exercise every commercial approval tier.

Standing product rule for this project:

- Komlan is the trusted owner of the machine.
- His normal high-autonomy profile is persistent Full / Trusted Owner.
- Routine development, browser, filesystem, Git, terminal, app, automation, and normal communication workflows should not repeatedly ask for approval.
- The risk engine may still BLOCK hard-danger classes and may HAND OFF provider-owned human authentication.
- ASK should be reserved for genuinely exceptional risk, not ordinary work.
- Commercial defaults, cautious onboarding prompts, enterprise policies, and multi-user approval layers are product features for other users/organizations; they must not be forced onto Komlan's personal workflow.
- Private Human and the kill switch always override any trust profile.
- The owner can explicitly opt into stricter prompts for a category, but the system should not assume that preference for this installation.

### Recommended personal standing policy

Default ALLOW in persistent Full:
- code/file changes
- builds/tests
- package managers
- normal terminal/process workflows
- browser/UI automation
- local Git and ordinary pushes
- normal app management
- normal email/message sends
- verified-origin credential fill
- routine SaaS administration

Default ASK only for exceptional/high-impact cases:
- unusually large outbound batch
- new or highly sensitive external destination when context is unclear
- production-destructive operations
- large irreversible deletion
- account/security ownership changes
- significant purchase/payment/transfer
- exporting credentials/secrets
- changing the Personal Commands trust/policy/authenticator configuration itself

Default BLOCK / HUMAN_HANDOFF:
- catastrophic system destruction unless separately enabled
- CAPTCHA solving/bypass
- third-party passkey/biometric ceremonies that require legitimate human presence
- attempts to reveal or export protected secrets to the model

The policy engine should learn/retain explicit owner choices so repeated normal actions become lower-friction rather than repeatedly asking the same question.

## Commercial product policy

Commercial users still receive the same core engine:
ALLOW / ASK / BLOCK / HUMAN_HANDOFF.

However, onboarding profiles may differ:
- Personal
- Developer
- Managed Organization

The commercial product may expose:
- standing rules
- task grants
- budgets/velocity limits
- environment-specific controls
- organization hard policies
- report-only simulation
- dual approval for selected enterprise actions

These features are configurable controls, not mandatory friction for every user.

## Historical estimates (not the current execution order or a delivery promise)

Assumption: one primary developer using Codex/ChatGPT heavily, existing v0.4 Mac agent remains the base, and the current Secure MCP Tunnel continues working.

### Phase 1 — Personal low-friction authorization core
Estimated: **2–4 focused working days**

- typed Action Manifest
- deterministic risk evaluator + reason codes
- personal standing-policy profile
- persistent Full / Trusted Owner state
- one-time scoped approval infrastructure
- email/UI-send path
- sensitive-surface regression
- iCloud → Gmail live test
- replay/mutation/concurrency tests

Exit: Komlan can run normal Full work with little/no prompting, while exceptional actions can still step up.

### Phase 2 — Task delegation and operational risk
Estimated: **3–6 focused working days**

- task/campaign grants
- batch/velocity budgets
- attachment/data-egress manifest
- uncertain external-action state
- production/local/staging awareness
- policy explainability / decision history
- standing-rule manager
- adversarial test expansion

Exit: autonomous workflows can be approved once and executed safely without per-item prompting.

### Phase 3 — Native owner-authentication authority
Estimated: **4–8 focused working days**

- signed native policy/approval authority
- integrity-protected trust state
- LocalAuthentication
- Touch ID / local fallback
- device-bound approval receipts
- stronger privilege separation
- policy state no longer forgeable by ordinary JS file edits alone

Exit: scoped approvals and Full-mode transitions have a real native trust root.

### Phase 4 — Remote phone approval
Estimated: **1–3 weeks**

- iPhone approver app or minimal secure companion
- Secure Enclave signing key
- Face ID / Touch ID approval
- push/deep-link flow
- device registration
- App Attest or equivalent integrity proof
- exact-action challenge binding
- lost-device revoke
- recovery device / recovery credential
- multi-device testing

Exit: owner can approve Personal Commands remotely from anywhere without being near the Mac.

### Phase 5 — Guarded Full hard boundary
Estimated: **2–4 weeks**

- sandboxed developer runner
- filesystem mediation
- network/egress policy
- protected external-action brokers
- separation of Trusted Host vs Guarded Full
- signed policy bundles
- tamper tests
- crash/restart/reboot tests

Exit: commercial claims about protected action classes become technically enforceable even when the AI can run substantial development workloads.

### Phase 6 — Commercial hardening
Estimated: **2–4 additional weeks**

- multi-device enrollment
- installer/updater polish
- policy simulator/report-only
- enterprise policy layer
- audit export
- recovery UX
- session/device revocation
- reliability soak tests
- small external pilot
- security review/remediation

## Realistic total

### Personal-use target
A materially improved personal build with persistent low-friction Full mode, standing policy, task delegation foundations, and tested email authorization:

**~1–2 weeks of focused work.**

### Strong commercial beta
Includes remote phone approval, native trust authority, recovery/revocation, Guarded Full, policy engine, task grants, and substantial adversarial testing:

**~6–10 weeks of focused implementation.**

### Public v1 quality
Includes installer/updater maturity, multi-device polish, commercial policy administration, soak testing, external security review, pilot feedback, and remediation:

**~10–16 weeks total** is the more credible target.

This estimate assumes sustained focused work. It is not a promise of elapsed calendar time; Apple signing/App Attest/push provisioning, App Store/TestFlight requirements, and external security-review findings can extend the calendar.

## Historical sequence superseded by current G0–G7 gates

Do not attempt the entire commercial stack before validating the personal-owner workflow.

Recommended order:
1. personal low-friction risk engine + persistent Full;
2. live email test;
3. task delegation;
4. native trust authority;
5. remote phone approval;
6. Guarded Full;
7. commercial/enterprise hardening.

This preserves useful daily progress while the commercial security architecture matures.
