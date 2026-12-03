# Kocre managed computer enrollment

## Scope and release state

This is the delegated integration contract for the Kocre customer-to-computer trial, implemented from base `4c8fe0846e9e402f104846b35afeae16abf5321a` and published as Personal Commands source `8be1a6c910e35e6c8ba936896a43eb07eb6bc61b` through PR 160. The hub and Kocre deployments are READY. The [hosted qualification evidence](evidence/2026-12-03/kocre-managed-enrollment/hosted-qualification.json) records normal internal customer setup, exact lost-response enrollment recovery, a finite operator-approved grant, two direct diagnostics, one actual Atlas customer health job with native/Kocre receipt hash correlation, and successful customer/provider offboarding. After revocation, capabilities and new work were refused before request creation; all four prior receipts remained valid. The isolated runtime is closed. Installed fleet delivery, a fresh Windows trial and a compatible signed public installer remain separate open gates.

The first policy is **`kocre-health-diagnostics-v1`**, permitting only `system.health {}` and `system.info {}`. It is an internal QA qualification. There is no general shell, arbitrary file access, GUI authority or commercial monitoring claim. Existing owner behavior, `pcs_v1_` static grants, endpoint credentials, native Full/Restricted, Stop/Private and update ownership remain intact.

The final independent readback at `2026-12-03T08:35:43.446Z` confirms the original three owner identities and dispatcher fingerprint remain intact, the QA binding/enrollment are revoked, four historical endpoint requests are complete, and the internal organization is still commercially unready. Local native and hosted evidence are separate from broader CI: run `47064057260` passed cloud/native-Mac test checks but failed its npm audit and Linux portable test step. The [CI attribution evidence](evidence/2026-12-03/kocre-managed-enrollment/ci-release-review.json) verifies five relevant dependency/browser/test blobs are unchanged from the pre-enrollment baseline; no enrollment regression was identified in those failures. Existing dependency findings and the source-supported, not yet Linux-reproduced browser teardown race remain open. No dependency change or CI/public release gate closure is included here.

## Integration identity

The hub accepts a separate `pci_v1_` credential containing 32 random bytes encoded as 43 base64url characters. Its SHA-256 is configured in `PC_INTEGRATION_GRANTS_JSON`:

```json
{
  "version": 1,
  "integrations": [
    {
      "id": "kocre-production",
      "tokenSha256": "<64 lowercase hexadecimal characters>",
      "expiresAt": "<UTC ISO timestamp>",
      "policies": ["kocre-health-diagnostics-v1"]
    }
  ]
}
```

Integration IDs use `[a-z0-9][a-z0-9_-]{0,79}`. A replacement credential retains the same integration ID, so it does not create a fresh namespace for revoked enrollments. The integration credential stays in Kocre's backend. The installer receives neither this credential nor the hub owner's credential.

## Backend routes

All routes use JSON POST and `Authorization: Bearer pci_v1_...`. UUIDs are lowercase canonical strings. Times in the wire protocol are integer Unix milliseconds. Unknown fields are rejected.

| Route | Request fields |
| --- | --- |
| `/integrations/enrollments/issue` | `requestId, organizationId, enrollmentId, invitationHash, label, platform, expiresAt` |
| `/integrations/enrollments/status` | `organizationId, enrollmentId`; optional `invitationHash` |
| `/integrations/enrollments/grant` | `requestId, organizationId, enrollmentId, deviceId, policyId, expiresAt, expectedRevision` |
| `/integrations/enrollments/revoke` | `requestId, organizationId, enrollmentId` |
| `/integrations/capabilities` | `organizationId, enrollmentId, deviceId` |
| `/integrations/call` | `organizationId, enrollmentId, deviceId, requestId, tool, args` |
| `/integrations/receipt` | `organizationId, enrollmentId, deviceId, requestId` |

The hub does not expose an integration-wide owner device list. Status and execution require the exact integration/organization/enrollment tuple. A grant can bind only the device created by that tuple's invitation; existing owner devices cannot be adopted through this contract.

Issue, status, grant and revoke return the same nonsecret status object:

```text
version: 1
integrationId, organizationId, enrollmentId
issueRequestId, invitationHash, label, platform
phase: invited | consumed | expired | revoked
expiresAt, createdAt, consumedAt, revokedAt
device: null | {id, label, platform, hostname, status, lastSeen, capabilities}
grant: {policyId, revision, expiresAt, revokedAt, active}
```

Unconsumed rows have no device or grant. `grant.revision` starts at zero and increments once for each new grant mutation or first revocation. Repeating the same request ID and exact payload returns current status without another mutation. A changed payload under an old request ID is rejected. A grant requires the current `expectedRevision` and cannot outlive seven days or the integration credential. Invitation expiry is bounded to 24 hours and the integration credential.

**Revocation is permanent.** It records a tombstone even when an issue request has not arrived yet. Such a pre-issue tombstone has null issue metadata and phase `revoked`; its organization and enrollment IDs remain exact. A late issue, consume or new grant cannot revive it. A replacement installation uses a new enrollment ID.

Status includes the original hash and expiry. Kocre can compare its independently derived invitation hash and refuse a stale setup download after secret rotation. It must revoke the old enrollment before deliberate replacement. Neither normal status nor the database stores the raw invitation.

## Invitation and protocol 2 endpoint handoff

Kocre derives a 43-character base64url invitation with a dedicated backend HMAC secret, an explicit protocol domain, the organization ID and immutable enrollment ID. It stores the resulting hash, original expiry and stable issue request before contacting the hub. An uncertain response reuses those values.

The private `connection.pcdevice` download contains exactly:

```text
protocolVersion: 2
url: HTTPS hub origin
invitation: 43 base64url characters
organizationId, enrollmentId, platform, expiresAt
```

The endpoint creates a random device UUID, attempt UUID and random 32-byte device bearer, and durably saves the exact enrollment request with that bearer **before** dispatch. Windows protects it with DPAPI; the POSIX record is private mode 0600. Existing established connections are preserved. A different customer invitation requires a separately qualified adoption flow; this contract cannot silently replace ownership.

`POST /enroll/managed` is authorized by possession of the one-use invitation and accepts exactly:

```text
protocolVersion: 2
invitation, organizationId, enrollmentId, attemptId, deviceId
tokenHash: SHA-256 of the endpoint's privately saved bearer
platform, hostname, capabilities, tools
```

The response contains exactly `protocolVersion, integrationId, organizationId, enrollmentId, attemptId, deviceId, platform, consumedAt`. It never contains the endpoint bearer. The hub atomically records the invitation's exact consume fingerprint, device association and result. An exact retry after a lost reply recovers the original result, including after invitation expiry. A changed device, attempt, bearer hash or metadata is rejected. Revocation or removal/expiry of the integration prevents recovery. An existing device UUID is rejected without consuming the invitation.

The endpoint must replay its saved request bytes rather than regenerate tools or hostname after an interruption. Once the result is verified and its new connection is durably saved, it can remove the pending private attempt record. A visible download does not prove installation or enrollment.

## Execution and offboarding

The backend call path reuses `ConnectionStore.call`, the original queue and endpoint receipts. Its principal is SHA-256 of compact JSON `['pc-managed-enrollment-v1', integrationId, organizationId, enrollmentId]`; the caller cannot supply it. The new SQL dispatcher checks the current grant and enqueues in one transaction. Request deadlines are capped to grant and integration expiry, so a queued diagnostic cannot start after its grant expires.

Receipt lookup uses the unchanged owner dispatcher for a nonrevoked endpoint, retaining its timeout reconciliation even after the endpoint stops polling. Expired queued work becomes `not_started`; expired dispatched work becomes `unknown`. After an owner-level device revocation, only the exact enrollment's historical receipt remains directly readable, with no device reactivation.

Grant, submit and revoke serialize on the enrollment then device. Revocation cancels queued work of this exact principal. An already-dispatched native operation may finish; its receipt remains available to reconcile the outcome. Revocation does not claim to undo a completed effect or destroy the customer's independent Personal Commands identity. Fresh grants and calls are blocked after the tombstone.

Capabilities return the native catalog restricted to the two diagnostic tools, with `catalogSource`, `catalogSha256` and a scoped expiry. Call and receipt results retain the existing admin-call/receipt shapes. Native permissions and local Stop/Private still apply.

## Errors and decisive verification

Known business failures return explicit 4xx codes and `effectOutcome: not_started`. Database timeout/unavailability during a possible write returns 503 with `effectOutcome: unknown` and its request identity when available. Reconcile or replay the exact saved request; do not generate another enrollment or credential on ambiguous failure. No intentional business failure uses a serialization-retry SQLSTATE.

The focused tests cover strict delegated routes, exact tool inputs, raw-secret absence, tenant-bound principals, expiry during parsing, real PostgreSQL invitation consumption/replay, wrong-tenant and existing-device rejection, pre-issue tombstones, grant revision/replay, queued cancellation, running receipt preservation and deadline expiry. Native Mac/Windows, actual HTTP entrypoint and fresh installed trial outcomes belong in the release evidence. The existing selected unsigned Windows development download does not establish that protocol 2 is installed.

## Operator release procedure

For the December 3, 2026 release, the verified transport project is **`gotyqamdmjxadntkvhkk`**, named **rental-software**, at `https://gotyqamdmjxadntkvhkk.supabase.co`. The authorized read-only preflight found the actual `pc_connection` schema, 63 device records, the three expected nonrevoked Mac/Windows identities, and 4,913 request records. Those counts are observations, not fixed release prerequisites; normal owner work remains live.

The observed owner `pg_get_functiondef` SHA-256 is `07b7e20592ac1ea525abee6aec244242fd0e3a6275c00f3dbc9457f42dbcb6e2`. Its observed full `pg_proc` metadata SHA-256 is `104262707504c60c7ab67e9b619b5690c96a11b67925b66b0fbd351f4d798ceb`. The function body exactly matches the repository dispatcher used by the native SQL fixtures. Reconfirm the target and these facts immediately before the release; do not substitute another project with a similar name.

1. Resolve the exact configured device-transport database from the authorized hub environment. Verify it contains `pc_connection.config`, `devices`, `invitations`, `requests` and `public.pc_connection_dispatch(text,text,jsonb)`. The workspace Auth database and Kocre application database are separate targets. A project name alone is not identity proof.
2. Read the owner dispatcher fingerprint without selecting transport credentials:

   ```sql
   select encode(sha256(convert_to(
     pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure),
     'UTF8')), 'hex') as owner_dispatcher_sha256;
   ```

3. Generate a new private wrapper file from the exact reviewed source:

   ```text
   node cloud/connection/scripts/prepare-managed-enrollment-release.mjs \
     --owner-dispatcher-sha256 OBSERVED_SHA256 \
     --out NEW_ABSOLUTE_SQL_PATH
   ```

   The generator pins the migration SHA-256, refuses a changed source or existing output file, writes mode 0600 and reports the source/wrapper fingerprints. It contains no transport credential. It does not execute SQL.

4. Execute that exact wrapper through the already-authorized native administration connection:

   ```text
   supabase db query --linked --project-ref gotyqamdmjxadntkvhkk --file guard.sql --output json
   ```

   The wrapper uses one repeatable-read transaction, a 1.5-second lock timeout and a 10-second statement timeout. Its explicit table locks are ACCESS SHARE, allowing normal heartbeat/request DML. PostgreSQL may briefly require stronger locks while establishing the new foreign key; timeout means inspect and retry the same reviewed release when the ordinary operation completes, without cancelling owner work.

   The guard rejects a wrong schema/dispatcher, missing transport shape, or any pre-existing managed-enrollment objects. It compares existing transport row fingerprints, namespace/table metadata and complete existing function metadata including ownership and ACL. Repeatable-read snapshots exclude concurrent unrelated writes while still exposing any changes made by the release transaction. The new foreign key's internal referential triggers are the only allowed additions to existing device-table triggers. Old dispatcher source, credentials, invitations, endpoint identities and request records are not modified.

5. Require the post-commit receipt to show the pinned migration hash, `committed: true`, `ownerDispatcherMatches: true` and preservation of the existing state. Keep the exact deployment/source and database receipt in the release evidence. The wrapper reloads the PostgREST schema cache but does not modify provider migration history; record history only through the project's verified release convention. It must never repair unrelated history.
6. Configure the new hash-only `PC_INTEGRATION_GRANTS_JSON` and deploy the compatible hub routes. Preserve the existing owner, transport and static-service settings. Configure Kocre's separate enrollment token, stable integration ID and HMAC secret on its backend. Enable the internal trial before public customer setup. Qualify a protocol-2 runtime/installer before offering its download.

On a failure before COMMIT, the candidate transaction rolls back. A lost response is uncertain: inspect the exact new tables/functions and deployment evidence before another action. The wrapper deliberately refuses pre-existing state instead of silently overwriting a partial or already-applied release. Existing enrollments and issued secrets must be preserved when investigating that state.

## Bounded isolated Mac runtime qualification

`cloud/connection/scripts/qualify-kocre-managed-runtime.mjs` supports one internal source-runtime check for organization `4650f892-80da-404c-a17a-0b1e10ea5eb1`, integration `kocre-production`, and `https://personal-commands-connection.vercel.app`. Run its native fixture first:

```text
node --test cloud/connection/tests/managed-runtime-qualification.test.mjs
```

The two native cases use the actual companion and AgentRuntime with a local transport fixture. They do not contact hosted services. A Linux skip does not satisfy this native gate. Windows private-ACL qualification is explicitly pending; the live CLI refuses Windows for this first check.

Prepare a new, canonical absolute directory owned by the current Mac user, mode 0700, outside installed endpoint state. Place the exact customer-downloaded protocol-2 file at `QA_DIR/connection.pcdevice`, mode 0600. Before the first run, this directory may contain only that file and an optional `integration.json`; keep command logs outside it until initialization. The script creates its own connection state, runtime state, protected empty filesystem root and durable `qualification.json`. It never reads or replaces the installed endpoint identity, writes Full/Restricted preferences, or installs a service.

```text
node cloud/connection/scripts/qualify-kocre-managed-runtime.mjs enroll \
  --qa-dir /absolute/private/qa \
  --connection /absolute/private/qa/connection.pcdevice
```

Enrollment discards the first successful hub response after saving its metadata fingerprint, then proves that `connectCompanion` recovers the same saved device/attempt/secret. Preserve the directory on any uncertain failure; reuse the same file and IDs. Next, reconcile this enrollment in Kocre and authorize its diagnostic scope through the existing operator flow. The script cannot issue that grant.

For probe mode, create `QA_DIR/integration.json`, mode 0600, through the authorized private credential workflow. Its exact fields are `version: 1`, `url`, `integrationId`, `organizationId`, `enrollmentId`, and `token`; the context must match the target above and the actual handoff enrollment. The token must be a dedicated `pci_v1_` integration credential. Never paste it into a command argument, source, log or output. No owner/static-service credential is accepted.

```text
node cloud/connection/scripts/qualify-kocre-managed-runtime.mjs probe \
  --qa-dir /absolute/private/qa
```

Probe requires the exact active diagnostic grant with at least 90 seconds remaining. It starts the real companion in enforced Observe mode, denies every other advertised tool, and rejects queued jobs outside the two durably recorded request IDs and tenant principal. `system.health` and `system.info` run through the real hub queue and DeviceWorker. Evidence compares locally produced result fingerprints with authenticated hub receipts; output contains only context, hashes and bounded nonidentifying summaries. A repeated probe reconciles prior receipts and reports `nativeExecutedThisRun: false` rather than submitting another call. Normal work is bounded to 65 seconds, with a 90-second hard process limit and runtime shutdown. Retain private state and disconnect the exact enrollment through Kocre afterward. Passing this check does not qualify an installer, reboot recovery, a fresh Windows computer, or commercial readiness.

## One bounded Atlas customer request

The [separate Atlas QA worker](../cloud/connection/scripts/serve-kocre-managed-diagnostics.mjs) preserves the direct probe and its saved request IDs. Its [native fixture](../cloud/connection/tests/atlas-diagnostic-server.test.mjs) and the updated qualifier passed 12 native Node 24 tests with zero skips or failures; exact file and log hashes are in [native qualification evidence](evidence/2026-12-03/kocre-managed-enrollment/native-qualification.json). The normal customer Atlas helper passed six native fixtures. The actual hosted customer request then passed at `2026-12-03T08:31:32.543Z`: one message, one job, two nonmutating diagnostic operations, matching native/Kocre result hashes, a closed runtime, and `HEALTH_OBSERVED` with the ticket awaiting customer confirmation. Customer disconnect and provider refusal/no-new-request checks passed afterward at `2026-12-03T08:34:02.952Z`.

```text
node --test cloud/connection/tests/atlas-diagnostic-server.test.mjs
node cloud/connection/scripts/serve-kocre-managed-diagnostics.mjs --qa-dir /absolute/private/qa
```

Use the same private directory that already passed live enrollment and direct probe. The worker requires at least 150 seconds remaining on the recorded health grant, pins the exact internal QA enrollment/device/principal, and never reads the integration token or calls an integration/owner API. It publishes a `ready` JSON event after its one-shot health/info budget is durable and the actual companion announcement succeeds. Start customer online verification and the normal Atlas message immediately after readiness; its work window is 125 seconds and its hard process limit is 150 seconds.

Only `system.health {}` followed by `system.info {}` is admitted, once each. A foreign principal, unexpected tool/args, reused direct-probe ID, duplicate tool or wrong order fails before native execution. Each claim is durable before the real DeviceWorker receives it. Exact private result packets are durable before upload; the existing worker may retransmit an identical packet once after acknowledgement loss. A stopped/interrupted ledger cannot create another session or reopen its tool budget. A completed rerun returns historical evidence without executing anything.

`atlas-diagnostic-session.json` retains private claims and exact packets beside the QA identity. `atlas-diagnostic-receipt.json` exposes only context, observed request IDs, bounded summaries, canonical result hashes, acknowledgements and runtime-closure status. Copy only that redacted receipt into repository evidence. Compare both UUIDs to `technician_operations.pc_request_id` and both hashes to the normalized `technician_operations.receipt.result` objects; the canonical hash recursively sorts object keys and preserves array order. Also verify Atlas's job decision and ticket state. A health observation alone should remain awaiting customer confirmation and must not be labeled a resolved repair. Then complete customer disconnect and verify the provider tombstone and rejection of new work before closing this internal trial.
