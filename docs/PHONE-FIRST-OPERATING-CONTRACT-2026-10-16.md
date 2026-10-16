# Personal Commands — Phone-first operating contract

Date: October 16, 2026

## Product requirement

**The iPhone is the primary control surface. The Mac is the worker.** Normal Personal Commands tasks must be initiated, monitored and recovered from ChatGPT on the phone, without recurring physical Mac involvement. This is a product acceptance criterion.

The native Mac Control window is a fallback for first-time macOS enrollment, local troubleshooting, and recovery after truly lost remote access. It is not a routine approval workflow.

## Operating tiers

| Operation | Phone experience | Enforcement |
| --- | --- | --- |
| Read-only/local developer tasks | Ask ChatGPT; perform and verify | Persistent owner-selected Full Control, target checks |
| Routine feature-branch Git push to owner GitHub | Ask ChatGPT; automatically verify | Actual GitHub account/repo/push URL/current branch, nonprotected, no force |
| Safe app recovery | Ask ChatGPT; resume/quit and confirm | Exact PID and app identity, do not blindly terminate unsaved work |
| Development cloud operation | Verify exact account/project/environment; act under standing policy | Environment-aware scope, reversible verification and cleanup |
| Force/protected push, production destructive action, account/security change | Approve exact challenge on an authenticated phone | WebAuthn/passkey user verification, single-use, expiring; not a chat assertion |
| macOS TCC, login/FileVault, provider-owned biometrics | Handoff only if OS/provider demands | No invented bypass or simulated physical authentication |

## Immediate improvement: verified owner GitHub development branches

Source code now supports automatic verification in the already persistent Full Control profile. It independently checks canonical Git workspace, current nonprotected branch, a single canonical GitHub push URL, authenticated local GitHub CLI account, matching repository owner, repo push permission, archived status, default branch and protection of existing branches. A GitHub 404 for a not-yet-created feature branch is acceptable only after the repository itself was verified. Errors otherwise fail closed.

Existing explicitly owner-restricted workspaces always take precedence: this path cannot widen their branch permissions. Only repos owned by the authenticated GitHub account qualify; org/third-party repos, forced/protected pushes and account changes still require stronger authorization. Local trust approval UI is relabeled as an optional fallback.

The owner GitHub feature-branch path was installed and verified live through the Personal Commands Mac git.push capability: a nonprotected development branch was pushed without any local approval window, with matching remote SHA. It did not change Full Control, publish a new plugin, or trigger a production deployment.

After closing the prior Control GUI, app.list exposed another Apple Events (-600) failure. The phone-first branch now uses macOS NSWorkspace native application enumeration instead of depending on AppleScript for this read-only inventory; a fresh installed live check is still required for that additional fix.

## Deferred: remote owner approval for exceptional ASK

Existing reusable components: ApprovalStore has exact action fingerprints, expiry, one-time consumption and cancellation; RemoteSessionManager has pairing tokens, session credentials and control lease epochs. These are not yet a functioning iPhone WebAuthn authorization channel.

The intended phone path is: one-time owner phone enrollment; Mac generates a short-lived exact-action challenge; phone receives a secure link/notification displaying target and impact; owner approves with a user-verified phone passkey; Mac verifies credential signature, challenge digest, origin, device, nonce, expiry and one-use state; task continues and reports independently confirmed results. Reject and timeout paths are first-class.

AI tool calls and ordinary text messages cannot self-certify remote human approval. The local MCP listener/tunnel, approval keys, passkey material and private session credentials must never be exposed publicly. Private Human and kill switch remain authoritative.

**Current owner direction:** No new approval workflow feature-building while ordinary commands are not fully qualified. The exceptional approval design below remains a preserved future specification. Prioritize connected ChatGPT-to-Mac tool discovery, crash recovery, local full-stack and Git workflows, and the 100-distinct-task benchmark. Preserve existing Full Control, Private Human, kill switch and real OS/provider authentication rather than creating fresh blockers. See [active command roadmap](COMMAND-QUALITY-MASTER-ROADMAP-2026-10-16.md).

## Phone acceptance criteria

From a physical iPhone over cellular as well as Wi-Fi: inspect a project, test/build/commit and owner-branch push; inspect a known Vercel/Supabase dev environment and verify disposable changes/cleanup; recover Chrome tabs from a paused-app condition; run bounded server and inspect outputs; approve/reject an exceptional action with real phone credential; survive agent restart, tunnel loss and sleep/wake; revoke phone access and prove further requests fail.

Measure real task success (>=95% supported tasks), wrong-target operations, intervention counts, authentication handoffs, resource use, retry rates, latency and secret leakage. Registered tool names or automated unit tests are not end-to-end iPhone qualification.

## Roadmap status

Phone-first control and secure exceptional-approval are now explicit personal readiness prerequisites, without dropping G0-G7 or FS-0 through FS-9. The encrypted remote viewer/PWA, phone credential enrollment, actual cellular tests and remote exception approvals remain open. Commercial features remain deferred.
