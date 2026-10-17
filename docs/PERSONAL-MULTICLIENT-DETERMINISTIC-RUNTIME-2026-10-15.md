# Personal Commands — Multi-Client & AI-Independent Runtime

> **Latest October 17 slice:** [Installed worktree coordination](G3-CONCURRENCY-CONTINUATION-2026-10-17.md) adds live shared-metadata and retarget checks. Historical prototype status below is preserved; actual distinct-provider identities and complete G3 acceptance remain open. G2 is owner-deferred.


> **Roadmap authority — 2026-10-15:** Follow-up audit reproduced 126 passes plus one native-helper skip with all tunnel tests included; known integration gaps and new bugs remain in the quality register. See [current gates](ROADMAP-REALIGNMENT-2026-10-15.md) and [status](ROADMAP-STATUS.json).

Date: 2026-10-15
Status: **working integration prototype; NOT installed or commercially secure**

## Product decision

Personal Commands is a **computer service** first, with AI as an optional client.
ChatGPT, Claude, a human PWA, and scheduled deterministic workflows invoke the
same authenticated, policy-checked Mac execution capabilities. Do not build a
separate privileged Mac agent for every AI model, plugin, or routine.

The goal is personal utility and low-friction Trusted Owner access before any
billing, enterprise administration, multi-tenant onboarding, or marketing work.

Three independent axes must never be conflated:

| Axis | Meaning | Personal default |
| --- | --- | --- |
| Authorization profile | Which operations may run? | Owner-authenticated, persistent Trusted Host Full |
| Session/control mode | Who may access/control now? | AI allowed except Private Human or explicit human takeover |
| Client identity | Which authenticated connector/job requested an action? | Distinct authenticated clients, per-client audit identity |

The execution engine must not accept client claims from tool argument fields.
It must get identity and trust from verified local/HTTP/remote authentication.

## Implemented in isolated branch

Branch: `personal-multiclient-20261015`
Mac worktree: `~/Documents/PersonalCommandsMultiClient-20261015`.

- `agent/src/coordination/resource-arbiter.mjs`: resource-aware in-process
  coordination, bounded queue, timeout/abort, cancellation on privacy/kill
  transitions, targeted cancellation of pending foreground UI on human takeover
  (without stopping unrelated headless downloads), exclusive foreground UI,
  repository/root path locks (including
  nested Git worktrees and symlink aliases), independent download destination locks,
  conservative serialization for opaque host commands.
- `agent/src/runtime.mjs`: all normal MCP tool calls traverse the resource
  coordinator before existing privacy, local policy, idempotency, execution and
  audit. Optional `clientId` is supplied through a separate internal invocation
  argument, not MCP tool args. Legacy MCP shares `legacy-mcp` identity for now.
  Successful tool calls and queue denials are audited with their verified
  adapter-provided clientId, without raw sensitive payloads.
- `agent/src/remote/session-manager.mjs`: active human sessions require explicit
  AI scopes; foreground effects require the AI input lease; human takeover
  invalidates old UI results; invalid future scopes reject without mutating state.
- `agent/src/workflows/deterministic-engine.mjs`: allowlisted email-send and
  HTTPS-download form workflows; a verified client adapter is mandatory; no LLM
  invocation, eval, arbitrary tool name, plaintext secret logging, or direct
  policy bypass; stable operationId required for external side effects.

Important: The workflow engine is **not** yet exposed through a PWA endpoint.
Real email/delivery tests have not been performed by this implementation.
Mocks and the real runtime's existing idempotency mechanism were used.

## Task-routing examples

| Incoming requests | Concurrency decision |
| --- | --- |
| ChatGPT requests Mail send; Claude starts headless HTTPS download | Parallel, provided each passes policy |
| Two agents click Chrome | Serialized under one foreground UI lock |
| Two agents operate separate Git repositories | Parallel |
| Two agents mutate one Git repository | Serialized for individual Git/tool calls |
| Git commit on repo root while another client edits a file inside it | Serialized for those operations |
| A remote human takes the foreground lease | New AI UI operations refused until explicit handback |
| Private Human activated | Queued AI operations cancelled; new AI tool calls denied; in-flight private results suppressed |
| User submits an email form in a future authenticated PWA | Same mail.send policy/idempotency tool; zero model inference |

**Do not claim multi-step repository isolation yet.** Locks currently last for
single MCP tool calls. A shell process or server started through a tool can
continue afterward. Agents working through a multi-step project must receive
a longer task lease and/or isolated Git worktrees before safe autonomous parallel edits.

## Commercial viability seams

Do not impose commercial approval prompts on this owner's Mac. Reuse:

- Typed Action Manifest and ALLOW / ASK / BLOCK / HUMAN_HANDOFF evaluator.
- Client principal + owner/device identity separately from trust profile.
- One shared tool registry plus adapters, not one agent daemon per tool/plugin.
- Per-project/environment resource naming and verified cloud targets.
- Session arbiter and human takeover, independent of authorization mode.
- Stable operation IDs, uncertain-external-effect reconciliation, audited action history.
- Execution interface allowing personal Trusted Host Full now and sandboxed
  Guarded Full later for commercial users.
- Authenticated PWA/manual and offline deterministic workflows without AI dependency.

**Trust boundary:** Raw shell/Node/npm running as the macOS owner can bypass
semantic restrictions and resource locks. It is a Trusted Host convenience, not
a commercial sandbox guarantee. Commercial Guarded Full needs enforced process,
filesystem and network mediation, native owner authorization, and scoped
client credentials before paid deployment.

## Reliability and privacy

The MCP server already has a global Keychain-backed bearer credential. That
authenticates the server's legacy client but **does not distinguish independent
ChatGPT, Claude and PWA principals**. Per-client credentials and transport-context
binding remain required for real-world multi-client validation.

AI-independent means independent of inference/provider uptime, **not** independent
of the Mac agent, network availability to the recipient/provider, or local macOS
Mail authorization. If the Mac is offline, a durable queue must hold authorized
tasks until reconnection; that is NOT implemented in this slice.

A live external email/send has an irreversible/uncertain side effect. Never
blindly retry after lost acknowledgment. The existing local idempotency store
blocks duplicate operation IDs but a production-grade job journal, durable
recovery, external-effect receipts, and task-level leases remain to be built.

Actual provider passkeys, Touch ID, CAPTCHAs and third-party MFA are handoffs,
not automated bypasses. Private Human and local stop take precedence over Full.

## Validation

- **Final non-tunnel automated suite:** **121 PASS, 0 FAIL, 1 SKIP**
  (122 tests total, with the known hanging legacy tunnel test intentionally excluded).
  The skipped case requires an installed native helper in this isolated worktree.
- **Stress:** 90 concurrent simulated foreground actions serialized with no
  simultaneous handler execution.
- Unit tests use simulated mail/download handlers, not real outbound actions.
- Source integration and regression only: no real Mac Full-mode transition,
  SaaS production change, email send, remote push or deployment in this slice.

## Remaining work in dependency order

1. Reconcile the native Trusted Owner activation work in the separate
   `personal-first-integrated-20261015` workspace, then run all policy tests.
2. Add per-client device-bound credentials and authenticated principal
   propagation through MCP HTTP and a PWA action endpoint.
3. Add a **persistent task journal and task-level resource leases** (SQLite WAL
   on one Mac or equivalent broker). Do not let long-running process.start
   shed ownership of a protected resource silently.
4. Integrate human remote input events and native helper dispatch with the
   same lease/epoch check **before** side effects. Suppressing stale AI results
   after an action does not undo that action.
5. Build the PWA email/download forms and a local deterministic trigger runner;
   exercise them with AI endpoints disabled.
6. Verify Mac agent + tunnel restart and real two-client simultaneous requests;
   test queue ordering, cancellation, and external-effect uncertainty.
7. Finish sensitive-surface and kill-switch read blocking in the combined
   production authorization kernel; run native macOS adversarial tests.
8. Restore/authorize Vercel, Supabase and GitHub CLI access through legitimate
   owner activation; use only disposable cloud resources for create/delete tests.
   Supabase PAT scope and account/organization reconciliation remain blockers.
9. The 2026-10-15 follow-up reproduced all tunnel tests with pinned dependencies and isolated state. Preserve that evidence; no live outage/reboot recovery is implied. Close the current foundational findings before release.

## Acceptance gates

No commercialization priority until Personal Assistant 1.0 has a >=95% pass
rate on >=100 diverse supported real-world tasks, near-zero wrong-target
actions, zero observable secret disclosure, owner-controlled emergency stop,
real restart/reboot recovery, and legitimate low-friction personal Full mode.
