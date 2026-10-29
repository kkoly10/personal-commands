# Mesh KVM snapshot timeout — October 29, 2026

Scope: SCOPE-076 correctness follow-up. Source base: `8c4c4f1a9653bb89f429f7ebe743d76a5f13378a`. At PR qualification, this change had been reviewed and source-tested but had not been deployed. That is a historical checkpoint; check the current Vercel deployment for live release status. It changes cloud orchestration; it does not replace an installed agent or native helper.

## Observed defect and current live limit

`mesh.kvm.observe` returned immediately after every `ui.snapshot` error, so a read-only Windows UIA timeout prevented the independent screenshot provider from running. A controlled fixture reproduces this: the expected digest-verified screen-only result instead had `observationVerified:false`, and only `ui.snapshot` was dispatched. The new positive test and capture-denial regression both failed against the original source; the negative-control regression passed.

The live Windows 10 interval also had a direct `screen.capture` failure with `WINDOWS_HELPER_TIMEOUT` while `system.health` remained Full and connected. Both helpers timing out is a separate, temporary observation failure. UIA subsequently recovered and Windows Update advanced to 64%. This orchestration correction does not establish a fix for that live interval, successful observation during every update stage, protected-desktop access, or reboot continuity.

## Correction and adversarial boundaries

- An error receipt must identify the exact device, snapshot request and `ui.snapshot` tool, and carry `targetReplyVerified:true`, `effectOutcome:not_started`, `retrySafe:false`, and only the native `WINDOWS_ACTION_OUTCOME_UNCERTAIN` error code. Unknown receipt fields fail closed.
- Partial observation is allowed only when both app/window selectors are absent. Empty or null selectors cannot silently broaden a targeted observation into a whole-desktop capture.
- Thrown transport errors, malformed/mismatched receipts and results, other native errors, owner controls, policy, credential, protected-desktop and unknown-outcome failures stop before capture.
- The existing independently authorized `screen.capture`, generated path, digest-bound readback and PNG verification run once. A capture/readback failure returns no snapshot or partial-observation metadata. Each native operation retains its current Full, Stop, Private, Disconnect, credential and desktop checks.
- A digest readback failure retains only a bounded uppercase reason code, when available. It never exposes a capture path or claims an image was observed.
- A valid image after the narrow UIA timeout has `observationScope:MESH_NATIVE_SCREEN_CAPTURE_ONLY`, `snapshotAvailable:false` and a code-only `snapshotError`. It contains no accessibility snapshot or app/PID/window target. Its instruction requires obtaining a fresh native target before input. It establishes only the verified image.
- Validated Mesh native error replies now explicitly carry `targetReplyVerified:true`. This attests the exact reply identity; it does not assert that an effect completed or grant authorization after a refusal.

The preimplementation review challenged selector truthiness, receipt provenance, unknown metadata and denied capture/readback. Tests include those cases, native/transport failures, wrong identities, corrupt PNG digests and actual MCP image delivery. No live Windows device was called during source qualification. Native code is unchanged, so a native executable canary is not applicable to this cloud-only diff.

## Local qualification

Using bundled Node 24.19.0 on macOS, focused Mesh KVM/RPC/remote-desktop tests passed **36/36**, with no skips or failures. The focused tests exercise orchestration and a local HTTP MCP handler with synthetic native replies; they do not establish a successful native screenshot during the observed update interval.

The full cloud suite passed **421/433**, with **12 existing environment skips** and **zero failures**. The asset build and documentary integrity check passed. An initial isolated-worktree run lacked `agent/node_modules`, causing four test-file import failures; that environment failure is retained, and the complete suite passed after linking the existing matching dependencies. No product change was made for the missing dependency setup.

An independent agent reviewed the orchestration source, tests, owner-control paths and documentation after the initial implementation and reported no concrete findings. This was a read-only source review, with no additional runtime or live qualification. A later bounded readback-reason amendment was reviewed and reran the focused and full cloud suites. [Qualification evidence](evidence/2026-10-29/mesh-kvm-snapshot-timeout/qualification.json) binds the final tested source/test hashes, commands, counts, exclusions and logs. At that checkpoint, publication and installation remained separate delivery steps.
