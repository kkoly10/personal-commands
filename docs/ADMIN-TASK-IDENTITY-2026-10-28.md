# Administrator helper task identity correction

## Owner request and scope
The owner approved the one-time Windows helper upgrade and then explicitly requested fixing the setup failure. This is a corrective follow-up to SCOPE-070, not a new authority grant or a request to disable safeguards. Source base is merged 9b29bbf; work is isolated in fix/admin-task-sid-20261028.

## Evidence and defect
The approved v2 setup receipt reports administratorObserved=true and TASK_NORMALIZATION_NOT_VERIFIED. The wrapper compared a registered task's raw Principal.UserId against the current user's SID string after rewriting the definition. The released updater repeats the same raw comparison in its normal and interrupted-update paths. An account name and its SID are different strings representing the same identity. This is a reproducible code defect; we have not freshly read back the live task definition because the task-read command was blocked by OpenAI's execution checks before dispatch. Do not claim the exact current task text or a restored helper.

## Correction
Resolve the scheduler-supplied account identifier using Windows NTAccount.Translate(SecurityIdentifier), or validate and canonicalize an already supplied SID. Compare the resulting SID with the expected owner. Reject unresolved/malformed principals and another owner's SID. Reuse one read-only task-definition verifier in both updater paths. Retain the existing required highest interactive task, single action, exact system PowerShell executable and exact protected broker command. Accept the two already-known command forms whose only difference is hidden-window presentation. There is no need to re-register a task solely to force its returned display name to equal a SID string. Do not repeat the defective temporary Approve-Admin-Upgrade-v2 wrapper.

No existing authorization gate, path ACL, signing requirement, emergency stop, provider permission or UAC setting was removed. No blocked live task inspection was rerouted through another tool. The installed agent paths returned PATH_PROTECTED to filesystem inspection; source review and edits occurred in the independent repository, not in protected installed files.

## Adversarial verification
Original source regressions: three fail before correction. Corrected source: three pass, four Windows-specific tests skipped on Mac. Targeted maintenance/admin regression: 90 pass, zero fail, 13 explicit skips; lint passed after building isolated native artifacts.

Actual standard-user Windows tests: 16 pass, zero fail. These execute the production identity/definition functions against the current real Windows account and in-memory synthetic task definitions. They do not connect to Task Scheduler, start/stop a service, or grant elevation. Negative controls cover different owner, malformed identities, privilege/logon drift, extra actions, replacement executable and extra/replaced command arguments. SHA-256 checks prove the two tested function bodies exactly match the repository correction.

The completed full local agent suite passed: 1,289 total; 1,080 passed; zero failed; 209 skipped; exit 0. Process session 7f1b814f-8ac9-41f4-8f80-c5aef316d5eb finished at 2026-10-28T04:18:33.810Z. Skipped tests are not passes. No fixture result is presented as live deployment proof.

## Deployment status
SOURCE_CORRECTED; LIVE_HELPER_NOT_REPAIRED. The connected ordinary agent remains on 9b29bbf and reports healthy connection. The helper still reports WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING. The approved setup process already exited, and the live task-management command is blocked at the tool layer. This is not an assertion that the owner withheld permission. A further protected installation must use an actually permitted, OS-authorized deployment path; the failed approval is not an indefinitely reusable administrator token.

## References
Microsoft Task Scheduler Principal.UserId documentation and .NET NTAccount.Translate(SecurityIdentifier) identity conversion. Research does not substitute for device readback.

Evidence: docs/evidence/admin-task-sid-20261028/observed-results.json. Original failures and source/test logs are retained in the same directory.
