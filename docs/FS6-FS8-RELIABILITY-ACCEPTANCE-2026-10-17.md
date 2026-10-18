# Personal Commands — FS-6 and FS-8 Real Reliability Acceptance
**Executed:** October 17, 2026

**Evidence:** [Connected tool results and cleanup](evidence/2026-10-17/fs6-fs8-live-reliability-and-git-secret-guard.json)

**Installed Mac source:** `55df73d15413e0633cd7beec63035cc072573247` in user-selected Full Control, private tunnel unchanged.

**Decision:** Both FS-6 and FS-8 have meaningful new real-task passes but remain **LIVE_PARTIAL**. The parent G2 full-stack gate stays **OPEN**.

## FS-6: Cloud credential handling without secret exposure

Using the authorized `qc-preview` Vercel project (exact ID `prj_PRNuWFLH0k8KE63m9D8HAAQ6JR02`), only the **Preview** environment was modified and no build/deploy was initiated. Test values were cryptographically random dummies generated within the Mac process; no actual values were passed in shell command arguments, logged, committed, copied to the clipboard or returned in tool output. All three test keys were independently verified absent from Development, Preview and Production at the end.

| Operation | Independent evidence | Qualification |
|---|---|---|
| Create a `sensitive` / `secret` Preview variable | CLI success and remote metadata `type:sensitive`, `visibility:secret` | **PASS: metadata and creation request** |
| Read sensitive value via local `vercel env run` | Local process observed an empty value, including after changing stdin newline handling | **UNQUALIFIED: local exact value** — do not call this a successful secret injection |
| Rotate sensitive variable | CLI update exit 0 and remote `updatedAt` changed; type/visibility remained correct | **PASS: write-only metadata rotation**, content independently unverified |
| Inject an `encrypted` / `config` test value | Local runtime length and SHA-256 exactly matched the random test value held outside Git | **PASS: exact runtime injection** |
| Rotate encrypted value | Fresh process matched new SHA-256, rejected the old SHA and a deliberately wrong SHA | **PASS: actual rotation and stale-value rejection** |
| Delete exact QA keys | Independent provider list: zero matching keys in Development, Preview and Production | **PASS: cloud cleanup** |

Vercel's sensitive variables are non-readable by design; therefore local `env run` cannot be accepted as a proof of their exact stored value in this observed environment. A deployment-level functional check is a separate, not-yet-authorized acceptance scenario. We did **not** read any existing customer, production or app credentials. Official reference: https://vercel.com/docs/cli/env.

## FS-6: Genuine installed Git credential-staging defect and repair

Before the patch, the installed `git.add` tool staged a **dummy** `.env.production` file when its disposable repository had no `.gitignore`. That is an actual dangerous path for future users even though the fixture contained no real secret and nothing was pushed.

Commit `55df73d` adds an early bounded, fail-closed Git inventory preflight:

- `git.add` inventories selected changed/untracked/deleted paths without mutating the index, and refuses common credential-bearing filenames (including `.env*`, `*.pem`, `*.p12`, `*.key`, private key and credentials files).
- Staging all files (`paths:['.']`) is also refused if a candidate contains a suspicious filename.
- `git.commit` separately inspects the index and refuses a credential-like file that was staged using another tool.
- Ordinary source files and intended templates such as `.env.example` remain allowed.
- Incomplete/truncated inventory output fails closed rather than silently proceeding.

The full source suite passed **408/408**, the immutable release passed isolated preflight and **14/14** release transaction tests, and the source was installed under unchanged Full Control. Live tests through the installed ChatGPT-connected Mac tool proved `GIT_SENSITIVE_PATH_DENIED` for explicit and broad staging, plus for commit of an already-staged dummy. A legitimate `.env.example` was staged and committed in the disposable local Git fixture.

**Not yet a universal secret scanner:** Content under innocent filenames, archives, screenshots/attachments, raw `git` or `git push`, old commits containing leaks and third-party application upload paths are distinct remaining cases. No claim of total secret-leak prevention is warranted.

## FS-8: Recovery from actual failures

The benchmark used a disposable local bare Git remote with two separate writer clones; no business repository or live GitHub branch was modified.

- A competing stale push failed **non-fast-forward** rather than overwriting remote work.
- An unreachable remote fetch failed without changing the original `origin`.
- A real same-line merge produced conflict markers and Git `UU` status.
- The conflict was resolved preserving both writers; a new push succeeded, with actual bare remote SHA and file content independently checked.

An actual local HTTP server and bounded client then exercised:

- HTTP 503 followed by successful retry on attempt 2; no unbounded retry.
- HTTP 403 handled as an authorization denial with **zero retry attempts beyond the first**.
- HTTP 503 **after a POST was already persisted**: replay with an exact idempotency key returned one stored record, not two.
- Changed payload under the same idempotency key rejected with 409.
- Unsafe POST without key rejected before network I/O.
- Persistent 503 stopped after exactly three attempts.
- A request timeout did not poison a subsequent successful health probe.
- Malformed configuration and a missing dummy environment setting were detected and recovered.

These are real runnable local fixtures, **not a test of an actual Vercel/Supabase outage or lost upstream tunnel**.

### Security classifier false positive, not weakened

The command classifier continues to recognize dangerous root-destructive commands. It also reproduces a false positive on an otherwise harmless heredoc containing a quoted sentence about a `reboot`. A separately reviewed local script completed the same benign work. We did not loosen or bypass the catastrophic safeguard at the source level. A safer shell-aware classifier or trusted script execution policy remains a scoped future engineering problem.

## Cleanup and next acceptance

The Preview test variables were deleted and independently confirmed absent in all three environments. The fake credential file was unstaged and moved to macOS Trash; the complete uniquely named QA workspace (including the local bare Git repository, scripts and test data) was moved to Trash. No production deployment, data change, branch merge or other-repository write occurred.

The current QA branch contains only the guarded runtime source/tests and documentary qualification evidence. An unrelated previously untracked Mail evidence file was preserved.

**Next:** finish provider-scoped hosted Supabase CLI access where genuinely needed, add separately scoped content/attachment secret-leak tests, prove real phone/tunnel crash recovery, and continue the 100-distinct-task reliability benchmark. FS-9's preview and app-native Supabase integration remain unqualified until a safe non-production deployment is authorized.

## Interrupted verification recovered

The interrupted documentary updates and qualification evidence were preserved and committed on the existing development branch during the October 17 kill-switch repair. The newer Git credential-path implementation and regression tests were retained rather than overwritten by the older preliminary branch. Final source and installed-managed-terminal suites passed **420/420**; roadmap validation preserved all 1,169 fragments. The actual immutable release is `2e4c5317cd92d532f65208b25c0bbeed94ed1c17`; see [post-install acceptance](evidence/2026-10-17/kill-switch-repair-installed-acceptance.json). A fresh read-only `qc-preview` variable inventory found no FS6-named QA keys in Development, Preview or Production. No cloud variables were created/rotated and no Vercel deployment was made in this repair execution. Historical sensitive-value limits, G2, FS-9 and the distinct 100-task benchmark remain open.

The owner subsequently deferred the physical installed Stop/Resume button check and asked to finish the remaining work. Final release-integrity, configuration, consent and cleanup checks passed; the temporary release-build worktree was removed. The recorded FS-6/FS-8 recovery is complete without changing either workstream's `LIVE_PARTIAL` qualification or counting the deferred human check as passed.

## Later October 17 qualification continuation

See [the reconciled G2 execution report](G2-EXECUTION-2026-10-17.md) for installed transfer-content repairs, 100 controlled tasks (99 first-attempt passes), resolved Supabase CLI scope and isolated hosted CRUD, plus the exact pending Keychain/app/preview acceptance. This historical phase remains preserved; the current roadmap ledger carries the newer evidence without claiming daily-use soak or full G2/FS-9 closure.
