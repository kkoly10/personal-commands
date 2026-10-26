# Windows administrator job ticket: isolated research checkpoint

This checkpoint defines and tests a cloud-issued ticket for one exact administrator job. It does **not** give the installed agent new authority. It changes no existing runtime, broker, database, tool registry, deployment, or installed computer. The current maintenance broker still supports only its protected fixed plans. Extending it requires a locally administrator-authorized installation.

## Observed system and failure boundary

- The cloud connection authenticates the owner, creates a durable request, and the device polls that request. `cloud/connection/src/store.mjs` and `cloud/connection/schema.sql` bind the request ID, device, principal, tool, arguments, fingerprint, and deadlines.
- The standard Windows agent enforces its Full Control, Private mode, emergency stop, and other policy checks when it receives work.
- The existing highest-run-level maintenance task has an administrator-protected action and code manifest. Its current broker accepts seven fixed plans. The request, lease, and ordinary agent state are writable by the signed-in user. Those fields alone cannot authorize a general administrator command: another process under the same user could forge them. The fixed plan allowlist presently limits that risk.
- Windows UAC and Task Scheduler do not allow a standard user process to silently replace or widen an administrator task. The current protected broker therefore cannot install its own broader replacement through the user-writable queue.

## Proposed exact-job contract

The owner-authenticated cloud route issues a short-lived RSA-SHA256 ticket. The existing runtime policy check occurs on the device after dispatch, and the protected broker must check the live local policy again. The ticket's signed claims bind one device ID, owner principal, durable request ID, tool name, canonical argument hash, request fingerprint, issue time, dispatch expiry, execution deadline, and random nonce. The ticket is transport metadata; it is never an AI-supplied tool argument. The signer stays in the hub. The broker pins only its public key and verifies the signature against the exact job it is about to execute.

`cloud/connection/src/admin-job-ticket.mjs` supplies the research issuer, verifier, and durable submission contract. Its `admin_submit` action is intentionally new: today's dispatcher rejects it before enqueuing anything. Using today's `submit` action would let an old dispatcher discard `adminTicket` while still queueing the privileged job. The dedicated action prevents that downgrade. The module is not imported by production routing.

The future `admin_submit` database transaction must:

1. Reuse the existing transport and live device checks, and verify the owner-authenticated caller path. Reject any direct or legacy `submit` of `system.admin.exec`.
2. Store the ticket and request row atomically, with the same request ID, device ID, principal, tool, arguments, fingerprint and deadlines. The ticket must not be taken from untrusted model arguments or a device-supplied field.
3. On an identical request ID replay, return the **stored original** ticket hash and job identity. Never replace the original ticket or extend its deadline. Reject a changed fingerprint, principal, device or tool.
4. Return `accepted:true`, `adminTicketStored:true`, `requestId`, `fingerprint`, `storedTicketSha256`, and `existing`. A new row's stored hash must match the proposed ticket. An unknown outcome or older response is not evidence of a committed ticket.
5. Return the ticket only on an authenticated poll by the target device. Do not expose it through ordinary result, list, catalog, logs, telemetry, or error responses. Remove it after the retention window without reopening a previously dispatched effect.

The future protected Windows broker must:

1. Receive the exact durable job and signed ticket from a local restricted agent relay. Recheck local Full Control, owner identity, Private mode, emergency stop, request deadline and lease at the privileged boundary. A forged queue file cannot supply or alter an accepted ticket.
2. Pin the expected public key and verify the signature over the original ticket bytes. Recompute canonical arguments and all source binding fields from the durable job. Reject absent, altered, expired, wrong-device, wrong-owner, wrong-tool, or unrecognized ticket versions.
3. Consume the nonce and record an operation receipt in an administrator-owned ledger before effect execution. Reconcile a repeated request by the original request ID and effect receipt; never blindly rerun a command after an acknowledgement loss. A crash between receipt reservation and effect needs an explicit unknown/pending state and readback.
4. Execute in a contained child process with an exact executable/arguments working-directory contract, bounded output, timeout, process-tree cleanup, and audit receipt. It must not open an interactive UAC prompt remotely or accept a PowerShell command string merely because it is signed. The ticket attests authorization for exact bytes; job validation still has to reject unsafe paths, user-writable executable substitution, and confused-deputy inputs.

The installed task currently uses an interactive user token. It does not establish unattended administrator operation before sign-in or across another user's session. That would need a separately reviewed service design and administrator-authorized installation.

## Adversarial pass

The first proposal used the existing `submit` action. Inspection showed an older dispatcher would ignore the new field and could still enqueue work. This checkpoint uses `admin_submit`; the old dispatcher rejects it. A test proves the old path never runs.

An idempotent submit can retain a previous ticket with a different nonce. An earlier draft reported the newly proposed ticket's hash, which could falsely attest the stored row. The current contract requires `storedTicketSha256` from the transaction and reports that original hash. A replay test covers it.

Further attacks to close before integration:

| Attack or failure | Required negative control |
| --- | --- |
| User-writable request, lease, PID, or owner hash forged | Protected broker rejects without a valid exact-job ticket and local policy state. |
| Replayed signed ticket or crash after ledger reservation | Protected ledger returns original receipt or unknown; effect is not run twice. |
| Ticket copied to another computer or request | Device, principal, request ID, fingerprint, nonce and deadline mismatch reject. |
| Arguments mutated after signature or executable swapped | Canonical hash and protected executable validation reject. |
| Cloud database commits but acknowledgement is lost | Query durable request/receipt by stable ID; never assume not started or blindly retry. |
| Broker public key or signer rotates | Versioned key ID and explicit overlap/revocation plan; old tickets expire, old broker cannot silently accept an unrecognized key. |
| Hub signer compromised | Stop issuing, rotate the pinned key through an administrator-authorized update, inspect receipts; do not treat ticket signatures as a substitute for local policy. |
| Prompt injection in requested task | Owner/runtime authorization and tool policy still apply before ticket issuance. |
| Owner account mismatch in a commercial workspace | Replace the current shared owner-token hash principal with a true tenant/account-bound identity before multi-tenant release. |
| Expired original ticket on idempotent replay | Return original request state and receipt; never mint a later ticket under the same request ID. |

## Execution sequence for an integrated version

1. Define the general administrator job schema narrowly enough for safe path/executable validation and useful repairs. Keep fixed DISM/SFC plans available. Add local source and policy tests.
2. Add the atomic SQL `admin_submit`/poll migration and owner-authenticated route. Reject privileged tool submissions through all legacy paths. Test replay, lost acknowledgements, concurrent submits, old dispatcher, and tenant separation.
3. Implement the protected Windows broker ticket verifier and administrator-owned nonce/receipt ledger. Test wrong signature, altered content, readback, crash-before/after-commit, Stop/Private, Full Control changes, timeout, session switch, and UAC boundary on an isolated Windows VM.
4. Stage an immutable signed release and rollback. Install the protected broker only with an actual administrator token. Verify source hashes, task ACL, live owner mode, exact command execution, and reconnection on the target device. Publish only after real installed acceptance.

## Evidence and limits

The isolated ticket tests cover exact binding, signature and expiry, forged fields, nonce replay, weak keys, idempotent stored-ticket identity, unknown submission, and old dispatcher rejection. The cloud suite and roadmap check are recorded with the checkpoint commit. No native PowerShell verifier, SQL migration, administrator install, or live elevated command has been run from this branch. Passing these JavaScript tests is not evidence that the existing Windows computer can execute a general administrator command today.

Microsoft references: [UAC](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/user-account-control/how-it-works), [Task Scheduler security contexts](https://learn.microsoft.com/en-us/windows/win32/taskschd/security-contexts-for-running-tasks), [task logon type](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-logontype-principaltype-element), [Windows Installer with UAC](https://learn.microsoft.com/en-us/windows/win32/msi/using-windows-installer-with-uac).
