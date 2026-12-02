# Kocre scoped service authorization — December 2, 2026

## Status and purpose

Source candidate based on Personal Commands main commit `84eac9157051fe5e2ec395cdc3abd8f686061935`. The focused local HTTP authorization suite passes 13/13 tests; the existing ConnectionStore suite passes 9/9. Independent review reproduced 22/22. Native Mac HTTP qualification passes 13/13 with matching source hashes. Sparse pinned-source documentary validation passes with zero errors. Cloud deployment and the hosted Kocre managed-file qualification remain separate acceptance steps below.

This change gives Kocre an app-owned credential without transferring the owner's credential or using ChatGPT connector credentials. It adds a separate, intentionally narrow service principal. Existing owner authentication, device enrollment, native controls, owner Full Control and request receipt semantics remain unchanged. No installed Mac or Windows agent update is needed.

## Published files

- `cloud/connection/api/index.mjs`: intercept service-prefixed credentials before public enrollment or owner routes.
- `cloud/connection/src/service-grants.mjs`: strict grant parsing, principal derivation and restricted HTTP endpoints.
- `cloud/connection/tests/service-grants.test.mjs`: isolated HTTP boundary and owner compatibility tests.
- This document, `docs/SCOPE-CHANGE-REGISTER.json` (SCOPE-085), and an appended `kocreScopedServiceAuth20261202` entry in `docs/ROADMAP-STATUS.json`.
- Native and documentary qualification records under `docs/evidence/2026-12-02/`.

No SQL, device runtime, shell policy, browser tools, fleet release or legacy owner configuration is changed.

## Credential and grant contract

The Kocre server stores `KOCRE_PC_ORIGIN` and `KOCRE_PC_SERVICE_TOKEN`. The latter must be `pcs_v1_` followed by the base64url encoding of 32 random bytes (43 characters). It is server-only and must never be returned to a client, logged, placed in a ticket, or committed.

The PC cloud service stores `PC_SERVICE_GRANTS_JSON`. It contains only the lowercase SHA-256 hash of the complete bearer token. The first grant expires after seven days; any future expiry requires an explicit operator update. Missing or malformed grant configuration fails closed for service credentials and leaves the existing owner path intact.

Synthetic example; placeholders below are not valid credentials:

```json
{
  "version": 1,
  "grants": [{
    "id": "kocre-qualification-mac",
    "tokenSha256": "<SHA-256 of the complete service bearer, 64 lowercase hex characters>",
    "expiresAt": "<ISO UTC timestamp>",
    "devices": [{
      "deviceId": "944ba56a-aa36-4e55-90d5-e3c143c5f5d5",
      "tools": [
        { "name": "system.health", "exactArgs": {} },
        { "name": "system.info", "exactArgs": {} },
        { "name": "filesystem.info", "exactArgs": { "path": "/Users/komlankouhikocrecyolympe/kocre-qa/managed-config.json" } },
        { "name": "filesystem.read", "exactArgs": { "path": "/Users/komlankouhikocrecyolympe/kocre-qa/managed-config.json", "encoding": "base64" } },
        {
          "name": "filesystem.write",
          "exactArgs": {
            "path": "/Users/komlankouhikocrecyolympe/kocre-qa/managed-config.json",
            "content": "{\"mode\":\"healthy\",\"source\":\"kocre-qualification\"}\n",
            "overwrite": true
          },
          "operationId": "kocre-managed-file-restore-v1"
        }
      ]
    }]
  }]
}
```

The example's managed content has exactly one final newline. Tools are allowlisted individually; a grant cannot introduce shell, UI, enrollment or arbitrary new tools. Each provided argument must match the grant's exact value and no extra argument is accepted. File paths must be absolute without control characters or dot/dot-dot segments. Managed content is bounded to 8 KiB. The only variable write argument is an operation ID matching `kocre-<UUID>-managed-file-restore-v1`; this is a fixed source-defined pattern, not a grant-provided regular expression.

Grant version 1 limits configuration to 128 KiB, 16 grants, 16 devices per grant and the five supported tool identities. Grant IDs, token hashes, device IDs and per-device tool names must be unique. A scoped credential never falls through to public enrollment or owner routes, including when malformed, unknown or expired. The owner credential still takes precedence if it happens to share the prefix.

## Permitted HTTP surface

| Endpoint | Service behavior |
| --- | --- |
| `GET /admin/devices` | Only non-revoked granted devices; projected status/identity and allowed capability names. |
| `POST /mcp/hub` | Only JSON-RPC `tools/call` for `devices.capabilities` on a granted device. Native announced tool schemas are filtered to the grant. A fallback catalog is rejected. |
| `POST /admin/call` | Exact granted device, tool and arguments, with validated request UUID. The principal is derived from the service bearer hash. |
| `POST /admin/receipt` | Exact granted device and request UUID, using the same service principal. |
| All other paths/methods/MCP tools | Denied before the owner/public endpoint can run. |

No general MCP initialization, `tools/list`, owner tools or remote desktop interface is offered to this service credential. The Kocre adapter calls the narrow native-capability route directly. Query strings cannot widen authority: only the exact Vercel `path` rewrite parameter is accepted; `?tools` and arbitrary parameters are rejected.

The returned native catalog preserves native schemas and annotations. Additional scope metadata contains only the grant ID, expiry, device ID and allowed tool names. It does not expose granted argument values or managed file contents. A service token cannot call a tool merely because it is present in the native catalog.

## Principal, replay and uncertain outcomes

The principal is the lowercase SHA-256 of the complete service bearer, consistent with the Kocre adapter. An omitted caller principal is derived server-side; a provided different principal is rejected.

The unchanged `ConnectionStore.call` submits a request before polling. The pinned `cloud/connection/schema.sql` submit branch rejects an existing request UUID if its device, principal, fingerprint or tool differs (`DEVICE_REQUEST_ID_CONFLICT`, lines 149–160). Its explicit result/receipt branch rejects a mismatched supplied principal (`DEVICE_REQUEST_OWNER_MISMATCH`, lines 185–188). Consequently a guessed owner or another service request UUID cannot expose its result through a successful scoped submit or receipt.

Native Stop, offline, pending and uncertain receipts retain their existing meanings. The service layer does not retry calls or silently select another device. Authorization rejections report `effectOutcome: "not_started"`; a timeout or an already-dispatched operation must not be represented as that kind of rejection. The client must reconcile the same request UUID before considering another effect.

Expiry is checked during authentication and again before dispatch after body parsing. It prevents new effects, but cannot undo work that already started. Receipt access also requires an active grant. Rotate or remove a credential only after accounting for unresolved operations; token rotation changes the principal, so the replacement credential cannot read the prior principal's receipts. For urgent revocation, stop new dispatch immediately and have the owner reconcile remaining work.

## Verification

Local focused command:

```sh
node --test cloud/connection/tests/service-grants.test.mjs cloud/connection/tests/store.test.mjs
```

Observed: 22 tests, 22 passed, 0 failed, 0 skipped. This includes thirteen actual local HTTP entrypoint tests with synthetic credentials, real service authorization and controlled store fixtures, plus nine existing store tests. The store/native actions and unrelated owner services are mocked at the boundary; this count is not a hosted or device-effect claim.

Covered cases include wrong target, path traversal spelling, extra arguments, incorrect content/overwrite, unapproved tools, invalid operation IDs, spoofed principal, unknown/malformed/expired service tokens, expiry during body read, denied enrollment/owner administration/other MCP tools, query scope expansion, failed native capabilities, owner receipt isolation, native Stop propagation, no retry after an uncertain call and existing owner/device/enrollment compatibility.

Native Mac HTTP qualification: **13/13 passed**, zero failures or skips, on Node v26.7.0 / darwin arm64 at 2026-12-02T23:46:28.265Z. The exact test source and two unchanged import dependencies were placed only in `/Users/komlankouhikocrecyolympe/kocre-qa/scoped-auth`; all five source SHA-256 hashes matched the candidate. The tests use synthetic tokens and localhost mock transport. They did not touch the managed-config fixture or installed PC runtime. Evidence: [native Mac test result](evidence/2026-12-02/kocre-scoped-auth-native.json), request `6d89c711-a3ef-4f2b-b403-0ce5955dba63`.

Documentary integrity: **passed in sparse pinned-source mode**, not a full on-disk checkout run. The unchanged `agent/scripts/check-roadmap.mjs` validator ran against 52 authentic source blobs, each verified against its pinned Git blob hash. A complete 3,811-entry Git tree from the base commit supplied 196 path-existence checks for files absent from this small source bundle. Both baseline and candidate returned zero errors: 61 workstreams, eight gates, 1,169 preserved source fragments and 164 document links. Historical scope records and feature statuses were compared and remain unchanged. This is a new scoped-auth record, not closure of earlier product or commercial gates. Evidence: [documentary result](evidence/2026-12-02/kocre-scoped-auth-documentary.json).

Hosted PC deployment: **not performed by the source author**. Hosted Kocre fixture proof: **pending**. A successful hosted proof must show authenticated grant filtering, an authorized exact managed-file restoration and a separate fresh file readback. Local test results alone are insufficient.

## Release and rollback

1. Review the exact source manifest and native evidence; verify the unchanged principal-isolation SQL contract on the deployed service if its database differs from main.
2. Configure the new scoped grant only on the intended PC environment and the corresponding bearer only on the intended Kocre server environment. No owner token transfer or connector credential reuse.
3. Deploy the PC cloud candidate and Kocre adapter together as coordinated service changes. Existing owner traffic must still pass the compatibility smoke checks.
4. Run the synthetic fixture qualification with the named Mac and exact file. Preserve request IDs, receipts and independent readback evidence; do not claim broader remediation capability.
5. To disable the integration, remove/expire the scoped grant and disable the Kocre binding. Reconcile any uncertain operation under the original principal or owner recovery; do not blindly replay a write.

Deployment authorization, secrets provisioning and the final hosted acceptance are owned by the coordinating release task. This document contains no actual credential or credential hash.
