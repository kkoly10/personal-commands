# G3 runtime qualification — October 17, 2026

## Result

**Installed and working; G3 remains open for actual separately authenticated ChatGPT/Claude concurrency and physical human acceptance.** G2 briefly resumed and is now owner-deferred again. The real ChatGPT trial passed during that resumption; see the [G2 continuation](G2-CHATGPT-RECOVERY-2026-10-17.md). No new 100-task benchmark completion is claimed.

- Validated executable source and installed release: `c5928eb17540a58cd73ee80cdeed2e7610a427fe`.
- Installed tree digest: `18bef4c120165cf7de4fdb31fe8b3c85ab0c4800f95e82a9f1af7cee97ad88c4`.
- Development branch: `fix/operational-tool-hardening-20261016`.
- Final clean-build suite: **484 passing, 0 failed, 0 skipped**, including **33 new G3 regressions**.
- Both native Swift builds, signatures, 204-module syntax checks, roadmap validation, immutable release preflight and 17 isolated native stop checks passed.
- Five rollback-related regressions passed inside the full suite. The actual rollout verified successfully and did not require rollback.
- Agent Full Control and owner trust remain enabled. Emergency stop and abnormal safety hold are absent. No live human Stop/Resume test was performed.
- Native Control PID `57033` was verified against the installed release path. Its actual Accessibility state shows Full Control, Running, the enabled Personal routines button, and disabled Resume.

Detailed machine-readable evidence: [installed acceptance](evidence/2026-10-17/g3-runtime-installed-acceptance.json). Existing shared-Git/worktree acceptance is reused from [the preceding slice](G3-CONCURRENCY-CONTINUATION-2026-10-17.md).

## Proven defects and repairs

1. The HTTP adapter previously assigned every bearer-authenticated request to the legacy principal. A digest-only local client registry now binds transport credentials to immutable AI, automation or human principals. Enrollment and revocation have no public MCP tool. The existing tunnel credential keeps its legacy identity and prior idempotency history.
2. Process and download ownership was incomplete. Terminal aliases now enforce the same ownership as process tools; process/download listings are filtered, persisted download ownership survives restart, and operation IDs are namespaced by authenticated client. Revoking a credential stops its owned process groups, tasks and downloads without revoking other clients.
3. A root command could exit while an unref-ed descendant remained alive, releasing its workspace lease early. The manager now retains ownership until its process group has no executing members. Descendant memory remains attributed after reparenting. Commands that deliberately escape their process group remain within the disclosed Trusted Host boundary.
4. Terminal input could conflict with its own retained workspace. Authenticated process control now proceeds without acquiring the opaque host lease again.
5. Durable tasks had completion tombstones but no safe checkpoint resume. Tasks now record queued/running/committing/completed/failed/paused/uncertain metadata, receipts and in-flight effects. Identical caller-resubmitted requests can resume confirmed checkpoints. Completed effects are skipped. Missing acknowledgment, cancelled command effects, failed prerequisites and unverified command completion require reconciliation and cannot silently advance a task.
6. Window titles alone do not identify a target. Task snapshots bind process ID, stable window-server number, window title and browser origin, and revalidate before each effect. The native helper resolves a focused AX window to its CoreGraphics identity when AXWindowNumber is unavailable. Unverified window identity is refused. Repository/common-Git metadata checks remain in force. Intentional navigation resets the relevant task target snapshot.
7. The human execution capability existed in isolated source fixtures but was not connected to a first-party UI. The protected local Control app now offers Personal routines: email with optional configured sender and attachment, HTTPS download/progress, Private Human selection and handback. Its Keychain credential is accepted only on the narrow local human route, never on MCP. Form fields and clientId headers cannot assert human authority. Queued human routines survive Private Human transitions while queued AI work is cancelled. Status also reflects a still-private remote human session.
8. Live Mail testing exposed AppleScript error `-1700` when coercing account-address references. Resolving the address list first fixes sender selection. Attachment construction now explicitly targets outgoing rich-text content. The initial failed sender check occurred before message creation; scoped outgoing/Sent/Inbox queries found no message, so the later corrected send was deliberate, not an automatic retry of an unknown effect.
9. Initial cross-application Keychain enrollment could create an item that the designated reader could not access unattended. Enrollment now uses the same signed system Keychain tool for creation and reading, with the command passed on stdin. The new secret never enters OS arguments, a configuration file or our output. Live creation, read, authentication and repeat enrollment passed. Repeating active enrollment does not invalidate a running principal.

These are current reproducible engineering findings. This work does not establish a new historical cause for the earlier kill-switch incident. The previously preserved emergency-stop evidence is unchanged.

## Actual installed acceptance

The disposable effects below used the actual installed authenticated MCP server. A host-side observer kept concurrent/restart observations outside the managed-process lease being tested. Source builds, native builds, tests and Git operations used Personal Commands process/terminal/Git tools. Synthetic credentials are explicitly identified as fixtures; they are not presented as ChatGPT or Claude sessions.

| Check | Result |
| --- | --- |
| Normal installed startup and tunnel connection | Healthy, Full Control, stop marker absent |
| Tool discovery | 115 MCP tools, including task run/resume/status/cancel and workflow.run |
| Two distinct authenticated credential principals | Separate operation IDs, task status and process ownership |
| Unref-ed descendant lifetime | Conflicting file edit waited; independent client file edit progressed |
| Credential revocation | Owned process stopped; other client remained usable |
| Safe task recovery | Completed file effect was not repeated; interrupted read resumed |
| Failed prerequisite | Later write was not run; resume required reconciliation |
| HTTPS deterministic routine | Actual file downloaded, SHA-256 verified, stable operation replay returned same job |
| Browser transaction | Actual Chrome focus, fill and click succeeded with a stable window ID |
| Screen capture | Actual PNG captured and signature verified; temporary screenshot removed |
| Actual LaunchAgent restart | PID changed; authenticated task identity and receipts persisted; Full Control and normal state survived |
| Human identity spoofing | AI credential plus forged human headers received 403 |
| Mail adapter draft | Unsent native composer displayed the expected attachment; fixture closed |
| Installed Mail send | One self-addressed message in Inbox and Sent, configured iCloud sender, one received attachment with verified payload |
| Mail idempotency | Matching completed receipt independently confirmed before replay; no second send occurred |
| Keychain client setup | Creation/read/authenticated use/repeated setup passed without secret output |

The Mail verification observer initially parsed AppleScript list output incorrectly. Independent numeric mailbox queries and received MIME verification confirmed the already-existing message. It was not resent. An earlier short descendant timing probe completed before observation and was inconclusive; the bounded eight-second fixture produced the required overlap evidence. A 2.6 MB screenshot correctly exceeded the existing inline image limit; file capture succeeded without weakening that limit.

## Source changes

Runtime and coordination:

- `agent/src/runtime.mjs`
- `agent/src/coordination/resource-arbiter.mjs`
- `agent/src/process-manager.mjs`, `agent/src/process-resource-policy.mjs`
- `agent/src/tasks/task-journal.mjs`, `agent/src/idempotency.mjs`
- `agent/src/download-manager.mjs`, `agent/src/workflows/deterministic-engine.mjs`

Authentication and transport:

- `agent/src/client-registry.mjs`, `agent/src/client-http.mjs`
- `agent/src/factory.mjs`, `agent/src/config.mjs`, `agent/src/mcp-server.mjs`
- `agent/apps/mcp-http/src/index.mjs`, `agent/scripts/clients.mjs`

Native UI and adapters:

- `agent/native/PersonalControlPanel.swift`, `agent/native/Accessibility.swift`
- `agent/src/registry.mjs`
- `agent/src/tools/process.mjs`, `shell.mjs`, `terminal.mjs`, `downloads.mjs`, `mail.mjs`

Regression tests and roadmap:

- `agent/tests/g3-runtime.test.mjs`
- `agent/tests/http-oauth-discovery.test.mjs`, `agent/tests/tunnel.test.mjs`
- `docs/CAPABILITY-REGISTRY.json`, `docs/ROADMAP-STATUS.json`, `docs/SCOPE-CHANGE-REGISTER.json`
- This report and its acceptance evidence.

## Interfaces and recovery

- `task.run`: stable operationId plus up to 100 capability steps. Holds the task's compatible resource leases.
- `task.status`: this authenticated client's progress, checkpoints and metadata receipts.
- `task.resume`: resubmit the identical original task. Completed steps are skipped. Uncertain external effects are never retried automatically.
- `task.cancel`: cancel this client's queued/running work. A partially executed external command remains uncertain.
- `workflow.run`: fixed `email.send` or `download.https` template. Normal permissions, stable IDs, privacy and stop conditions apply. No model API is called by the workflow engine.
- Local administration: `node scripts/clients.mjs list`, `enroll-ai CLIENT_ID`, or `revoke CLIENT_ID`. Credentials stay in macOS Keychain; registry files hold digests only. There is no human-enrollment CLI.
- Physical human route: open the installed Desktop Personal Commands Control app, then Personal routines. Human enrollment is performed through that local UI action, without a new password ceremony. macOS retains authority over its own Keychain dialogs.

Metadata receipts intentionally do not store plaintext task inputs or old private results. Safe resume requires the caller's identical request. A restarted arbitrary shell process is not transparently resumed. A failed or uncertain external command needs task-specific reconciliation.

## Cleanup and preservation

All three disposable fixture directories, screenshots, three owned browser tabs and the test Keychain item were removed. Fixture clients were revoked. Never-installed intermediate release directories were removed; installed rollback releases, audit and durable effect receipts remain. The uniquely marked self-addressed validation message is retained in Inbox/Sent as delivery evidence. The source adapter's unsent draft was closed without sending.

The owner's Full Control preference SHA-256 is unchanged: `219eef5f32ad3eb2e368266681ce32a8462ef164a0f36179b03bdb56be70513d`.

Unrelated untracked `mail-release-and-flagship-postinstall.json` is preserved and excluded from staging; its SHA-256 remains `c5a382ecf6ff3f2a40d25eb2a47805cf58b2384ef948fd11a45b254f4f6d28ef`.

No main merge, business deployment, paid resource, production database mutation or live emergency-stop fixture was part of this work.

## Required to close G3

1. **MULTI-05:** the required actual separately authenticated ChatGPT and Claude concurrency trial. The owner subsequently authorized ChatGPT, and a real website/connector session passed calculation/write/readback. Its transport is still `legacy-mcp`, shared with Codex; this is not distinct-provider concurrency proof. Claude was not started. Loopback fixture names do not satisfy the remaining criterion.
2. **AUTO-02 / final no-AI acceptance:** the owner must physically open Personal routines, select Private Human, complete a deterministic email/download command, and hand control back. Automation must not impersonate this human action. Isolated role/privacy tests pass; physical acceptance remains pending.
3. **AUTH-06 limitation:** ordinary payload binding and one-use tombstones are tested; full same-account rollback of all state is not claimed to be hardware resistant. This remains explicitly recorded under the existing Trusted Host product model, with no unrelated security architecture added.

G2 stays deferred. FS-9's preceding representative acceptance and the broader benchmark's open requirements are unchanged.

## Later ChatGPT-only continuation

The owner subsequently directed **“Just do ChatGPT.”** The separately
authenticated two-provider criterion above is now owner-deferred, not passed.
The actual ChatGPT task/status/resume and workflow download, plus saved routine
lifecycle, were exercised after repairing stale connector metadata. A newer
immutable release, 508-test candidate and installed background routine proof
are documented in [the continuation report](G3-G4-CHATGPT-ROUTINES-2026-10-17.md).
That report also preserves a ChatGPT response-rendering failure and its
read-only recovery. Physical human acceptance is still pending; G2 was not
resumed. This dated report's original c592 evidence remains historical.
