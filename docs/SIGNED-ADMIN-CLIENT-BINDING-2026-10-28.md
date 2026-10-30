# Signed administrator client binding

## Existing setup and root cause

The owner requested completion of the existing Windows administrator signer configuration. The existing Mac private key was validated in memory against its adjacent public key and sent directly through the authenticated Vercel CLI's stdin to the existing connection project. The private value was never printed, copied into source, or transferred to the model. Independent environment metadata confirmed `PC_ADMIN_TICKET_PRIVATE_KEY` is Sensitive, Hidden and Production. Production deployment `dpl_9VFV1YQVmuDvkgWwkuXorGXYFHZm` reached READY at source `abd6d4d3b1593fc219932fbbc3697e43739f4ede` with the existing public alias.

The first real signed canary (`whoami.exe /user`, operation `verify-cloud-signed-whoami-once-20261028`, request `ac4a967a-f801-4f40-92fb-7717a3cb9f83`) returned `CLIENT_AUTHENTICATION_REQUIRED` before its handler could execute. This result is retained as a failure. It is not evidence of a missing signer or a failed Windows elevation prompt.

The Windows cloud adapter retained the transport proof used to establish a client, then passed that proof to `AgentRuntime.call`. `connectClient` deliberately creates a different private runtime principal token and keeps it inside the returned client's closures. The transport proof is not runtime authority. Ordinary tool calls already used the correct closure; the signed administrator special case bypassed it by mistake.

## Plan and first adversarial pass

Add one narrow `callSignedAdmin(args, adminJob)` method to the authenticated client closure. It is fixed to `system.admin.exec` and checks that the signed job's hub principal matches that client. Forward the unchanged signed job alongside the private token inside the closure. The adapter must never expose the token, retain fake authority flags, reenroll revoked clients, bypass signature verification, or change the protected broker and enrolled key. Existing command argument/device/ticket validation and pre/post execution revocation fences remain in force.

## Regression and independent review

The real `windowsCloudRuntime` and `AgentRuntime` regression uses the production administrator tool descriptor with a synthetic nonexecuting provider. Before the fix it produced one pass and six failures, including the same authentication error as the real canary. With the narrow closure fix, seven tests passed without skips. They cover exact client/job/argument propagation, the still-invalid original transport proof, wrong or absent principal/job, explicit and durable revocation, replacement generation, revocation during execution, Full/Stop/privacy and fixed AI identity.

An independent read-only adversarial review inspected both the closure/adapter and the unchanged downstream Windows ticket/argument binding. It found no source blocker. These synthetic tests do not establish a live elevated command result.

## Full local Windows qualification

The Windows 10 machine runs a newer private Mesh source snapshot, `4378634978d021aa387295e06b4d93807640e7eb`, which is absent from public `main`. Its original worktree and installed release were preserved. A separate candidate applies only the two runtime changes, their regression test, two native-test fixture corrections and a qualification note. Existing native executables, protected maintenance worker and enrolled signing authority remain unchanged.

The private snapshot omitted public roadmap and full-suite context, so the candidate was composed with hash-verified real files from public baseline `abd6d4d3b1593fc219932fbbc3697e43739f4ede` in an isolated QA directory. All 624 private candidate agent files were compared before and after testing. The initial full run is retained as a failure: missing composition fixtures and two stale native test fixtures required correction. One test omitted the maintenance setup helper now required by the control script. Another PowerShell fixture's unparenthesized concatenations accidentally created two valid account names among the supposed invalid cases. The fixes copy the actual helper and assert exactly six malformed account names; runtime identity checks were not relaxed.

The final actual Windows full suite completed with **1,301 tests: 1,138 passed, 163 explicitly skipped, zero failed and zero cancelled**, exit 0. The full log SHA-256 is `eeeaac6220b6a1ec84825bd420cb6b5a4c03263dfb68581aa5bdbbfa5acd1406`. A fresh literal roadmap check passed after the suite. This is local qualification, independent of hosted GitHub CI.

## Installation checkpoint

The first-party normal-agent updater activated private candidate `95cfa312b356ecfb0e63ee7430e86c9b637a1da5`, parent `4378634978d021aa387295e06b4d93807640e7eb`. Fresh health verified worker 22076, 303 source files and 17 native files, Full Control, owner trust and a healthy connection. Protected broker 12208 and its source/helper hashes remained unchanged. No new UAC prompt, helper replacement, signing authority rotation or Windows security change occurred.

The original failed signed request was reconciled without replay. Another owner session temporarily held the computer's action lease, so its job was preserved and the canary waited for normal completion. The single fresh signed `whoami.exe /groups` request `5b6907cb-48db-4123-bd0e-66f08ca96ba6` then reached the protected worker; independent `system.admin.status` completed with exit 0, empty stderr and untruncated stdout. Output SHA-256 `8e50a0eaac75881d979ebbf508b7cb7b5a74846c2d6022cb337f0e07df6c6551` independently contained High Mandatory Label `S-1-16-12288` and enabled Administrators `S-1-5-32-544`, without deny-only membership. The tool correctly reports only process completion; the independently parsed output verifies this canary's narrow purpose.

Fresh post-canary health still verified source `95cfa312`, Full Control and the same protected worker/native hashes. [Sanitized live acceptance evidence](evidence/2026-10-28/signed-admin-client/windows10-live-acceptance.json) preserves request/operation IDs, source qualification, rollout/provenance and the elevated read-only result. It contains no private key, token, signed ticket or raw private job output. This verifies the existing cloud signer and client binding through one actual elevated command; it does not claim every possible maintenance workflow or independent raw readback of protected installation paths.

The [exact installed checkpoint](https://github.com/kkoly10/personal-commands/commit/95cfa312b356ecfb0e63ee7430e86c9b637a1da5) was subsequently published on `fix/windows-signed-admin-client-20261028`, preserving its Mesh parent and the existing Mesh branch. This [separate publication event](evidence/2026-10-28/signed-admin-client/installed-source-publication.json) does not change the earlier acceptance snapshot or imply that unrelated Mesh source was merged into public `main`.
