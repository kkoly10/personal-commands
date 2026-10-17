# Personal Commands — Operational tool adversarial round

Date: October 16, 2026. Execution branch: `fix/operational-tool-hardening-20261016` (forked from the completed command-QA branch).

## Priority and boundary

Actual phone-originated command functionality, verified results and recovery remain the product priority. Existing Full Control, macOS requirements and private connection are preserved. No new approval workflow or commercial feature is included in this patch. All fixtures were disposable; no email was sent, no FaceTime call was placed and no production cloud resource was modified.

## Connected-tool probes against installed prior release `8327d31`

| Tool / scenario | Result | Independently checked? |
| --- | --- | --- |
| clipboard.read/write | Passed; original clipboard restored | Yes, exact round trip without exposing original contents |
| app.open_path on disposable text file | Positive open request; TextEdit present | Partial; exact document window not yet verified |
| settings.open(sound) | Passed | Yes, Sound was foreground System Settings pane |
| system.notify | Accepted | No delivery confirmation; tool reported `deliveryVerified:false` |
| app.update_check | Returned Homebrew/App Store update data | Read-only result; no updates installed |
| app.check_for_updates_ui(TextEdit) | Correctly reported no matching menu | Negative test; no updater action performed |
| filesystem.trash | Passed | Disposable source file absent afterward |
| system.set_volume(44) while output muted | **Live defect**: changed mute to unmuted | Yes; original mute immediately restored |
| browser.switch_tab (public disposable tabs) | Index switch worked when current; indices shifted when initial Chrome New Tab vanished | Yes, subsequent URL checks; old implementation did not enforce this |
| facetime.status immediately after launching FaceTime | `WINDOW_MISSING` | Genuine startup/accessibility condition; no call placed |
| app.install_file(non-app), system.eject_volume(nonexistent), download.cancel(nonexistent) | Rejected invalid/absent targets | Negative input validation only, not successful install/eject/cancel |
| automation.applescript | Disabled in current config | Configuration restriction, not executable failure |

## Serial adversarial outcomes implemented in source

1. **Shared native process timeouts:** `system-extended`, `app-management`, `browser`, and `mail` now use the bounded process launcher, which has a TERM → KILL escalation, finite output buffer, predictable error codes, explicit environment support, and an optional expected-nonzero result mode. A suspended Apple Events helper must not leave a command hanging forever. Browser and Mail translate timeout errors to their own error types without leaking Mail script contents.
2. **Audio controls:** `system.set_volume` now reads mute and level, rejects invalid values, leaves exact no-op requests untouched, restores mute after changing level, verifies postconditions and attempts rollback on failed verification. The live pre-fix unmute error is preserved as regression evidence.
3. **Browser tabs:** the tool now checks the fresh tab list, uses an exact targeted lookup when the bounded list omits a valid tab (including sessions with more than 200 tabs), verifies active index in the requested window (not just foreground), checks the selected URL, and preserves real timeout/permission errors. A stale or redirected tab cannot be silently claimed as switched.
4. **FaceTime readiness:** read-only status maps a temporarily missing window to `{available:false,reason:'WINDOW_MISSING'}`. Call preparation tolerates a bounded period of missing window startup, but the caller still must explicitly confirm before a call could occur.
5. **Mail:** AppleScript execution is bounded, terminated on hang, limits output and returns sanitized automation error messages. No mail sending test was performed.

## Source acceptance

- **349/349 tests pass**, zero failures/skips (local test log `/tmp/pc-operational-allfamilies-full-20261016.log`).
- JavaScript dependency/syntax check and 61-workstream/1,169-fragment roadmap integrity checks pass.
- New deterministic tests cover zero-side-effect volume no-op, preserved mute, rollback, wrong browser URL/window, stale tab indices, ignored tab switch, FaceTime startup and Mail timeout/redaction.

## Outstanding before qualification

- Installed release b15bef4f passed isolated preflight and prior rollback verification. The connected agent reconnected healthy in Full Control; live audio mute preservation, browser tab switching, Mail open, update discovery and OS software update checks were verified. See [post-install evidence](evidence/2026-10-16/operational-postinstall-verified.json).
- Four ChatGPT client tool bindings remain missing: `system.resources`, `app.diagnose`, `app.recover`, `dev.http_probe`; the installed runtime reports them but this conversation's callable catalog does not.
- Real FaceTime call, Mail send, software installation/update, external drive eject and phone cellular/restart conditions require dedicated targets; negative validation is not a successful positive-operation test.
- Chrome crashed in a previous run. Session/tab restoration after an OS/browser crash and the 100-distinct-real-task success threshold remain open.

## Adversarial principle

Tool acknowledgements, correct negative denials, source unit tests and independently verified positive side effects must be counted separately. Do not inflate a supported-task reliability percentage using repeated or simulated calls.

## Verified existing-plugin tool refresh

The existing private ChatGPT plugin Refresh tools action was activated after release b15bef4. All 105 operational tools now appear in the callable catalog. The four previously missing actions (system.resources, app.diagnose, app.recover and dev.http_probe) were each exercised with real safe fixtures. The localhost probe worked while a managed HTTP server was running, and Calculator was resumed by exact PID and then quit. This resolves the catalog gap but not the broader 100-task qualification. [Refresh evidence](evidence/2026-10-16/operational-refresh-live-verification.json).

## Adversarial functional repair: Terminal.app

A prior narrow patch classified a hung visible Terminal app correctly but left the tool unable to run commands. A non-destructive open -n launch yielded an actual Terminal zsh window. AppleScript do script and get contents of the exact tab were proven functional. The source was repaired to reuse a responsive window or launch a new one, submit once, and independently confirm an exit code. Real source invocation produced observable files and accurate shell failure codes, not just an acknowledged tool call. The stale process was not force-terminated after a tool authorization denial; shell and GUI contents are not returned in tool errors. Installed-tool acceptance still pending. [Proof](docs/evidence/2026-10-16/terminal-functional-recovery.json).

## Actual communications and chat-navigation effects

Two emails sent from Mac Mail to the verified owner primary inbox were independently found in Gmail, including a real attachment. The existing ChatGPT desktop bundle opened a previous chat via Cmd+K and exact result shortcut; its custom UI does not expose full Accessibility semantics, so this is a keyboard/screenshot-verified path, not generic semantic search. macOS Messages iMessage self-delivery was verified using exact recipient, iMessage composer, cleared message field, outgoing bubble and delivery state. Four dedicated messages.* commands have been added and unit-tested with wrong-target/SMS/duplicate cases; installed tool acceptance pending. Evidence: docs/evidence/2026-10-16/communications-desktop-qa.json.

## Real TikTok authentication and Messages window startup QA

Official TikTok profile session A was logged out and a distinct account B authenticated with an actual email/password form. Chrome exposed duplicate AX nodes for one modal Log out button, fixed by exact shared-frame semantics and a single focus-verified activation. Login inputs lacked AX names; placeholder-based matching selected exact email and secure password fields. The email entry was read back, password remained redacted, and an authenticated profile with Edit profile became visible. Chrome flagged the supplied password as previously exposed in a breach; a rotation is recommended. No two-step challenge appeared. No password/email literal or screenshot was committed. The existing four Messages tools are visible in ChatGPT and a real self iMessage was Delivered. Initial messages.open returned WINDOW_MISSING despite opening the app; source now waits for window readiness and passed three new regression scenarios. All source regressions: 383 passing. Evidence: docs/evidence/2026-10-16/tiktok-auth-and-messages-acceptance.json.

## Final TikTok and Messages readiness acceptance

Release a59b22a6 passed preflight, rollback and real installed checks under existing Full Control. Native Chrome semantic click disambiguated the same-frame duplicate TikTok logout button and restored sign-out functionality. The real username/email and redacted secure-password inputs worked using exact placeholder targeting; login succeeded into a different authenticated TikTok account than the previous session and persisted after app switching. No 2FA was requested. Chrome warned the submitted password appeared in a breach, so rotation is recommended. The connected Messages tools prepared and Delivered a self iMessage; after a normal quit with no unsent draft, messages.open cold-started the app from Chrome and reported recoveredAfterPoll:true. All 109 installed operational tools are now discoverable; global 100-task acceptance and cross-site MFA remain open. No password, email literal or account screenshot was committed. Evidence: docs/evidence/2026-10-16/tiktok-auth-final-live-verification.json.

### October 17 — Cloud CLI and remaining operational acceptance

The installed Full-Control release `c0cba424` completed real Vercel Development environment create/update/remove with exact local runtime readback and verified cleanup; the Vercel connected app's environment endpoint separately returned 403. Supabase CLI generated real local project/migration/function source and executed separate SELECT/CREATE/INSERT/UPDATE/DELETE/DROP statements against a small isolated native PostgreSQL server, independently checked with psql, but hosted CLI SQL/type/function operations returned missing `database_write`, `database_read` and `edge_functions_read` permissions. Its project inventory did not match the connected Supabase account, whose read-only SQL and metadata queries worked. New positive installed tool tests: `download.cancel`, `system.eject_volume`, `facetime.status`, `facetime.prepare_call`, `credential.fill_keychain` (dummy secure field independently confirmed). The latter's native `valueVerified:false` is retained where Accessibility does not expose a secure value. Local containers, actual FaceTime calls, unrelated app updates and the global >=100-distinct-task >=95%-success benchmark remain unqualified. Report: [cloud QA](CLOUD-OPERATIONAL-QUALIFICATION-2026-10-17.md), [per-case evidence](evidence/2026-10-17/cloud-and-remaining-operational-qa.json).

### October 17 — Supabase Studio browser SQL failover and native Accessibility correction

Real Mac Chrome session navigated to the authenticated `couranrllc / rental-software` Supabase Dashboard SQL Editor, ran an exact read-only query, and independently inspected row `pc_browser_qa_20261017 / 42 / postgres`. The next `ui.set_text` reproducibly failed with `CONTROL_MISSING` despite the editor being present at AX index 504; native semantic commands defaulted to traversing only 500 elements. Swift helper now uses 1,200 for `press`, `focus` and `set_text`, retaining 500 for ordinary snapshots and 2,000 as the hard cap. Local binary rebuilt; 405/405 source tests, staged release preflight and 14 rollback tests passed; installed commit `efd68e1` healthy in Full Control. Repeated editor updates then worked with actual input at index 505. A catalog query returned `postgres/true/1` and matched a separately executed read-only query through the Supabase MCP connector. An intentionally invalid query returned PostgreSQL 42601, a recovery query returned 9, and a multiline keyboard-entered CTE returned 10 and 3. Wrong-window Run/set-text attempts rejected `TARGET_MISMATCH`. The unsaved QA snippet was discarded, the Chrome leave-site confirmation handled, and original tabs restored. **No production writes or schema changes attempted.** Evidence: [installed browser SQL acceptance](evidence/2026-10-17/supabase-browser-sql-postinstall-verified.json), [fallback runbook](SUPABASE-BROWSER-SQL-FAILOVER-2026-10-17.md).

### October 17 — Real production browser DDL/DML with complete rollback-like cleanup

With explicit user authorization, the signed-in Supabase SQL Editor for `rental-software` performed actual transaction-scoped CREATE SCHEMA, CREATE TABLE, RLS enforcement and private-role revocation, then ALTER TABLE, INSERT, UPDATE, duplicate-key error `23505`, transactional INSERT/ROLLBACK and DELETE. Independent Supabase MCP database reads verified each meaningful postcondition. For destructive commands, Supabase required a second `Run query` confirmation; the exact SQL and project were verified before the first run, and the result independently checked after confirmation. The test schema contained only `probe` and `probe_pkey`; it was removed by an exact `DROP TABLE` then `DROP SCHEMA` transaction without CASCADE. Final schema/table checks were absent, row count zero and the Supabase migration ledger remained 541 entries with unchanged latest version. The temporary unsaved SQL Editor snippet and extra Chrome tab were discarded; existing tabs and Full Control remained intact. This verifies browser DDL/DML on a disposable production schema **not** versioned migration-history application. See [production write cleanup evidence](evidence/2026-10-17/supabase-browser-production-write-cleanup.json).

### October 17 — Flagship composite real-task recovery and cleanup

One full-stack application was implemented end-to-end through Personal Commands rather than inferred from independent tool ACKs. The actual initial test suite was **4/5**, with a failed completed-summary assertion. A surgical fix produced **5/5**; an actual Chrome form created persisted data and a status button updated it. Real `process.terminate` shut down the Node service, the HTTP probe reported `LOCAL_HTTP_UNAVAILABLE`, and a new process restarted and read the same persisted task. A wrong-window Chrome action returned `TARGET_MISMATCH` with unchanged state. The app's QA GitHub branch was pushed (independent SHA and file readback), then deliberately deleted after verifying exact ref identity; a second GitHub branch search confirmed absence. A Development-only Vercel canary was injected into the application via `vercel env run`, then completely removed; no preview builds. The Mac Supabase hosted CLI's `403` was retained as a defect, not disguised as repaired; separately authorized Supabase MCP returned the expected `42` without a new login. The fixture and all temporary remote/local surfaces were cleaned up.

**Outcome: FS-9 integrated non-preview case passed, but G2/FS-9 full exit is OPEN** for preview and app-native hosted database integration; FS-5 credential scopes and the global 100-task acceptance remain open. One continuous task, 20 tracked substeps. See [full execution evidence](evidence/2026-10-17/fs9-flagship-end-to-end-verified.json).

### October 17 — Installed Git sensitive-path protection and FS-8 conflict/network acceptance

An actual installed `git.add` with a dummy `.env.production` succeeded without `.gitignore`, demonstrating accidental staging risk. The QA file was never pushed and was unstaged and trashed. New source `55df73d` checks Git's NUL-delimited inventory for common credential-bearing filenames before stage and separately checks cached paths before commit. Incomplete inventory fails closed. 408/408 source tests and 14/14 release transaction tests passed; installed source returned `GIT_SENSITIVE_PATH_DENIED` for explicit, whole-tree and already-staged dummy cases, while a safe `.env.example` staged and committed. Protection is filename-based, not a universal content/file-upload scanner.

Other independently observed outcomes: Preview-only encrypted test value was injected/rotated exactly by runtime hash and removed; sensitive write-only value was created/rotated/deleted with metadata evidence only, local plaintext readback unavailable. Real isolated Git non-fast-forward, merge conflict and resolution, unavailable remote, local HTTP 503 transient recovery, no retry on 403, one persisted row after uncertain POST response, idempotency 409, bounded retries, timeout recovery and missing-config repair all passed. An innocuous heredoc containing a quoted reference to `reboot` was overclassified as catastrophic; no policy weakening was made. [Full case evidence](evidence/2026-10-17/fs6-fs8-live-reliability-and-git-secret-guard.json).
