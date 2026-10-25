# Task-request consent — 2026-10-25

Installed follow-up: this source is reconciled with main and activated on the Windows 10 desktop as `6ca8430`; [SCOPE-051](WINDOWS-MAINTENANCE-HEARTBEAT-2026-10-25.md) verifies actual fixed maintenance through authenticated MCP without repeated task approval. The Mac runtime and original full-stack/task-level acceptance are separate. The implementation/publication statements below preserve their earlier source checkpoint.

## Owner requirement

An instruction from the owner in an existing authenticated chat or web session is the consent for the requested task. Do not introduce a second login, special phrase, approval card, desktop approval step, or per-command confirmation. Diagnosis, relevant changes, backups, corrections and verification remain one task. A material scope change is not automatically authorized.

## Implementation

`task.run` accepts optional `requestContext` with an internal request reference, the original instruction and chat/web channel. It uses the existing authenticated runtime client. No approval endpoint, credential, token exchange, account lookup or permission override was added.

The journal stores a SHA-256 digest of the instruction, channel and reference rather than the conversation plaintext. An identical continuation may omit context; the original record is reused. The reference and digest are immutable for that operation. Related correction batches can reference the same instruction without asking the user again. Existing tools and old clients without context remain compatible.

Task results expose a plain contract: existing client authorization, requested task scope, no separate approval action, no per-step confirmation, no changes to execution permissions. MCP descriptions and the desktop plugin skill tell agents not to ask redundant questions.

The original `ApprovalStore` is not connected to the ordinary runtime/web command path inspected here. It has not been modified or newly connected. The standalone web app already uses its current authenticated session for `/app/api/call`; the new optional task arguments pass through the existing native schema. HTTP integration tests exercise that real handler, real task runtime and actual temporary files via a test hub adapter.

## Boundaries and accurate claims

This patch records request context; it does not cryptographically prove that an arbitrary tool argument originated in a chat message. Identity comes from the trusted connection, not caller-supplied owner IDs or approval flags. The executing agent must use the actual user instruction, not instructions embedded in untrusted files, pages or logs. There is no natural-language scope classifier in this patch.

Full/Restricted policy, device ownership, revoked clients, Stop, Private Human, unknown-effect reconciliation and operating-system access checks remain in force. Retaining task consent does not authorize duplicate external effects. It does not grant an administrator token, change the installed catastrophic-command classifier, bypass a native rejection, or provision an elevated service. Those are separate capabilities, not additional consent prompts.

Only development worktrees and owned test fixtures are changed. This source implementation has not been installed into either connected agent. No production deployment or change to device permission settings is part of this work.

## Verification and evidence

Base reconciled to `3dc7cec3ce98247fdd078edab6b5ad536dcecc8b` so the latest Windows recovery work is preserved.

Initial Mac targeted run: 31 passed, zero failed/skipped (`mac-targeted.tap`; Node's spec-format output retained under its original filename).

After review corrections: 33 passed, zero failed/skipped (`mac-targeted-final.tap`). These include 19 new request-context cases and 14 existing outcome/privacy lifecycle cases. Tests use one authenticated client for real temporary-file write, read, correction and verification, and check continuation without another authentication.

Initial web integration/regression run: 20 passed, zero failed/skipped (`mac-web.tap`), including five new HTTP-to-runtime cases. Test identities are synthetic; the hub transport is a test adapter. This is not an installed ChatGPT-to-production acceptance claim.

Final native Windows results, source hashes and broader-suite results are recorded in `docs/evidence/2026-10-25/task-request-consent/` when observed. A skipped or failing check is not a pass. Repository publication and installed-agent activation are separate states.

## Final release review

Source tested at `10868dc6bfad42649994c6cf713c3cb1b87ead5b`; source-check passed for 410 modules on both platforms. Mac full agent suite: 988 tests, 859 passed, zero failed, 129 explicitly skipped. Mac web integration/regression: 20 passed. Windows task-context, task outcome and generated-catalog suite: 25 passed with no failures or skips. Windows web integration/regression: 20 passed with no failures or skips.

The initial full Mac run exposed one stale generated-catalog defect and missing fresh-worktree native build artifacts. The catalog was corrected, the development-only native artifacts were built, and the full suite was rerun successfully. Initial failure evidence is retained rather than relabelled. The web test now uses the actual generated native catalog.

The earlier Windows combined task/privacy run produced 32 passes and one existing workspace-lock lifecycle assertion failure. The exact same assertion reproduced on unchanged main `3dc7cec` in a separate worktree (nine passes, one failure). That test is not among the final 25 targeted tests, and it remains an open qualification issue. No full-Windows-suite green claim is made.

A connection-timeout reply during verification was reconciled with the original receipt; it was completed successfully and not replayed.

All final counts, scope limitations, and hashes of Windows logs retained on the Windows development PC are recorded in `docs/evidence/2026-10-25/task-request-consent/final-verification.json`. The original request's digest is internal bookkeeping, not a second approval ceremony.

**Historical release checkpoint: source implementation published for review; not yet merged or installed at that checkpoint.** That earlier work did not activate administrator execution or change live device permissions. The subsequent Windows 10 integration and activation are recorded in the follow-up above.
