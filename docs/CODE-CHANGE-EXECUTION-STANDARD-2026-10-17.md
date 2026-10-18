# Personal Commands — ChatGPT-to-GitHub Code Change Standard
Updated 2026-10-17. Applies to the existing `kkoly10/personal-commands` project and other approved development repositories.

## Preferred execution path
**GitHub connector (read/review) → existing Mac worktree (edit/build/test) → Git CLI (commit/push) → GitHub connector (independent remote verification).**
ChatGPT orchestrates the connected tools. The GitHub connector does not automatically modify the Mac's local files; the Personal Commands agent is the execution bridge.

1. Read the user-selected repository, exact branch/ref, files, PRs and issue context using the GitHub connector. Read the full affected files before changes, not just excerpts.
2. Select the authorized existing Mac worktree, verify `git status --porcelain`, current branch, remote URL and local/remote base before editing. Preserve unrelated uncommitted changes and other worktrees. Never reset or overwrite someone else's work.
3. Apply small, reviewable edits through Personal Commands filesystem tools or its Terminal/local coding tools. Use local Codex when available and useful, but never assume its CLI exists or its output is authoritative.
4. Run relevant unit/integration regressions, lint, type checks and local build if applicable. Adversarially test actual side effects, wrong target, idempotent retry and known-failure recovery. Unit tests do not substitute for installed-agent or production-target verification.
5. Stage only verified files, commit to the authorized development branch, and push with explicit `remote` and `branch`. The existing `git.push` tool now reads `git ls-remote` and compares the exact target ref with the expected local commit SHA. If remote proof fails, record `remoteVerified:false` and never blindly repeat an uncertain push.
6. Independently inspect the pushed commit and changed file through the GitHub connector. Where relevant, inspect CI status and create a PR without merging. Preserve production and avoid preview build churn unless deployment was explicitly requested.
7. If the installed agent is being changed, use the immutable staged release → isolated preflight → rollback tests → controlled install → real installed-tool acceptance sequence. Verify healthy Full Control and the installed source commit. Do not change the private tunnel.

## When a different path is acceptable
- **Direct GitHub connector edit**: narrowly-scoped text or urgent fix where local tests are unnecessary or local workspace access is unavailable. First read the exact current blob SHA, create a non-production branch, update using the SHA lease, re-read the file/commit, and check CI where applicable. Do not modify the default branch implicitly.
- **Browser UI edit**: last resort if connector/CLI tools are genuinely unavailable or a particular human-only action must occur in the browser. Browser clicks are not a substitute for tests, Git history, remote SHA verification or sensitive challenge handoff.
- **Mac terminal-only review**: legitimate when code already exists locally and the connected GitHub view is temporarily unavailable; still independently reconcile branch, remote, and final commit whenever possible.
- **No automatic fallback after uncertainty**: do not resubmit a send, push, installation, or other potentially completed effect under a new operation ID without inspecting its actual postcondition.

## Current acceptance context
- GitHub connector can fetch `agent/src/tools/git.mjs` and its commit on `fix/operational-tool-hardening-20261016`.
- Mac toolchain includes authenticated GitHub, Vercel and Supabase CLI connections; Node/npm/git are callable. The Codex desktop app is separately controlled through UI and the `codex` CLI is not presently on PATH.
- Earlier live Mac modifications to Messages and Mail were committed, tested, installed, pushed and independently fetched by the GitHub connector.
- Current code change strengthens `git.push` with explicit remote/branch SHA readback. It is NOT deemed installed-qualified until an actual connected `git.push` returns a matching remote SHA.
- The qualification counts distinguish tool registration, a positive tool response, independent postcondition, and the broader 100-real-task/95%-success target.

## Operational adversarial checklist
- Wrong repo, wrong branch or wrong selected worktree? **Do not edit.**
- Dirty workspace or unexpected remote changes? **Reconcile before patch.**
- Existing git ref is not a plain branch, or explicit remote branch cannot be verified? **No false success.**
- Real push returned Git exit 0 but remote readback failed/mismatched? **Report uncertain, do not automatically retry.**
- Source tests pass but the installed tool still fails? **Keep status open, repair functional path.**
- GitHub connector and Mac disagree about remote SHA? **Do not claim synchronization.**
- Production merge, deployment, environment update or credentials not explicitly in scope? **Do not perform.**

## Cloud CLI workflow correction — October 17

The live cloud benchmark found that a nominally read-only Supabase CLI command unexpectedly wrote `supabase/.temp/linked-project.json` in the current repository. Execute cloud CLI discovery/query/test operations from a **disposable, isolated working directory** or a deliberately selected project's own worktree. Check `git status` before and afterward; remove only files proven to have been created by the current QA operation.

Always pass exact Vercel `--project` and `--scope` and explicit environment (`development` for canary tests). Confirm target identity from both the CLI and an independent source before external writes. Never rely on the CLI's default account or a connector's account context: the connected Supabase app and installed Mac CLI showed **different project inventories**. A CLI with permission to list projects may still be unable to query a database or read Edge Functions.

Vercel `link` may download an `.env.local` containing tokens into the chosen directory; treat it as credential-bearing and do not print, commit or casually copy it. A read-only Vercel connector 403 does not imply the Mac CLI is broken: on October 17 the Mac CLI successfully completed a Development-only environment create, read, update and remove workflow with independent local runtime readback. Preserve the connector permission error as a distinct issue.

Do not address Supabase hosted permission errors by copying personal tokens from browser sessions or by switching the default CLI profile without an explicit project/account reconciliation and legitimate provider authorization. Local native PostgreSQL `--db-url` tests can qualify SQL CLI execution without granting production access; they do not qualify hosted Supabase privileges or its full Docker stack.

## Supabase Dashboard SQL fallback — browser path verified

A failed or mismatched Supabase CLI connection is **not** justification to copy tokens or guess projects. If the exact target project can be accessed through the separately authenticated Supabase MCP connector, prefer direct MCP SQL execution. If its authorized scope does not cover the target or browser validation is specifically required, use the existing Personal Commands Mac MCP tools to navigate the signed-in Supabase Dashboard's SQL Editor. Verify the full project-ref URL and SQL Editor title; use semantic `AXTextArea` named `Editor content`, then inspect the exact input before clicking `Run`. Do not treat an `acted:true` UI response as proof of database execution. Read the result grid or actual SQL error (including SQLSTATE) and independently verify significant postconditions. The native helper installed at `efd68e1` supports deep editor controls beyond 500 AX elements. A new query may be unsaved and Chrome can present a separate Leave-site confirmation on tab close. Follow the [tested browser failover runbook](SUPABASE-BROWSER-SQL-FAILOVER-2026-10-17.md). Production SQL reads are qualified for the selected rental-software project, **not** browser DDL or writes.

## Sensitive file staging guard — installed October 17

The current installed `git.add` and `git.commit` guard refuses common credential filename patterns (`.env`, `.env.production`, `.pem`, `.key`, `credentials`, `id_ed25519`, etc.), including `git.add` with `paths:['.']`. A pre-staged fake credential is also refused by `git.commit`; templates such as `.env.example` remain usable. It was tested on live Personal Commands Mac after installed commit `55df73d`, not merely via a source test.

**Still inspect staged diffs and scan for secret CONTENT.** The installed guard only classifies common *filenames* and cannot guarantee that source-code comments, README prose, attached archives, images, historic Git commits or third-party tools contain no secrets. Never print real provider secrets or tokenized URLs into ChatGPT, Git, logs, screenshots, or the clipboard. Treat `--sensitive` Vercel values as write-only and do not claim local runtime verification without a supported independent signal. Preserve approved Full Control and the explicit target/branch rules when doing safe development.
