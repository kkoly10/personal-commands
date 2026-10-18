# Trusted Owner activation repair — 2026-10-16

## Incident and observed state

A local owner entered the Mac password but Trusted Owner remained inactive. The live installed Personal Commands service continued operating in Developer mode, confirmed by a fresh health call for release `5c00aabc585b96927f924aeadc93cf3a2fc7b270`. No user credentials or password dialog contents were inspected.

The previous native helper generated a Secure Enclave private key guarded by user presence. Its post-enrollment signed-record check called `SecItemCopyMatching` on that private key with `LAContext.interactionNotAllowed=true`. That request may legitimately fail even after an earlier successful local authentication. The UI collapsed several post-authentication failure paths into one generic message. This is the leading code-level explanation, **not a proven record of exactly where the user's prior attempt failed**.

## Fix implemented in isolated branch

- A hardware-backed private key remains guarded by local macOS owner authentication for signing.
- An X9.63 P-256 public verification key is pinned to a ThisDeviceOnly Keychain item. Later status checks verify the signed record with that public key, without touching the authentication-gated private key.
- Native user-enrollment failures now distinguish key access/creation, signing, public-key mismatch, signed-record verification, and actual macOS authentication rejection.
- The owner control can detect a valid signed record from an earlier attempt and finish activation without requiring another password dialog.
- The native helper/GUI build and hash manifest cover the additional public verification source; GUI and native status must remain consistent.
- The standalone stdio test now distinguishes legitimate second-instance refusal (`DEVICE_AUTHORITY_BUSY`) from a broken server, instead of hanging while waiting for an already-exited process.
- Existing staging code now uses the actual running managed release's configuration as the next upgrade source and verifies rollback to that release. It refuses to silently downgrade an already owner-enabled installation.

## Verification

Compiled both native CLI and GUI locally. A Swift fixture generated an **ephemeral software EC P-256 key outside Keychain**, verified a valid signature and rejected an altered payload, old policy version and wrong host. It did not enroll an owner or access the actual Secure Enclave key.

**258/258 automated source tests passed**, zero failures, cancellations or skips, including all tunnel files. `npm run check` and `npm run roadmap:check` passed. The only test-harness correction concerned a standalone stdio runtime properly refusing concurrent ownership while the installed Mac service was running.

All tests above are source/fixture tests; **live Mac owner enrollment has not yet passed**. The original user-facing failure remains unresolved until a new repaired release is installed and macOS authentication is successfully completed locally.

## Remaining risks and adversarial considerations

- A Keychain-stored public verification key and an ad-hoc signed local app are not an independently anchored trust root against arbitrary malicious same-user code. The personal Trusted Host model must not be described as a commercial hardened sandbox.
- Existing previously created Secure Enclave key material may have different macOS Keychain application authorization after re-signing the owner app. The repair supplies explicit non-secret failure codes; recovery must require local owner authorization, never silent deletion or AI elevation.
- ThisDeviceOnly public-key pinning does not imply enrollment survives a Mac migration or every signature-identity change without validated migration.
- Native status must remain noninteractive, including after lock/sleep. Never force a background authentication prompt.
- Exact installed release verification, failure rollback and no cloud production mutation remain requirements for rollout.
- Real Full mode, reboot persistence, privileged cloud CLI and Vercel/Supabase/GitHub disposable operations have not been verified by the test suite.

## Next gate

Commit and stage the source. Perform an explicitly Developer-mode rollout with health/SHA verification and rollback. Then invite the owner to open **Personal Commands Owner.app** and complete macOS authentication directly. Verify `system.health` reports `mode=full`, `ownerTrustActive=true`, the expected installed SHA and unchanged emergency-stop policy. Do not try the password on the AI's behalf.
