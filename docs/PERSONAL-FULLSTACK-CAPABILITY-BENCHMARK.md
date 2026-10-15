# Personal Assistant Full-Stack Capability Benchmark

Date: 2026-10-15
Priority: P0 before consumer-style computer commands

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

Interpretation:
- the Secure MCP Tunnel worked earlier, so this is an availability/recovery problem rather than initial setup;
- LaunchAgent KeepAlive alone is insufficient as proof of unattended availability;
- likely classes include Mac sleep/network suspension, stuck tunnel process, or login/session lifecycle;
- Personal Assistant 1.0 cannot claim reliable remote operation until this is reproduced and classified.

Required follow-up when Mac reconnects:
1. record whether Mac was asleep, lid-closed, logged out, rebooted, or simply idle;
2. inspect LaunchAgent state and tunnel logs;
3. verify local MCP health;
4. verify tunnel-client process;
5. run doctor/readyz;
6. test controlled tunnel kill/restart;
7. test Wi-Fi disconnect/reconnect;
8. test sleep/wake;
9. test lid-close behavior where physically appropriate;
10. test logout/login and reboot.

### New P0 feature — Always Available

Add a personal setting for users who require remote availability:
- **Normal power behavior**: agent follows macOS sleep policy;
- **Always Available while plugged in**: keep system/network agent available while allowing display sleep;
- optional battery threshold / auto-disable;
- visible status showing whether the Mac is currently expected to remain reachable;
- watchdog restarts a hung tunnel/local MCP process;
- clear explanation that a fully sleeping/offline Mac cannot accept cloud commands until macOS/network connectivity resumes.

Do not silently disable normal sleep or drain a laptop battery.
