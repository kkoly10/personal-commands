# Personal Commands — FS-9 flagship multi-service execution

> **Latest c1 result:** [Protected Preview acceptance](G2-PREVIEW-QA-2026-10-17.md) supersedes the earlier Preview blockers below. FS-9 is accepted for its representative workflow; G2, remaining FS-6/FS-8 scope, physical device checks and daily-use qualification remain open. Earlier phase results are retained as history.


**Date:** October 17, 2026

**Command channel:** The installed Personal Commands Mac MCP agent, controlled from ChatGPT on the owner's phone

**Disposition:** **LIVE PARTIAL — integrated local cloud-development workflow verified; preview deployment and direct app-to-hosted-Supabase connection untested.**

**Evidence:** [FS-9 recorded execution and cleanup](evidence/2026-10-17/fs9-flagship-end-to-end-verified.json)

## Why this run matters

This benchmark is one deliberately continuous engineering task, rather than isolated command successes stitched into a completion claim. It used a disposable standalone Node.js full-stack application and one short-lived QA GitHub branch. The owner had approved progressing with the FS-9 recommendation but did not separately authorize Vercel preview deployment or new paid cloud resources. Production SaaS business data and code were not changed.

## Actual multi-service result

| Roadmap area | Side effect and independently checked result | Result |
|---|---|---|
| FS-0 — Connection | Existing Mac agent healthy in Full Control, owner trust active, source `efd68e1` | **PASS for online session**; reboot/phone-cellular resilience still open |
| FS-1 — Coding | Created a persistent local app with HTML/CSS/JS UI, HTTP API, JSON data store, validation, idempotent POST, tests and README. Deliberate summary bug produced 4/5 tests passing; surgical repair produced 5/5 | **PASS this feature/failure/fix case** |
| FS-2 — Terminal/process | Actual managed Node server bound localhost, emitted inspectable logs, terminated and refused traffic, then restarted with persisted task state intact | **PASS this process scenario** |
| FS-3 — Git/GitHub | Local isolated Git repository committed 10 files on `qa/fs9-flagship-20261017`; remote push SHA `19226331...` verified by the Mac and independently by GitHub connector source/commit reads | **PASS remote checkpoint**; branch later deleted |
| FS-4 — Vercel | Exact `qc-preview` project and team, unique Development-only variable, zero matches in Preview/Production; executed the application inside `vercel env run` to verify runtime injection, API write/read and health | **PASS non-deployment cloud configuration** |
| FS-5 — Supabase | Mac hosted CLI `SELECT` failed with **403 missing database_write**; direct connected Supabase MCP read-only query on exact intended `rental-software` ref returned marker plus `42` | **PASS fallback**, **CLI scope unresolved** |
| FS-6 — Secrets/env | No existing provider variable values printed; new non-sensitive canary was consumed then removed, remote and runtime absence confirmed, ignored local data/config stayed out of Git | **PARTIAL**; real secret injection/rotation and leak-scan adversarial cases still open |
| FS-7 — Browser/SaaS | Chrome received actual task title via AX field and clicked Add task; independent local API readback proved persisted row. Mark done worked and completed-count UI agreed with API | **PASS local browser/API**; broad SaaS admin and authentication scenarios open |
| FS-8 — Adversarial/recovery | Failed unit test repaired, real Supabase CLI 403 led to direct connector fallback without copying credentials, port became unavailable after stop then healthy after restart, wrong-site browser action denied `TARGET_MISMATCH` | **PARTIAL**; missing env, Git conflict, broader network outages and crash recovery open |
| FS-9 — Connected flagship | The same disposable app passed code/test/GitHub/Vercel-Dev/Supabase read/browser/log/cleanup sequence from this chat | **LIVE PARTIAL**, not an actual deployed preview |

### The concrete effects

The browser created one task named `Verify the FS9 flagship browser flow`, changed it to done, and displayed `1 total · 1 completed · 0 pending`. The local API agreed, including after stopping and restarting the Node server. This proves persistence beyond the unit-test store fixture.

The Vercel Development canary `PC_FS9_FLAGSHIP_20261017_X4` was absent before creation, present exclusively in Development, and passed through `vercel env run` into a real temporary HTTP application. After its deletion, both a fresh Vercel remote listing and a new runtime process confirmed absence. The local `.env.local` was not present afterward, and provider secrets were not printed.

GitHub's connector independently fetched the exact QA source and tests from remote commit `19226331e6d26ce986cada1e234c65f86d07cc91`. After verifying the remote SHA had not changed, the exact QA branch was deleted; a second independent GitHub branch search found no matching ref. No PR or `main` merge was performed. Existing CI only triggers on main pushes or pull requests; the temporary QA branch did neither.

### Failures observed without misleading classifications

The Supabase CLI's hosted database query returned a real `403` missing `database_write`, consistent with earlier account mismatch evidence. The benchmark did **not** claim this fixed the Mac CLI. It used a different, authorized Supabase MCP connector for the read-only result.

The first release of the app's completed-summary logic intentionally counted all tasks as done. The automated test failed; the source was patched, retested and then validated through an actual browser action. An app-server shutdown caused `dev.http_probe` to return `LOCAL_HTTP_UNAVAILABLE`; a fresh server process recovered and read the persisted state. After the QA browser tab was closed, attempting the former UI action against another site's foreground window returned `TARGET_MISMATCH`, without changing the task.

### Disposal and non-effects

- Development-only Vercel canary: **removed**, remote listing and fresh runtime independently confirmed absence.
- Supabase production schema and data: **no writes**. Only a constant read-only query on an identified project.
- QA GitHub branch: **deleted**, exact ref independently absent. Main stayed untouched.
- Local Node process: both sessions exited, port 55271 stopped responding.
- Chrome: extra QA tab closed, original two tabs preserved.
- QA worktree and ignored persistent JSON task store: entire uniquely named directory moved to macOS Trash. Other worktrees and the unrelated pre-existing untracked Mail evidence were preserved.
- No Vercel preview/build or new paid resource, no production deployment, no secret copy, no provider reauthentication.

## Acceptance decision and next gate

**Do not close G2 or certify all of FS-9 yet.** This was a genuine end-to-end, one-task **non-preview** proof, not a deployed, production-grade cross-service stack. Two material missing elements are a separately authorized non-production preview with deployment/log checks, and an application-level authenticated Supabase connection to a designated test database. The Mac CLI permission mismatch also remains.

Continue G2 with these items while preserving the current personal-first/command-quality priority:

1. Resolve Mac Supabase CLI account/permission scope legitimately, or document the MCP/browser fallback as the supported path for that exact project.
2. Qualify FS-6 real secret injection/rotation and secret-exposure refusal without printing provider secrets.
3. Rehearse FS-8 Git conflict and transient network/CLI failure recovery with exact, disposable targets.
4. Evaluate whether a non-production Vercel preview is needed to close FS-9; obtain separate authorization and avoid build churn.
5. Carry out the separately counted QA-01 **100+ distinct real-user tasks at >=95% success**, with wrong-target actions, legitimate human handoffs, latency, crashes and recovery tracked. A 20-step one-task workflow is **not 20 independent user tasks**.

No changes to G3–G7 or commercialization scope are authorized by this test.

## Later October 17 qualification continuation

See [the reconciled G2 execution report](G2-EXECUTION-2026-10-17.md) for installed transfer-content repairs, 100 controlled tasks (99 first-attempt passes), resolved Supabase CLI scope and isolated hosted CRUD, plus the exact pending Keychain/app/preview acceptance. This historical phase remains preserved; the current roadmap ledger carries the newer evidence without claiming daily-use soak or full G2/FS-9 closure.

The still-later [b2 hosted QA report](G2-HOSTED-QA-2026-10-17.md) records the now
passed app-native verified TLS/CRUD/browser path and complete disposable hosted
schema/role/Keychain cleanup. The obsolete Keychain handoff no longer blocks that
test. The app has 23 passing regressions. The actual protected Preview and its
runtime/log acceptance remain pending explicit authorization; FS-9 stays open.
