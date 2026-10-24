# Release Board — agent-first acceptance fixture

A disposable frontend + Node HTTP API + SQLite application for one continuous Personal Commands engineering task. No paid dependency, production account or external database. Node 24.15+.

Run `npm test`, then `npm start`. Default URL http://127.0.0.1:43891. Data lives in `data/release-board.sqlite` unless DATA_DIR is supplied. Keep runtime data under ignored output/ during acceptance. Environment: PORT, DATA_DIR, RUN_ID, BASE_PATH, APP_REVISION, DEMO_REVIEW_CODE.

Synthetic login supplied for agent use: engineer@example.test / pc-demo-only-2026. The default synthetic review code is 584213. These are public fixture values, not personal credentials. Verification is an owned-site challenge for testing handoff; it does not qualify any real provider MFA or prove the operator is human.

The agent signs in, creates Unicode work items, selects priority and marks items ready. Diagnostics can deliberately drop one save response **after** SQLite commits. The UI retains the logical operation ID: check evidence, retry the same operation, and require one saved row. Before release, the human-takeover test completes the synthetic verification, then explicitly returns the exact browser to the agent. Read /api/evidence and SQLite independently after creation/restart to verify the outcome.

The server records no raw passwords, session tokens or review codes in its events. The read-only /api/evidence endpoint is intentionally public and contains only disposable test records. This fixture is not customer authentication infrastructure. API operations use durable idempotency, optimistic record versions and transactions; there is no claim that every external website provides those guarantees.

Acceptance must retain source/branch, tool receipts, actual failures/fixes, explicit skips and cleanup. Desktop, simulated operator, and physical iPhone are separate evidence categories. Do not close the phone gate using emulation.

For the coding-loop test, begin in an owned copy with the documented deliberate empty-title bug, run the failing test and repair it with filesystem.replace_exact. The committed final template must reject blank titles.

## Live operator probes

The browser agent controls the managed Chromium through Personal Commands. The separate operator harness is an **emulated chat host**, backed by the real device and Internet media relay. It is not an actual ChatGPT/iOS client.

- cloud/browser/agent-first-host.mjs: pass the existing private operator-config directory, exact deviceId, owned uat- sessionId, local/cloud and an already configured acceptance port (4320 or 4319). It exposes only that disposable session. Never publish its private config.
- cloud/browser/agent-first-phone.mjs: pass an installed Playwright module path, the loopback host URL, a new ignored output/playwright directory and mode full. It launches WebKit with iPhone 13 touch settings. Use fresh output paths; signal files represent independent checks, not user approvals.
- At human_control_ready, independently confirm native human control and rejected agent input, then create check-human-control.done in that run directory. At offline, confirm the same session/PID, an advanced lease epoch and retained human ownership, then create check-offline-control.done. At verification_submitted, independently check the actual fixture operation before creating check-verification.done.
- The mode reconcile-enter-only is only for an independently observed, already delivered code. It avoids typing an uncertain input again. Report that mode separately from a complete operator run.
- cloud/browser/agent-first-layout.mjs probes address/Done visibility after opening More keys, inner control scrolling, Show text and clearing an unsent draft. Its optional input mode actually submits the public fixture code. It waits for handback and host acknowledgement before teardown.
- cloud/browser/agent-first-capture.mjs is a read-only screenshot of the live agent-owned browser.
- cloud/browser/agent-first-output-fidelity.mjs is a separate qualification probe. Its original exit 1 recorded unmarked transformation of harmless source syntax. The SCOPE-044 source/output-boundary repair is tracked in docs/DEVELOPER-BROWSER-WORKFLOWS-2026-10-24.md; the probe now passes for that synthetic example. Other source can still be explicitly redacted; use Git for exact source transfer.

The tested operator runtime is cached Playwright 1.64.0-alpha-1790635538000 / WebKit 26.6 on Windows. This is a development engine, not certification of Safari or the native ChatGPT iPhone app. The app tests also passed on Node 24.15 Windows/Linux and Node 26.7 Mac. See the source-bound report for actual failures, recovery, callback and cleanup evidence.
