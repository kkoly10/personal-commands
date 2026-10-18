# Trusted Owner activation failure — repair checkpoint
Date: 2026-10-15 local time (2026-10-16 UTC evidence)

## Reported issue
The owner completed the macOS password prompt, but Personal Commands remained in Developer mode. Live health verified `ownerTrustActive=false` on installed release `5c00aab`. The UI previously showed one generic failure for macOS authentication, Secure Enclave key generation, signature creation, record verification, and service restart.

**Do not infer an incorrect user password.** The failure stage was not recorded by that release, so the exact cause of the attempted activation cannot be proven retrospectively.

## Identified post-authentication risk in source
The old `checkSignedRecord()` queried the private Secure Enclave key with `LAContext.interactionNotAllowed=true`. Apple's Security/LocalAuthentication API can refuse access to a user-presence-protected key when interactive authentication is disabled. Such a failure can falsely invalidate an otherwise valid signed record.

The old private-key generation attributes also included `kSecUseAuthenticationContext`, which is a Keychain lookup parameter, not one of the documented key-generation attributes. This is a second plausible failure point. Both are source-level findings; neither was directly proven to be the particular failure in the owner's earlier attempt.

## Repair
1. The Secure Enclave **private** key remains hardware-generated with `privateKeyUsage + userPresence`. Creating/signing owner trust still needs legitimate owner authorization. Neither MCP nor an agent can sign or enable it.
2. After successful owner-protected signing, the app pins a matching **public** P-256 verification point as a nonsecret, this-device-only Keychain item. Routine `status` validates the signed record with that public key without requesting the private key or another password.
3. Public verification material uses `AfterFirstUnlockThisDeviceOnly` for a persistent personal agent that can check trust after screen lock. Private signing still requires owner presence. Trust cannot be evaluated before the device's first unlock after boot.
4. Public-key mismatch, missing record, malformed signature and host/policy mismatch all fail closed. A Desktop launch shortcut is resolved to the real installed app before the GUI locates its service.
5. Subsequent release staging reads the current managed installation's configuration rather than the stale legacy location; previous managed releases can be identified for rollback. Revocation removes the public trust anchor first, so old signed records cannot remain valid after successful revocation.
5. The native UI reports stage-specific, finite error codes without exposing passwords or Keychain contents. A valid prior signed record can finish the service activation without asking for the password again.
6. Release staging uses the configuration of the currently running managed release, not the legacy installation. It refuses an owner-enabled upgrade until signer migration is explicitly verified, rather than silently downgrading to Developer. Rollback can identify the previous managed release's SHA.

## Adversarial risk assessment
This-device-only public material is **not a commercial hard trust anchor** against arbitrary owner-account malware that can replace application-accessible Keychain state. The intended personal Trusted Host model is not a sandbox. A future signed, isolated local authority with protected enrollment/upgrade identity is required before commercial or hostile-local-code guarantees.

The public-key fix does not itself prove signed Keychain state survives an ad-hoc app re-sign, or that the first owner enrollment on this Mac succeeds. That must be tested through **one legitimate local owner interaction**; do not repeatedly attempt passwords without a distinct diagnostic error.

## Test evidence
- Swift ephemeral in-memory P-256 signing/verification fixture, with tampered payload, policy version and hostname negative cases. No persistent test key and no Keychain modification.
- Native owner binary and GUI compile successfully.
- 28 focused owner/installation regressions pass.
- 253 of 253 non-tunnel tests pass; this excludes only `tests/tunnel.test.mjs`.
- The first full run observed 256 passes and one cancelled tunnel test file after a roughly two-minute timeout. This was traced to a test harness waiting indefinitely after a correctly rejected parallel stdio agent encountered `DEVICE_AUTHORITY_BUSY`. The harness now handles early process exit and still checks the legitimate single-device boundary. Subsequent full unfiltered runs passed **258/258**, then **259/259 tests** after the additional AfterFirstUnlock guard, with no failures, skips, or cancellations. This fixes the test harness; it does not prove live tunnel outage recovery.
- Installed agent stayed at `5c00aab` in Developer mode during development and tests, with the kill switch inactive.

## Acceptance after staged deployment
- Verify installed release identity and reconnect/rollback.
- Owner opens first-party Desktop `Personal Commands Owner.app`, clicks Enable, and completes macOS authentication privately.
- UI reports either a precise stage code or verified Full success. No password or biometric is returned to AI.
- `system.health` and `policy.status` agree on `mode=full`, `ownerTrustActive=true`, and expected approved CLI capabilities.
- Private Human and kill switch tests remain effective; a user-selected revocation returns to Developer.
- After legitimate activation, continue Vercel Development, Supabase test scope and Git disposable remote tests, not production mutation.

## Defect tracking

F17 is recorded in FOUNDATION-FINDINGS.json and linked to AUTH-01 and CONN-02. Its root cause is not retrospectively proven; completion requires an actual local owner enrollment with evidence. The older findings F01–F16 remain tracked independently.
