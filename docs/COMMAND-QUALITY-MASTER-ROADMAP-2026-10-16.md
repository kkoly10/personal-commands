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

## Current measured baseline

Installed service source at start of this audit: `fd76e9da99d2917824cbacb90773b9110c2b7471`, healthy persistent Full, private native HTTP/tunnel. The connected agent enumerated **104 operational tools**; the current ChatGPT tool surface exposed **101 operational tools plus `agent.capabilities`**. `system.resources`, `app.diagnose` and `app.recover` were registered but not callable from this chat — a P1 discovery/integration defect.

Evidence: [full matrix](TOOL-QUALIFICATION-MATRIX-2026-10-16.json) and [read-only and disposable probes](evidence/2026-10-16/). **70 completed individual tool probes: 69 passes, 1 FaceTime app-not-running precondition; 58 distinct passing tools**. This is NOT a 69/70 overall task success rate and not full coverage of the 104 tool inventory. Repeated probes on the same tool count only once for tool breadth. The previously running release's 321/321 automated tests are regression evidence only.

Browser failure: macOS recorded a **Google Chrome segmentation fault** (`EXC_BAD_ACCESS`, `SIGSEGV`, 17:59 local). Later, Chrome had no window and the browser adapter returned zero tabs; opening Chrome restored a New Tab window but not the previous tab set. [Crash observations](evidence/2026-10-16/browser-crash-qa.json). Root cause of Chrome's crash remains undetermined. Browser recovery and preservation/restoration of the user's previous tabs are **not qualified**.

The existing long-running ProcessManager resource lease blocks generic host commands during a server run, causing `ACTION_RESOURCE_BUSY` on a separate localhost API probe. The copied `dev.http_probe` candidate provides a read-only, credential-free localhost GET that does not take the global shell lease. Four tests passed including a live-process/GET concurrency test, but it is **source-only until a versioned release and real ChatGPT tool discovery both succeed**.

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
