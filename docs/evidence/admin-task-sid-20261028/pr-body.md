## Fix
The approved administrator setup failed on `TASK_NORMALIZATION_NOT_VERIFIED`. The setup wrapper and both released helper-updater paths compared a raw task account name with its SID string. The same owner can have different textual representations.

Resolve the task account to a Windows SID and verify the exact owner. Share the verifier across normal and interrupted update paths. Retain highest-interactive execution, one action, the exact system executable, and either of the two historical protected-broker commands; their only difference is window visibility. No scheduled-task rewriting is needed solely to normalize a display name.

## Verification
- Original red regressions: 3 failed before the correction.
- Local syntax/lint and native Mac build: passed.
- Targeted maintenance/admin regressions: 90 passed, 0 failed, 13 explicit skips.
- Full local agent suite: 1,080 passed, 0 failed, 209 explicit skips; exit 0.
- Actual Windows read-only tests: 16 passed, 0 failed. Uses the real current account and synthetic in-memory task definitions; does not access Task Scheduler. Function SHA-256 hashes match the repository correction exactly.
- Wrong owner, malformed identity, privilege/logon drift, additional actions, changed executable and appended/replaced commands remain refused.
- Roadmap and diff checks pass.

## Deployment status
Source correction only. The ordinary Windows agent remains connected on 9b29bbf; the protected administrator helper still reports not running. Live scheduled-task inspection was blocked by the tool-layer safety check before dispatch. No alternate route was used to execute that blocked action, and no live helper/runtime/network setting was changed. Do not rerun the failed temporary v2 wrapper or describe this PR as an installed repair.

Report: `docs/ADMIN-TASK-IDENTITY-2026-10-28.md`.
Evidence: `docs/evidence/admin-task-sid-20261028/observed-results.json`.
