# Windows administrator job ticket: isolated research checkpoint

This isolated source checkpoint wires a cloud-issued ticket through the dispatcher, authenticated Windows runtime and a proposed protected broker. It does **not** give any installed agent new authority: the current owner broker supports only its protected fixed plans. The SQL migration is not deployed, the signer is not provisioned, and the new protected source is not enrolled. Installation requires a locally authorized administrator migration and native Windows acceptance.

## Observed system and failure boundary

- The cloud connection authenticates the owner, creates a durable request, and the device polls that request. `cloud/connection/src/store.mjs` and `cloud/connection/schema.sql` bind the request ID, device, principal, tool, arguments, fingerprint, and deadlines.
- The standard Windows agent enforces its Full Control, Private mode, emergency stop, and other policy checks when it receives work.
- The existing highest-run-level maintenance task has an administrator-protected action and code manifest. Its current broker accepts seven fixed plans. The request, lease, and ordinary agent state are writable by the signed-in user. Those fields alone cannot authorize a general administrator command: another process under the same user could forge them. The fixed plan allowlist presently limits that risk.
- Windows UAC and Task Scheduler do not allow a standard user process to silently replace or widen an administrator task. The current protected broker therefore cannot install its own broader replacement through the user-writable queue.

## Proposed exact-job contract

The owner-authenticated cloud route issues a short-lived RSA-SHA256 ticket. The existing runtime policy check occurs on the device after dispatch, and the protected broker must check the live local policy again. The ticket's signed claims bind one device ID, owner principal, durable request ID, tool name, canonical argument hash, request fingerprint, issue time, dispatch expiry, execution deadline, and random nonce. The ticket is transport metadata; it is never an AI-supplied tool argument. The signer stays in the hub. The broker pins only its public key and verifies the signature against the exact job it is about to execute.

`cloud/connection/src/admin-job-ticket.mjs` supplies the issuer, verifier, and durable submission contract. Its `admin_submit` action is intentionally new: today's deployed dispatcher rejects it before enqueuing anything. Using `submit` would let an old dispatcher discard `adminTicket` while still queueing the privileged job. The dedicated action prevents that downgrade. Source routing imports this module; no deployment occurred in this checkpoint.

The source `admin_submit` database transaction:

1. Reuse the existing transport and live device checks, and verify the owner-authenticated caller path. Reject any direct or legacy `submit` of `system.admin.exec`.
2. Store the ticket and request row atomically, with the same request ID, device ID, principal, tool, arguments, fingerprint and deadlines. The ticket must not be taken from untrusted model arguments or a device-supplied field.
3. On an identical request ID replay, return the **stored original** ticket hash and job identity. Never replace the original ticket or extend its deadline. Reject a changed fingerprint, principal, device or tool.
4. Return `accepted:true`, `adminTicketStored:true`, `requestId`, `fingerprint`, `storedTicketSha256`, and `existing`. A new row's stored hash must match the proposed ticket. An unknown outcome or older response is not evidence of a committed ticket.
5. Return the ticket only on an authenticated poll by the target device. Do not expose it through ordinary result, list, catalog, logs, telemetry, or error responses. Remove it after the retention window without reopening a previously dispatched effect.

The proposed protected Windows broker source:

1. Receives the exact durable job and signed ticket from a local restricted agent relay. It derives Full Control, Private mode and emergency stop from its administrator-pinned state directory before dispatch and during child execution. The request's `stopPaths` are ignored. The existing fixed plans remain available when a legacy manifest lacks the new ticket capability; broad execution fails closed.
2. Pins the expected RSA public key and device ID in administrator-owned manifest and verifies the signature over original ticket bytes. The exact canonical argument hash, principal, request ID, fingerprint, expiry and nonce must match. Absent, altered, expired, wrong-device, wrong-owner, wrong-tool, or unrecognized tickets are rejected.
3. Consumes the nonce in an administrator-owned ledger before effect execution and claims an administrator-owned run directory. A repeated request cannot rerun by changing its user-writable queue record. A crash between nonce reservation and effect can leave an unknown outcome; it requires inspection, not a blind retry.
4. Launches a pinned ProcessHost with an exact executable/argument/working-directory contract, bounded output, timeout, process-tree cleanup, and protected receipt. This is broad administrator process execution after one-time OS enrollment. A process exit does not prove a repair or Windows upgrade succeeded. Source tests cover an old-broker fail-closed path and a native signed-ticket/forged-stopPaths fixture; the native fixture still needs to be executed on Windows.

The installed task currently uses an interactive user token. It does not establish unattended administrator operation before sign-in or across another user's session. That would need a separately reviewed service design and administrator-authorized installation.

## Adversarial pass

The first proposal used the existing `submit` action. Inspection showed an older dispatcher would ignore the new field and could still enqueue work. This checkpoint uses `admin_submit`; the old dispatcher rejects it. A test proves the old path never runs.

An idempotent submit can retain a previous ticket with a different nonce. An earlier draft reported the newly proposed ticket's hash, which could falsely attest the stored row. The current contract requires `storedTicketSha256` from the transaction and reports that original hash. A replay test covers it.

Further attacks and implementation limits:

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
| An authorized command edits Stop/Private or their user-writable state | The broker checks before dispatch and while the child runs, but unrestricted administrator code can itself alter these controls. Do not advertise them as non-bypassable against intentionally authorized arbitrary admin code. |
| Executable/DLL content changes after a signed path is chosen | Exact ticket binds executable path, not immutable binary bytes. Add a signed expected hash or protected staging/readback before production release; native-source acceptance alone is insufficient. |
| Existing enrolled broker is older | Old fixed plans remain valid and `system.admin.exec` refuses before queue dispatch. A new admin-authorized, rollback-safe protected-broker migration is still required. |
| In-place Windows upgrade restarts or outlives the 30-minute command limit | Use exact compatibility scans and driver repair first; treat setup exit as one stage, then verify OS version, apps and retained files after reboot. Do not claim upgrade completion from one command receipt. |

## Execution sequence for an integrated version

1. Define the general administrator job schema narrowly enough for safe path/executable validation and useful repairs. Keep fixed DISM/SFC plans available. Add local source and policy tests.
2. Add the atomic SQL `admin_submit`/poll migration and owner-authenticated route. Reject privileged tool submissions through all legacy paths. Test replay, lost acknowledgements, concurrent submits, old dispatcher, and tenant separation.
3. Implement the protected Windows broker ticket verifier and administrator-owned nonce/receipt ledger. Test wrong signature, altered content, readback, crash-before/after-commit, Stop/Private, Full Control changes, timeout, session switch, and UAC boundary on an isolated Windows VM.
4. Stage an immutable signed release and rollback. Install the protected broker only with an actual administrator token. Verify source hashes, task ACL, live owner mode, exact command execution, and reconnection on the target device. Publish only after real installed acceptance.

## Evidence and limits

The isolated ticket tests cover exact binding, signature and expiry, forged fields, nonce replay, weak keys, idempotent stored-ticket identity, unknown submission, old dispatcher rejection, and a disposable PostgreSQL transaction/poll/readback. The source cloud suite passed 300/312 with 12 skips; a first run exposed an old source-pinned migration test, which now uses its frozen historical schema and passed on rerun. The new native Windows fixture and installer have not yet passed native Windows execution. The full Mac agent suite passed 942/1102 with 155 skips and 5 failures caused by this worktree's missing compiled Mac UI/dialog helpers; those failures are not attributed to the administrator changes. Focused ticket/PG tests passed 13/13; Mac agent admin test passed 1 with 2 Windows cases skipped. The roadmap check passed. None of this certifies a deployed database, enrolled broker, live elevated command or Windows upgrade.

Microsoft references: [UAC](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/user-account-control/how-it-works), [Task Scheduler security contexts](https://learn.microsoft.com/en-us/windows/win32/taskschd/security-contexts-for-running-tasks), [task logon type](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-logontype-principaltype-element), [Windows Installer with UAC](https://learn.microsoft.com/en-us/windows/win32/msi/using-windows-installer-with-uac).
