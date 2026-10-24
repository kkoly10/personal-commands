# Release Board — agent-first acceptance fixture

A disposable frontend + Node HTTP API + SQLite application for one continuous Personal Commands engineering task. No paid dependency, production account or external database. Node 24.15+.

Run `npm test`, then `npm start`. Default URL http://127.0.0.1:43891. Data lives in `data/release-board.sqlite` unless DATA_DIR is supplied. Keep runtime data under ignored output/ during acceptance. Environment: PORT, DATA_DIR, RUN_ID, BASE_PATH, APP_REVISION, DEMO_REVIEW_CODE.

Synthetic login supplied for agent use: engineer@example.test / pc-demo-only-2026. The default synthetic review code is 584213. These are public fixture values, not personal credentials. Verification is an owned-site challenge for testing handoff; it does not qualify any real provider MFA or prove the operator is human.

The agent signs in, creates Unicode work items, selects priority and marks items ready. Diagnostics can deliberately drop one save response **after** SQLite commits. The UI retains the logical operation ID: check evidence, retry the same operation, and require one saved row. Before release, the human-takeover test completes the synthetic verification, then explicitly returns the exact browser to the agent. Read /api/evidence and SQLite independently after creation/restart to verify the outcome.

The server records no raw passwords, session tokens or review codes in its events. The read-only /api/evidence endpoint is intentionally public and contains only disposable test records. This fixture is not customer authentication infrastructure. API operations use durable idempotency, optimistic record versions and transactions; there is no claim that every external website provides those guarantees.

Acceptance must retain source/branch, tool receipts, actual failures/fixes, explicit skips and cleanup. Desktop, simulated operator, and physical iPhone are separate evidence categories. Do not close the phone gate using emulation.

For the coding-loop test, begin in an owned copy with the documented deliberate empty-title bug, run the failing test and repair it with filesystem.replace_exact. The committed final template must reject blank titles.
