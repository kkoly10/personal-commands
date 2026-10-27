# Owner-requested full administrator execution and local release

## Scope and authority
The owner explicitly requests continuing the October 27 implementation, using local CI/lint rather than exhausted hosted Actions, then merging and installing. The owner rejects product-level restrictions that prevent authorized full administration. This increment adds general exact-command administrator execution; the fixed safe maintenance helpers are conveniences, not a global command allowlist. Full Control remains the owner's mode, subject to actual Windows authorization.

No command-category denylist is added to the general administrator execution lane. Authentication, device identity, exact requested payload, replay resistance, observable effects, Stop/Private and rollback remain necessary mechanics, not a list of tasks the owner is forbidden to perform. No UAC/security setting or provider restriction will be bypassed. The older installed helper cannot authorize its own broader replacement; use only legitimate enrolled authority or one-time OS authorization.

## Plan
1. Reconcile the existing signed-job spike into the tested admin branch; preserve the installed Windows reliability fixes and all completed native tests.
2. Bind general execution to owner-authenticated cloud dispatch, exact device and operation, short-lived signed ticket, executable SHA-256, canonical arguments, working directory and deadline. Keep signer private; expose no credential in logs or model-visible arguments. Close downgrade, replay, mutable executable and stale ACK gaps before release.
3. Wire the source API, durable dispatcher, native runtime and protected broker, including rollback-safe helper update assets. Old deployments and helpers refuse unsupported commands before effect, without manufacturing an elevated token.
4. Run local syntax/pinned-dependency checks, full agent/cloud tests, disposable PostgreSQL dispatch tests, real Windows parser/ticket/process/installer tests and adversarial invalid-signature/replay/Stop/readback tests. Source-only or skipped checks do not count as native/admin success.
5. Build exact complete candidate and retain prior release. Merge after local acceptance. Install the ordinary agent using the first-party staged updater; update the protected helper through legitimate administrative authorization. Independently verify selected installed source, connection, helper authority, real elevated canary effect and original release retention. Do not claim complete admin availability if the protected setup has not occurred.

## Preimplementation challenge
- A user-writable queue or same-user signing secret would turn any local process into an administrator. Reuse the protected cloud-signed exact-job contract, not an unsigned generic privileged shell.
- The spike binds executable path but not bytes. Require SHA-256 verification under a held read handle before native execution, reject redirected/untrusted dependency substitution where applicable, and state the remaining DLL/script-authoring responsibility for full admin commands.
- Full admin code can itself edit controls; Stop is an operational control, not a sandbox against intentionally authorized administrator code. Do not claim otherwise.
- Replays must return the original receipt without minting a later ticket or re-running a command. Lost acknowledgements must preserve uncertainty.
- Upgrading the normal agent alone is not upgrading the separately protected helper. Both source and installed capability checks must remain truthful.
- Replacing the last network path cannot have zero transport interruption. Recovery must outlive the requesting worker; execution and reconnection require independent verification.
- Avoid regressing Mesh recovery, PowerShell module isolation, process ownership, startup TLS retry or earlier installer fixes during reconciliation.
- Hosted quota exhaustion is not a reason to wait for or disable repository protections. Preserve local evidence and use the owner's explicit merge authorization without manufacturing passing hosted results.

## Evidence
Implementation in progress. No new live capability, merge or installation claimed yet.

## Local release checkpoint
The owner-authorized general `system.admin.exec` lane is implemented without a command-category allowlist. It requires exact executable SHA-256, arguments, optional working directory and optional hash-bound input files. The existing typed maintenance helpers remain conveniences rather than a ceiling on Full Control. General administrator code is not claimed to be sandboxed.

Adversarial fixes include cloud/agent identical argument validation; executable/input bytes held against write/delete while used; protected nonce consumption and cross-owner binding; unknown receipts on lost launch acknowledgement; independent broker supervision; malformed/string-boolean consent refusal; and explicit ordinal UTF-8 BOM handling. A culture-sensitive BOM check initially removed the opening brace of ordinary JSON, and the native interoperability test caught it. That defect was corrected and the actual native suite rerun.

Final local source CI completed 2026-10-27T21:00:28Z: agent lint/syntax plus 1,282 tests (1,077 pass, 205 skipped, zero failed); cloud 410 tests (398 pass, 12 skipped, zero failed). Skips are not passes. Actual Windows native suites completed at 20:47:55Z: 19 passed, zero failed, zero skipped. They cover real PowerShell/RSA interoperability, exact payload locks, native ProcessHost working directory, standard-token refusal, live read-only network observations, and owned-process supervision. They are not yet proof of a live elevated administration effect.

Local disposable PostgreSQL migration verification: seven checks passed, including exact production baseline, forward application, repeat application, owner/ACL/search-path preservation, exact rollback, repeat rollback and unrelated-definition drift refusal.

## Production database increment applied
Migration `personal_commands_owner_signed_admin_jobs` was applied through the connected Supabase account to project `gotyqamdmjxadntkvhkk`. This is the existing shared transport database, not a newly created project. Only four nullable columns on `pc_connection.requests` and the guarded `public.pc_connection_dispatch(text,text,jsonb)` definition changed. The prior function-definition MD5 was c0e455db2799126836668ccebc62b8a5; verified new function-body MD5 is fc9c5d87569f3b60c5cc30d3cc74d18e. Post-change checks found all four devices recently online, the same dispatcher ACL, the same 128 public tables, and unchanged other-public-function aggregate MD5 2abe237961c17cbc1905ea5fd42cfc38. The migration remains backward compatible with ordinary existing agents; signed jobs cannot execute without both cloud signer and enrolled helper trust.

## Release qualification at this checkpoint
Source is ready to merge based on the owner's explicit local-CI instruction. Hosted Actions quota is not a release test result. Cloud signer provisioning requires the Vercel connector's legitimate team-access grant; a grant request was presented to the owner. No private signing key has been printed, placed in source, copied to an ordinary queue, or claimed installed. The protected helper still needs legitimate administrator authorization once. Normal-agent staging/installation and independent reconnect verification are the next execution steps. A normal-agent upgrade alone must not be reported as granting elevated authority.
