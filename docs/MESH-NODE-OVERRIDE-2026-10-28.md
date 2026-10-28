# One-device MeshCentral node-pin migration — October 28, 2026

## Observed condition

After a verified native Windows 10 worker update and DPAPI credential provisioning, `system.health` reported `meshRecovery.code=LISTENING`, with a loopback-only 127.0.0.1:48790 listener. The existing `KocreRecoveryAgent` Windows service was running and connected to the MeshCentral server, yet the first authenticated cloud `mesh.recovery.call(system.info)` reported `MESH_NODE_OFFLINE`. The cloud was preferring a static node pin to dynamic discovery. Separate MeshCentral agent enrollments for the same hostname had previously been observed, and the old pin was no longer the active service node.

The original production `PC_MESH_RECOVERY_CONFIG` is a Sensitive Vercel variable and could not be decrypted via the authorized read interfaces. Do not rebuild or overwrite it from assumptions. This migration instead uses a separate Sensitive Production variable, `PC_MESH_RECOVERY_NODE_OVERRIDE`, for exactly one existing owner device.

## Validation

The override value has exactly four keys: `version:1`, `deviceId`, `groupId` and `nodeId`. It must match the configured group and a pre-existing device UUID. It cannot migrate a disabled device, introduce an unknown UUID, change any owner's user/state directory, override the origin, modify revocations, or reuse another device's node identity. The result is reparsed by the original strict Mesh config parser to verify canonical IDs and uniqueness. An absent override leaves the config unchanged; malformed overrides fail closed.

The separate production environment variable is server-only and Sensitive. Its contents are not embedded in the repository or in the PWA. The server's per-device HMAC, native Stop/Private/Full policy, and Mesh relay operator restrictions remain unchanged.

## Test and release evidence

- The new pure-test import failed on original source, then passed after adding the helper.
- 25 focused Mesh/override tests passed, zero failed.
- Complete cloud suite on pinned Node 24.15.0 passed 405, skipped 12, failed zero (417 total), including route, identity, browser and PostgreSQL regression checks.
- Production environment metadata confirms only the separate override variable was added; the existing Sensitive recovery configuration and credential variables were not modified.
- Cloud rollout, exact-node proof, read-only RPC, visual observation and effect readback are separate gates; tests are not provider acceptance.
- This is Personal Commands owner computing, not a commercial Kocre IT multi-tenant release.
