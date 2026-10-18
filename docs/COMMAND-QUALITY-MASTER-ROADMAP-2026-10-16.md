# Personal Commands — Command-quality master roadmap

**Updated October 16, 2026. This is the active execution priority.**

## Product directive

Personal Commands exists to perform work on the owner's Mac when the request originates from the owner's phone. **Actual command functionality, self-recovery and measurable reliability now outrank further approval/authorization feature development.** Maintain the existing working Full Control selection, kill switch, Private Human and platform/provider requirements, but do not invent new approval flows, local buttons, credential ceremonies or security architecture as prerequisites to test ordinary commands. Commercial work remains deferred.

The user wants to validate capabilities first, not spend weeks building a control plane for commands that may not work. A tool's presence in a registry, a unit-test pass or an emitted success message is not sufficient. Always verify an independent postcondition on real disposable resources.

## Branch and code reconciliation

Audited every local and remote Git ref visible on October 16; machine inventory: [branch-reconciliation.json](evidence/2026-10-16/branch-reconciliation.json).

- **16 local named branches**, **4 remote-tracking branches** and **13 physical worktrees** were inventoried (counts include the QA branch). All but three local branch heads are already ancestors of the installed `fd76e9d` source. Do not re-merge ancestors.
- Unique outlying commits: `fix/owner-keychain-entitlements-20261015` (1), `owner-signing-provisioning-20261016` (2), `research/durable-owner-auth-20261016` (3). These preserve owner-signing/approval research, are **not merged**, and are expressly deferred rather than discarded.
- The older integrated owner worktree contains 13 tracked modifications and 12 untracked file groups; owner-fix and signing worktrees each contain one tracked modification. All were left untouched. The earlier branding worktree includes the read-only localhost HTTP source candidate; its original untracked copy was preserved. This QA branch contains a separately tested copy.
- Remote `human-remote-v0.5-foundation` remains open as GitHub PR #1 but is already an ancestor of the installed source baseline; no duplicate merge or fresh remote-desktop build.
- The local `main` worktree is behind remote `main`; there is no reason to change it during command qualification. The current feature branch must not silently be merged into `main` or trigger preview/deploy builds.

## Current measured baseline — complete saved-evidence reconciliation

Installed Mac source: 8327d31 after the bounded-command timeout enhancement (earlier tool-call probes ran primarily under 344d078). The Mac agent advertises 105 operational tools, but the current ChatGPT connector exposes 101 plus metadata. Four are missing in this client: system.resources, app.diagnose, app.recover and dev.http_probe.

All 20 saved QA tool evidence files were checked: 104 recorded calls, 98 positive responses, one Chrome-modal UI focus failure, one unmet FaceTime running precondition, and four discovery failures. There are 71 distinct operational tools with at least one positive response, plus the metadata capability-listing endpoint. Tool return acknowledgements are not equivalent to independently confirmed task outcomes.

Chrome had a genuine macOS segmentation fault and later stale system warnings. Verified Chrome-specific dialog recovery restored a usable browser window and form interaction, but not proven old tab-session continuity. An independently suspended System Events process was restored during troubleshooting. The origin of the Chrome segmentation fault is not proven.

A read-only loopback HTTP tool passed its concurrency/negative cases and is in the installed runtime, but the connector catalog remains stale, so direct ChatGPT callability is unqualified. Native macOS command timeouts are now bounded with a separate SIGKILL escalation and clear error codes, verified by five regression tests.

The complete benchmark still requires 100 distinct supported real tasks, no silent wrong-target actions and actual recovery checks. Current source regression suite: 330 passes; do not convert unit-test counts to the real-task success rate.

## Execution priority, without new approval gates

| Priority | Workstream | Independent acceptance |
| --- | --- | --- |
| P0 | Runtime/tool availability and correct output | All advertised operational tool names resolve through ChatGPT, with stable errors and no phantom success; repair the three missing callable tools |
| P0 | App/browser crash recovery | Detect Chrome PID/window replacement, recover a usable window, verify previous tab state or accurately report loss; do not silently erase sessions |
| P0 | Local full-stack command loop | Create/edit/build/test, intentionally fail/fix, start/inspect service, browser exercise, verify persisted data, Git checkpoint and cleanup; no Next.js memory exhaustion |
| P1 | Every tool family under real fixtures | Files, Git, process/terminal, app/UI, browser, archive/download, system, notices/settings, developer CLIs; positive and negative scenarios with independent postconditions |
| P1 | Concurrent monitoring | API read-only probe while server owns its workspace, bounded child memory and correct process shutdown, no global shell contention for safe reads |
| P1 | Disposable Vercel/Supabase development cases | Account/project and environment checked, only an approved reversible development fixture mutated and cleaned up; avoid preview build churn and production |
| P1 | 100+ distinct real tasks / at least 95% supported-task success | Distinct task IDs, retries, latencies, false blocks, wrong-target actions, crashes, recovery and handoffs tracked; never substitute unit-test counts |
| P2 | Remote phone cellular, sleep/reboot stability | Actual owner phone requests work through tunnel without Mac interaction; revoke/reconnect/sleep tests documented |
| DEFERRED | New approval/owner-signing/enrollment features | Preserve branches and existing safeguards; no further feature building during P0/P1 command qualification unless an actual test proves a hard missing requirement |
| DEFERRED | Commercial Guarded/billing/organization features | Unchanged until the personal tool passes qualification |

## Test methodology

1. Create disposable targets and record exact preconditions including foreground app, repository, PID and expected state.
2. Execute one command via **the connected Personal Commands Mac tool**; do not substitute a direct local terminal run as proof of the advertised tool.
3. Independently verify the effect (file content/hash, exit state, remote Git SHA, browser UI, API response, email draft, cleanup).
4. Trigger one relevant failure or interruption; record recovery, not merely success on the happy path.
5. Clean up the exact fixture or intentionally preserve it with its path. Never erase uncommitted WIP, local databases, trusted device state or production assets just to improve a score.
6. Classify every tool: LIVE_PASS, FAILURE, CONDITION_NOT_MET, CLIENT_DISCOVERY_GAP, SOURCE_ONLY, NOT_TESTED or OUT_OF_SCOPE. Keep tool breadth separate from real-task success rate.

**Definition of verified:** 100+ genuinely distinct real tasks, supported-task success >=95% with no wrong-target destructive operations, browser/agent restart and remote continuity proven, plus a categorized and reproducible result for every tool. A 321-test green unit suite is necessary but insufficient.

## Updated status discipline

The historic 59 workstreams and 1,169 archived requirement fragments are preserved. Additions `QA-02` (tool-by-tool execution coverage) and `QA-03` (Chrome lifecycle/session recovery) extend the register without displacing requirements. `QA-01` (100-task soak) remains OPEN. Existing owner-signing development, first-party remote phone approval and commercial security expansion are deferred, not deleted. Preserve functional security safeguards while declining to add new approval prerequisites for routine work.

Supporting files: [scope register](SCOPE-CHANGE-REGISTER.json), [status register](ROADMAP-STATUS.json), [capability registry](CAPABILITY-REGISTRY.json), [architecture fit](ARCHITECTURE-ROADMAP-FIT.json), [historic fragment traceability](ROADMAP-TRACEABILITY.json), and [FS-0..FS-9 benchmark](PERSONAL-FULLSTACK-CAPABILITY-BENCHMARK.md).

## Additional live browser interruption diagnosis

After the Chrome segmentation fault, the **System Events** process was independently found in a suspended T state. Its normal AppleScript queries failed across otherwise running applications; an exact-PID SIGCONT changed it to S. Native helper inspection then identified a CoreServicesUIAgent warning that Chrome was not responding and a separate Chrome Problem Reporter window. The browser webpage was visibly loaded behind them, but the modal caused `ui.focus_element` to fail with `CONTROL_MISSING`. These are distinct external-process and macOS-modal recovery requirements, not permission failures. Evidence: [browser-crash-qa](evidence/2026-10-16/browser-crash-qa.json).

The current source candidate adds only a **known-Chrome-crash-dialog** recovery to the existing `app.open` tool. It matches Apple system process executables and Chrome-specific messages, presses only OK, and reports whether Chrome has a window afterward. It does not dismiss unknown prompts. Source compilation passed; **live installed acceptance is pending** and should not be inferred from successful compilation.

## October 16 continuing adversarial round (source candidate)

Live tool probes exposed an unrequested **output-unmute** on system.set_volume, a FaceTime startup WINDOW_MISSING failure, and volatile Chrome tab indices; others (clipboard round trip, Finder, Settings, app update discovery, disposable Trash) worked. New source fixes preserve audio mute, independently verify browser tab target in its own window, distinguish stale from timeout, support long tab lists, make communication readiness explicit and bound subprocess execution in four more tool families. **349/349 source regression tests passed; installation and live postconditions still required.** See [operational evidence](evidence/2026-10-16/operational-hardening-round.json). No FaceTime call, email, software installation or production change was used as a test.

## Latest verified tool-hardening release (October 16)

The corrected source b15bef4f was installed with the previous release verified as rollback, 349/349 tests passed and Full Control retained. Audio mute preservation and exact Chrome tab selection passed real connected-tool tests; Mail opened and OS update discovery returned without mutation. FaceTime window readiness now reports an explicit unavailable condition, not false success. Remaining test classes include four missing ChatGPT client bindings, real Mail send/FaceTime call only with safe test recipients, and 100 real workflows. [Latest post-install evidence](evidence/2026-10-16/operational-postinstall-verified.json).

## Static tool-discovery defect resolved in existing plugin

A Refresh tools action was performed on the existing connected Personal Commands Mac plugin, not a new app. Subsequent inventory exposed all 105 runtime operational tools. The four previously missing tools were individually tested live, including verified PID resume and a concurrent-server loopback API probe. [Connected evidence](evidence/2026-10-16/operational-refresh-live-verification.json). Communication sends, provider sign-in, app installs and disaster recovery remain open acceptance scenarios. Registered/callable does not mean fully end-to-end qualified.

## Visible Terminal.app execution recovery — tested source

An older Terminal GUI had no working window and macOS open -a repeatedly returned a timeout. The adverse fix is not only a clearer error: the source now attempts a read-only ready-window probe, launches a fresh normal Terminal instance with open -n only if needed, submits the shell command exactly once, verifies the returned Terminal tab/window reference and reads a unique exit marker from that tab. Actual source-level Mac execution created a disposable file, matched its exact contents with Personal Commands filesystem.read and correctly returned deliberate nonzero exits (1 and 7) including quoting with an apostrophe in the cwd. **358/358 tests passed**. Existing Full Control remains unchanged. **Pending:** install cd2288c release and test terminal.app_run through ChatGPT itself. [Exact evidence](docs/evidence/2026-10-16/terminal-functional-recovery.json).

## Owner self-delivery, iMessage and desktop chat acceptance (October 16)

Real Personal Commands Mac mail.send delivered two emails to the owner primary Gmail, one plain and one with a text attachment; the connected Gmail inbox independently confirmed receipt. The signed com.openai.codex ChatGPT desktop app was opened and a known conversation was selected through Cmd+K, clipboard-preserving query paste, and Ctrl+1; screen evidence verified the intended title and messages, though its Accessibility tree is sparse. The Mac Messages UI sent an iMessage to the owner iCloud address showing the exact outgoing bubble and Delivered. The new native Accessibility Messages tool source also delivered a real self-message and passed the 379-test suite. Four source endpoints messages.open, messages.status, messages.prepare, messages.send await installed client acceptance. See the communications-desktop-qa.json evidence.

App installation passed for a temporary portable signed application with valid copied signature and Gatekeeper; cleanup moved only that temporary copy to Trash. SIP-protected built-in system apps remain a separate unsupported-copy scenario, not permission to disable SIP.

## Real TikTok authentication and Messages window startup QA

Official TikTok profile session A was logged out and a distinct account B authenticated with an actual email/password form. Chrome exposed duplicate AX nodes for one modal Log out button, fixed by exact shared-frame semantics and a single focus-verified activation. Login inputs lacked AX names; placeholder-based matching selected exact email and secure password fields. The email entry was read back, password remained redacted, and an authenticated profile with Edit profile became visible. Chrome flagged the supplied password as previously exposed in a breach; a rotation is recommended. No two-step challenge appeared. No password/email literal or screenshot was committed. The existing four Messages tools are visible in ChatGPT and a real self iMessage was Delivered. Initial messages.open returned WINDOW_MISSING despite opening the app; source now waits for window readiness and passed three new regression scenarios. All source regressions: 383 passing. Evidence: docs/evidence/2026-10-16/tiktok-auth-and-messages-acceptance.json.

## Final TikTok and Messages readiness acceptance

Release a59b22a6 passed preflight, rollback and real installed checks under existing Full Control. Native Chrome semantic click disambiguated the same-frame duplicate TikTok logout button and restored sign-out functionality. The real username/email and redacted secure-password inputs worked using exact placeholder targeting; login succeeded into a different authenticated TikTok account than the previous session and persisted after app switching. No 2FA was requested. Chrome warned the submitted password appeared in a breach, so rotation is recommended. The connected Messages tools prepared and Delivered a self iMessage; after a normal quit with no unsent draft, messages.open cold-started the app from Chrome and reported recoveredAfterPoll:true. All 109 installed operational tools are now discoverable; global 100-task acceptance and cross-site MFA remain open. No password, email literal or account screenshot was committed. Evidence: docs/evidence/2026-10-16/tiktok-auth-final-live-verification.json.

## October 17 — FS-9 flagship exercise and actual G2 status

The active Mac release `efd68e1` stayed healthy in Full Control. One disposable full-stack app was created, deliberately failed one of five tests, was repaired to 5/5, pushed on an isolated GitHub QA branch with exact SHA and independently fetched source, run as a real Node HTTP service, controlled in Chrome through semantic actions, exercised for persisted state across a true process restart, and verified through its API and actual server logs. A unique Vercel **Development-only** canary was created and consumed by the app through `vercel env run`, then independently confirmed removed; no preview or production deployment was created. The Mac Supabase CLI's actual `403 database_write` denial was reported without reauthentication; the separate Supabase MCP read-only connector returned the expected `42` from the exact project. Wrong-window browser actions were denied without side effects. The remote QA branch, browser tab, Node processes, variable and local fixture were cleaned up.

**G2 remains OPEN.** This is a genuine integrated **non-preview** FS-9 workflow, not a production deployment or app-native Supabase Postgres connection. FS-5 CLI privileges, FS-6 real secret rotation, FS-8 broader Git/network failure cases, FS-9 preview/app-database connection and QA-01's 100 distinct real-task 95% target still remain. One 20-step composite scenario counts as **one** independently scoped benchmark task, not 20. [Full report](FS9-FLAGSHIP-EXECUTION-2026-10-17.md) · [Executed evidence](evidence/2026-10-17/fs9-flagship-end-to-end-verified.json). Earlier dated baseline counts remain historical, not current.

## October 17 — FS-6 secret lifecycle and FS-8 real failure recovery

The installed Personal Commands Mac source `55df73d` remains healthy in Full Control, with all 408 source tests passing and immutable release preflight/rollback checks completed. A genuine credential-staging flaw was found: the old installed `git.add` tool staged a **fake** `.env.production` when the isolated repo lacked `.gitignore`. The installed fix now refuses credential-like path staging (explicit and whole-repo) and refuses committing a matching file already staged through other Git tooling. Safe `.env.example` remains stageable and committable. All live outcomes were independently verified in disposable clones, and no QA secret was pushed.

Vercel `qc-preview` Preview configuration tests verified exact hash-based runtime injection, incorrect-value rejection, rotation and deletion for an `encrypted/config` test value, plus metadata-based create/update/remove for a write-only `sensitive/secret` variable. Its sensitive contents could not be independently retrieved via local `env run`; that limit remains explicitly **unqualified**, not a success. A fresh CLI listing showed all three QA variables absent from Development, Preview and Production.

FS-8 exercises proved actual Git non-fast-forward refusal, same-line conflict, resolution retaining both writers, unreachable Git remote handling and scoped local HTTP 503/403, idempotent post-commit response uncertainty, bounded retries, timeout recovery and missing/malformed config handling. These were executable disposable resources, not simulated provider outages. The catastrophic command classifier's false-positive response to a quoted `reboot` remains open; the safety filter was not weakened.

**G2 remains OPEN**, FS-6/FS-8 marked LIVE_PARTIAL with installed functional evidence, and QA-01's 100 independent tasks at >=95% is **not** certified. [FS-6/FS-8 report](FS6-FS8-RELIABILITY-ACCEPTANCE-2026-10-17.md) · [case evidence](evidence/2026-10-17/fs6-fs8-live-reliability-and-git-secret-guard.json).
