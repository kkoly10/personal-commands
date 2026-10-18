# Personal Commands — live recovery and quality audit

Date: 2026-10-16 (America/New_York)
Repository: `kkoly10/personal-commands`
Local branch: `brand/personal-commands-identity-20261016`
Installed source release: `ef0dd3dc7d813a257c3edab2be5eaab1a12ea798`

## Scope and outcome

This records real Mac tool observations after a macOS application-memory exhaustion event. It is **not** a claim that 101 registered Mac tools have passed real-world acceptance. The personal-first G0–G7 roadmap and FS-0 through FS-9 requirements remain authoritative. No public plugin or commercial project was created.

**Restored**: Chrome was unresponsive to Apple Events after being paused. A verified `SIGCONT` to its existing PID followed by app activation restored the same browser window. `browser.list_tabs` returned five unchanged tabs and `ui.snapshot` inspected the real Chrome accessibility tree. Browser security controls were not bypassed. Xcode was force-quit earlier by verified PID, and the Force Quit popup was cleared. Branded Personal Commands Control is the only running instance and continues to report Full Control with owner consent.

**Obsolete UI**: After checking installed LaunchAgent paths, running process identities, active logo and signed bundle identity, the owner-authorized terminal maintenance operation deleted only the obsolete unbranded `c1057d4` Control `.app` bundle. This did not modify active `ef0dd3d` or connection policy. The old release's sources/configuration remain. **Caveat**: The legacy release no longer matches its immutable RELEASE.json inventory; it is not a verified full rollback image. Rebuild or replace the legacy rollback candidate before the next high-risk rollout.

**Resource incident**: A `next dev` server within the Codex `auth-latency-recovery` worktree appeared at approximately 23 GB of macOS process-memory accounting, alongside roughly 23.8 GB of swap and critically low free disk space. It exited before the narrowly verified stop attempt. Its exit coincided with swap and disk recovery. Avoid equating allocated/virtual process memory directly to physical RSS or claiming a confirmed leak without a bounded repeat.

## Automated verification

- Full unit/integration suite: **300 passed, 0 failed, 0 skipped** (`agent/validation-artifacts/quality-suite-20261016-1630.log`, local untracked evidence). Executed with two-way test concurrency.
- JavaScript syntax/dependency check: **148 modules checked**, pinned dependencies, PASS.
- Self-test: filesystem/process integration, **101 runtime tools** enumerated, PASS.
- Roadmap integrity: **59 workstreams**, **8 gates**, **16 source documents**, **1,169 preserved requirement fragments**, **19 findings**, PASS. The source's MCP count 102 includes the separate capability-listing endpoint.

## Reversible live checks

| Check | Result | Limitation |
|---|---|---|
| Agent health / Trusted Owner / release identity | PASS | Does not prove reboot persistence |
| Chrome tab list, title/URL, Accessibility, screen capture | PASS after recovery | Paused-app detection/recovery is not automatic |
| macOS app launch and graceful quit | PASS (Calculator) | Xcode quit timed out under memory-pressure state |
| Filesystem mkdir/write/search/replace/move/info/list | PASS | Disposable only |
| ZIP compress/extract, download.verify, Trash cleanup | PASS | Disposable only |
| Filesystem.read_multiple | PASS | Used as text-read workaround |
| Filesystem.read (UTF-8, single file) | **LIVE DEFECT** | Returns empty object; Base64 mode returns file data correctly |
| Node one-shot execution, process start/read/terminate | PASS | Process memory quotas not proven |
| Git init/add/commit/status | PASS | Local disposable only; no push |
| GitHub CLI / Vercel whoami / Supabase project list | PASS read-only | No cloud writes or production changes |
| Stripe process.exec | POLICY BLOCK | `EXECUTABLE_DENIED`, despite installed CLI |
| Stripe terminal version query | PASS | Does not establish payment/account access |
| FaceTime.status | APP_NOT_RUNNING | Not a failure of calling functionality; live call not tested |
| Secrets/Keychain/MFA, email send, purchases, app installs, push, production mutations | NOT TESTED | Consequential effects require dedicated safe cases/approval |

## Reproduced suspended-application quit failure

A controlled disposable Calculator test established the mechanism: the ordinary AppleScript quit operation succeeded when Calculator was responsive, timed out after 4 seconds when that exact Calculator PID was suspended with SIGSTOP, and succeeded again after SIGCONT. Calculator was verified absent afterward. This is a condition-sensitive availability defect, **not** a reason to disable TCC permissions or force-kill all apps. A future app-recovery tool should distinguish a verified suspended target from a hung or busy application before offering a bounded resume/escalation.

## Reproducible quality defects and recommended fixes

1. **P0 — Resource starvation and post-incident recovery**: instrument process-tree memory/swap/disk trends, cap Node dev/test memory, limit parallel headless browsers, and introduce a verified resume/relaunch workflow for paused UI apps. Do not blindly force-kill user work or erase local databases.
2. **P1 — `filesystem.read` single text result is lost in the live tool surface**: direct `filesystem.read` with UTF-8 returned `{}` twice; `filesystem.read_multiple` yielded the exact text and single-file Base64 mode succeeded. Source runtime returns a `content` field, which may collide with tool transport normalization. Verify raw MCP vs client adapter before changing a public result schema, then add a live regression case.
3. **P1 — macOS storage accounting**: `system.storage` reads `/` and reports about 29% use while `df /System/Volumes/Data` reports about 86% at the same moment. Report the Data-volume utilization or a truthful APFS-wide capacity model while retaining real available bytes.
4. **P1 — `app.quit` escalation**: normal AppleScript quit works on responsive Calculator but previously stalled when Xcode was paused. Add bounded quit/verification and an explicitly owner-authorized *separate* force-quit action, never an undisclosed automatic kill.
5. **P1 — protected release retirement**: a direct `filesystem.trash` request returned `PATH_PROTECTED`; a narrowly guarded owner terminal operation was used for the explicitly approved obsolete Control bundle. Add a proper owner-only signed release-prune operation, verifying active install/rollback dependencies, without weakening general path protection.
6. **P1 — CLI allowlist/verified target gaps**: `process.exec` rejects `stripe`, while full terminal can run a harmless version check. Include accurately classified read-only Stripe checks if needed. `git.push` remains `EXTERNAL_TARGET_UNVERIFIED` until a trusted local target registration exists; do not silently route around it.
7. **P2 — Git identity hygiene**: the disposable git commit succeeded but Git inferred user.name/user.email from local username/hostname. Configure explicit author identity for professional commits; do not expose tokens.

## Roadmap position

The status register is dated 2026-10-15: **3 IMPLEMENTED, 39 PARTIAL, 5 SCAFFOLD, 12 UNBUILT**, with **59 OPEN** workstreams. The latest live checks improve evidence but are not automatically gate closures. Priority is G1 safety/owner/runtime integrity and G2 FS-0–FS-9 full-stack proof; FS-9 and 100+ distinct task G5 acceptance remain open. The remote GitHub repo has open PR #1 for Human Remote v0.5. The branded local branch is not present on remote; the private 1.0.1 plugin ZIP is verified locally but its ChatGPT upload still requires a successful publisher workflow. Do not create a duplicate plugin.

## Adversarial verification rules

- A working process after restart is not proof it will work after login/reboot/sleep.
- Unit-test counts and tool listings do not establish real-world quality or 95% success.
- A failed tool because the app is absent/paused is not automatically an authentication or permission failure.
- A blocked policy action is not a broken tool if its authorization is missing, but a missing legitimate owner-approval path is a product gap.
- Deleting historical immutable release assets degrades old rollback verification. Do not pretend it remains a valid instant rollback.
- Never compare memory footprints from `top`, RSS and the Force Quit window by summing them without accounting for shared/compressed memory.
- Do not make production SaaS, payment, communication, or identity changes merely to increase benchmark counts.
