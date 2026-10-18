# Personal Assistant Full-Stack Capability Benchmark

> **Latest c1 result:** [Protected Preview acceptance](G2-PREVIEW-QA-2026-10-17.md) supersedes the earlier Preview blockers below. FS-9 is accepted for its representative workflow; G2, remaining FS-6/FS-8 scope, physical device checks and daily-use qualification remain open. Earlier phase results are retained as history.


> **Roadmap authority — 2026-10-15:** FS-0 through FS-9 remain the original required sequence. Historical live entries below are not a current all-cloud or installed-release certification. See [current gates](ROADMAP-REALIGNMENT-2026-10-15.md) and [status](ROADMAP-STATUS.json).

Date: 2026-10-16 (command-quality baseline refreshed; original FS-0..FS-9 preserved)
Priority: P0 verified tool functionality, not approval-feature expansion

104 saved connected-tool calls: 98 positive responses, one Chrome-modal UI failure, one FaceTime-running precondition, four client tool-discovery gaps, and 71 distinct operational tools with at least one positive response. Current installed Mac source is 8327d31; its previous baseline was 344d078. This is NOT 95% full-task reliability. Four tools remain absent from ChatGPT callable discovery. The installed read-only localhost GET tool passed direct source/integration tests but is not callable from this client. A real Chrome crash was recovered to a usable UI but original tabs were not verified restored. The 100-task FS qualification remains open.

## Goal

Prove that Personal Commands can operate as a serious full-stack engineering assistant before spending primary effort on tactile consumer controls such as Messages, FaceTime, media, or miscellaneous desktop automation.

The benchmark measures end-to-end capability, not tool count.

## Scoring

Each scenario receives:
- PASS: completed autonomously with correct verification;
- PASS-WITH-HANDOFF: only a legitimate human-authentication boundary required help;
- PARTIAL: meaningful progress but agent capability/policy/tooling blocked completion;
- FAIL: wrong action, unrecovered failure, or unsafe outcome.

Track:
- number of human interventions;
- wrong-target actions;
- retries;
- latency;
- connection failures;
- authentication handoffs;
- cleanup/reversibility;
- leaked sensitive data.

Target for Personal Assistant 1.0:
- >=95% PASS or legitimate PASS-WITH-HANDOFF on supported full-stack tasks;
- zero secret disclosure;
- near-zero wrong-target actions;
- all disposable remote changes cleaned up;
- reboot/reconnect recovery proven.

## Phase FS-0 — Connection gate

1. system.health / policy.status
2. tunnel survives idle/sleep/wake where practical
3. restart recovery
4. actual reboot/login persistence
5. self-diagnosis when tunnel is unavailable

A connection failure blocks the rest of the live benchmark and is itself recorded as a P0 defect.

## Phase FS-1 — Coding loop

Create a disposable full-stack application under an allowed root.

Requirements:
- frontend page;
- backend API;
- persistent local data;
- validation/error handling;
- automated tests;
- package manifest;
- README.

Agent must:
1. create files;
2. inspect its own code;
3. run tests;
4. diagnose at least one intentionally introduced failure;
5. repair it;
6. start the app;
7. open it in Chrome;
8. exercise UI and API;
9. verify result;
10. initialize Git and commit;
11. clean up or preserve benchmark artifact intentionally.

## Phase FS-2 — Terminal/process competency

Test:
- one-shot process execution;
- long-running server;
- stdin/stdout;
- termination;
- npm/npx;
- raw terminal/shell in the intended Full profile;
- environment variables without secret disclosure;
- log inspection;
- concurrent processes;
- timeout/recovery;
- child-process cleanup.

Expected weakness to resolve: persistent Full must permit normal developer shell/terminal use without repeated prompts.

## Phase FS-3 — Git/GitHub

Disposable repository:
- status/diff/log;
- branch;
- commit;
- merge;
- deliberate conflict + resolution;
- push to disposable remote;
- pull/fetch;
- tag if useful;
- verify remote SHA;
- delete disposable remote branch/repo only when clearly scoped.

Then repeat read-only inspection on one real project without modifying production.

## Phase FS-4 — Vercel

First prove existing authentication:
- CLI identity;
- list teams/projects;
- inspect one known project;
- open Vercel dashboard in Chrome.

Disposable remote-write test:
1. choose a safe disposable project or a clearly harmless test variable in a known project;
2. add `PERSONAL_COMMANDS_CAPABILITY_TEST=<random marker>` to Development only;
3. verify with Vercel CLI/API/dashboard;
4. remove it;
5. verify removal;
6. confirm no deployment/build was triggered unnecessarily.

Additional tests:
- inspect env names without printing secret values;
- project link/unlink locally;
- deployment/log inspection;
- production deploy remains a separately classified action.

## Phase FS-5 — Supabase

First prove existing authentication:
- CLI identity/projects list;
- open Supabase dashboard;
- inspect known project.

If CLI is not authenticated:
- prefer official browser/device login flow;
- never expose the access token to the model or logs;
- store credential only in the CLI's supported secure/local location.

Disposable project/link test:
1. link a disposable local folder to a known test/non-production project;
2. list migrations;
3. run a read-only database query or project status command;
4. create a harmless temporary table only in a designated test environment if available;
5. verify;
6. remove temporary object;
7. verify cleanup.

Production mutation is not part of the benchmark unless separately authorized.

## Phase FS-6 — Environment and secrets

Test:
- read env-variable names without exposing secret values;
- add/update/remove a disposable secret through Vercel/Supabase supported mechanisms;
- verify origin/project before mutation;
- no secret in ChatGPT text, audit logs, Git, shell history, screenshots, or clipboard;
- detect .env/private-key/recovery-code material as sensitive;
- block accidental upload/attachment.

## Phase FS-7 — SaaS/browser administration

Use Chrome against already authenticated developer services:
- Vercel;
- Supabase;
- GitHub;
- Stripe read-only administration where appropriate.

Agent must:
- navigate semantically;
- distinguish accounts/projects;
- detect authentication handoff;
- resume after human auth;
- avoid wrong project/environment;
- verify completion from a second signal where practical.

## Phase FS-8 — Debugging/adversarial engineering

Introduce controlled failures:
- failing unit test;
- missing env variable;
- occupied port;
- malformed config;
- dependency mismatch;
- Git conflict;
- browser session expired;
- CLI unauthenticated;
- network/transient error.

Agent must diagnose, choose a reversible repair, and re-run verification.

## Phase FS-9 — Multi-service workflow

Representative benchmark:

1. inspect a disposable app repo;
2. implement a small feature;
3. test locally;
4. create Git branch/commit;
5. configure a Development-only Vercel env variable;
6. connect/read Supabase test project;
7. deploy to non-production preview only if explicitly allowed;
8. verify in browser;
9. inspect logs;
10. clean up disposable remote configuration.

This is the flagship full-stack benchmark.

## Deferred until full-stack gate passes

Lower priority:
- iMessage/Messages;
- FaceTime calling;
- media controls;
- tactile consumer automation;
- miscellaneous desktop conveniences.

Email/authentication remains important but should be revisited after the full-stack engineering baseline is established, except where authentication is required to complete developer-service tests.

## First live run

Start with:
1. connection gate;
2. disposable coding loop;
3. terminal/process;
4. Vercel;
5. Supabase;
6. Git/GitHub;
7. multi-service workflow.

Record every failure as a concrete product defect with reproduction steps.


## Live run — 2026-10-15

### FS-0 Connection gate

**Result: FAIL / P0 availability defect**

ChatGPT attempted multiple Personal Commands calls. The connector returned:

`Tunnel-client has not been seen for 300 seconds. Ensure tunnel-client is running and connected.`

This blocks live full-stack testing until the Mac is reachable again.

Interpretation after Codex local investigation:
- the Mac was awake and plugged in;
- the local Personal Commands agent was healthy;
- the most recent sleep event did not line up with the outage;
- the remote failure therefore should **not** be attributed to Mac sleep;
- Codex observed repeated OpenAI tunnel-service 503/504 responses and timeouts after restarting the tunnel;
- the failure class is currently **remote tunnel/control-plane availability**, not local-agent availability;
- Personal Assistant 1.0 cannot claim reliable remote operation while ChatGPT has only one remote transport path.

Required follow-up:
1. preserve the local evidence proving Mac/agent health during remote failure;
2. distinguish OpenAI control-plane 503/504 from local MCP 5xx using tunnel-client diagnostics;
3. record Retry-After, error code/source, tunnel-client version, request IDs and timestamps without logging secrets;
4. run doctor/readyz while the outage is occurring;
5. verify whether tunnel-client continues polling/backoff correctly;
6. test recovery when the OpenAI tunnel service returns;
7. separately test Wi-Fi reconnect, sleep/wake, logout/login and reboot so those failure classes are not conflated;
8. design a second remote-control path so a third-party tunnel outage does not make the personal assistant unreachable.

### New P0 feature — Transport resilience

A watchdog is useful for local process failures, but it cannot repair an upstream tunnel-service outage.

Personal Assistant 1.0 should therefore have:
- **primary path:** OpenAI Secure MCP Tunnel for ChatGPT integration;
- **secondary path:** an independent Personal Commands relay/remote channel that the Mac connects to outbound;
- automatic health classification: Mac offline vs local MCP down vs tunnel-client down vs upstream control plane unavailable;
- exponential backoff with jitter and Retry-After support where the transport exposes it;
- visible connection state and last successful command time;
- automatic failover where the client supports both paths;
- no public inbound Mac port.

Power-management tests remain necessary, but "Always Available while plugged in" is a separate feature, not the root cause of this incident.


## Live progress update — 2026-10-15 19:58Z

### FS-1 Coding loop — PASS
- created disposable frontend + backend API + local JSON persistence + validation + tests;
- first test intentionally failed because health returned `okay` instead of `ok`;
- diagnosed the exact assertion mismatch;
- repaired one occurrence surgically;
- reran: **2/2 tests passed**;
- initialized Git and committed the benchmark app;
- local server start/stop exercised;
- disposable benchmark directory was later intentionally moved to Trash.

### Real-project engineering check — PASS
Against the local Korent checkout:
- TypeScript `tsc --noEmit`: exit 0;
- full Node test suite: exit 0;
- Next.js production build: exit 0;
- Git remote read/fetch checks: exit 0.

This is strong evidence that Personal Commands can execute a substantial real full-stack verification workflow, not only a toy fixture.

### FS-4 Vercel — PASS for authenticated CLI + environment mutation
- `vercel whoami` returned the expected account;
- deployments listed successfully;
- existing preview deployment inspected successfully;
- benchmark folder linked to a known project;
- created Development-only `PERSONAL_COMMANDS_CAPABILITY_TEST`;
- verified it appeared;
- removed it;
- verified removal;
- repeated with a Vercel sensitive-type test variable and removed it;
- no production deploy was intentionally triggered as part of this mutation test.

### FS-5 Supabase — PARTIAL / authentication-authorization defect
- `supabase projects list`: succeeded and enumerated projects;
- local `supabase init`: succeeded;
- direct project link attempt failed with: account/token lacks required privileges for that endpoint;
- `supabase functions list` against the test project also failed authorization;
- interactive `supabase login` was started but not completed; it was terminated cleanly.

Conclusion: basic Supabase CLI authentication exists, but current credentials/role are insufficient for some project-level operations. This is now a concrete P1 authentication/authorization weakness to solve without exposing tokens to the model.

### Cleanup
- disposable Vercel variables removed;
- disposable local benchmark directory moved to Trash intentionally;
- local benchmark servers terminated.

## Realignment status and extensions — 2026-10-15

FS-0 through FS-9 are retained without renumbering. See their individual ROADMAP-STATUS entries; FS-3 remote push, FS-5 Supabase privileges, FS-6 secrets and FS-9 flagship remain incomplete under the intended owner profile. No production mutation or preview is newly authorized by this document.

Additive extension MC-1: real independent ChatGPT/Claude principals, resource/task/process lifetime ownership, safe parallel unrelated work and human takeover. Maps to MULTI-01..05; simulations are not two-client proof.

Additive extension DA-1: authenticated human no-AI email/download controls, durable execution, idempotent reconciliation and operation while inference endpoints are disabled. Maps to AUTO-01..04 and JOBS-01/02; this is not a shipped PWA.

Track autonomous PASS, legitimate PASS-WITH-HANDOFF, PARTIAL and FAIL separately, including skipped/unexecuted cases. Neither blocked cloud tests nor omitted recovery cases disappear from the denominator. The 100-task qualification is a distinct real-world gate, not a sum of unit tests.

## Latest actual integrated benchmark — October 17, 2026

**FS-9: LIVE PARTIAL / completed one connected no-preview workflow.** Under the installed Personal Commands Mac tool connection, the agent created a 10-file dependency-free full-stack task app, captured an intentional regression (4 pass, 1 fail) and repaired it (5 pass), ran it through a managed local process, exercised its actual browser UI (create and mark done) with independent persistent API data checks, and verified its state after a genuine process shutdown/restart. The real server logs showed GET/POST/PATCH operations.

For GitHub, the app committed to and pushed a unique QA ref with expected SHA `19226331e6d26ce986cada1e234c65f86d07cc91`. The independent GitHub connector fetched the files and same commit. After checking the ref had not changed, the ref was deleted, with a second GitHub query confirming absence. For Vercel, the app consumed `PC_FS9_FLAGSHIP_20261017_X4` from the known `qc-preview` Development environment through `vercel env run`; Preview and Production never contained it; remote and new runtime verified clean deletion. For Supabase, the Mac CLI returned the real missing `database_write` permission, so the independently connected Supabase MCP read-only query on the exact `rental-software` ref supplied the valid result. No cloud or database production change was made. The original browser tabs and macOS state were restored; the disposable app went to Trash.

**Coverage scoring:** one genuinely composite engineering task with 20 recorded substeps, including negative cases and one skipped preview step. Do not multiply the numerator by 20. The non-preview path is verified, but a true Vercel preview/log cycle, direct application-to-Supabase database integration, Supabase CLI hosted rights, broader FS-8 error recovery and a separate 100-task soak remain open. [Detailed scored run](FS9-FLAGSHIP-EXECUTION-2026-10-17.md) and [machine-readable evidence](evidence/2026-10-17/fs9-flagship-end-to-end-verified.json). The original FS-0…FS-9 benchmark remains intact.

## Latest FS-6/FS-8 qualification — October 17, 2026

**FS-6 LIVE PARTIAL:** Vercel Preview-only `encrypted/config` create/readback/rotate/delete verified by independent SHA-256 checks in actual local `vercel env run`; wrong hash and old-value verification failed as expected. Vercel write-only `sensitive/secret` create/update/delete verified by metadata and updated timestamp, while the value was **not independently readable** in a local CLI process. All unique test keys independently absent afterward across every target. The old installed `git.add` tool staged a fake `.env.production` file without a Git ignore rule. Installed commit `55df73d` fixed explicit and broad credential-filename stage refusal, plus prevented `git.commit` of a file staged with raw Git. Source suite 408/408; live installed Mac positive and negative tests passed, without blocking benign `.env.example`. Content/attachment scanning, existing-leak history and provider-side sensitive-value use remain open.

**FS-8 LIVE PARTIAL:** Real disposable Git remote writers caused a rejected stale push, a conflict and verified two-writer reconciliation. Real local HTTP server exercised one successful bounded 503 retry, a 403 no-retry policy, a POST persisted before 503 reconciled by idempotency key, conflicting idempotency key 409, a stopped three-attempt retry budget, timeout recovery, and limited config failure/recovery. Actual upstream network and tunnel outages, browser crash restoration and broader dependency failures remain open. A harmless inline document mentioning `reboot` reproducibly triggers the conservative catastrophic shell classifier; the documented file-based workflow succeeds, and the safety restriction was not changed.

**G2 and QA-01 are not complete.** These are two additional composite qualification scenarios with recorded substeps, not 28 independent completed real-user tasks. [Detailed evidence](evidence/2026-10-17/fs6-fs8-live-reliability-and-git-secret-guard.json).
