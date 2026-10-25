# Recovery v2 actual-code review

- Missing target: ancestor probes now test existence before Get-Item. Actual v1 absent-target EXE returns 1; retained original script and owner screenshots. New path must stage, not merely skip the failed check.
- Absent or corrupt existing runtime: no execution until independent Node SHA matches; verifier binds frozen source, manifest tree and every byte. Invalid/missing payload triggers fresh unique directory, never overwrite/delete prior partial evidence.
- Bundled installer trust: exact independently pinned SHA before execution; StageOnly does not register a task, enroll, create shortcuts or touch local controls. New installed bytes independently reverified.
- Concurrent install: StageOnly acquires existing global setup mutex. Outer recovery acquires it after staging and rereads current task XML before mutation. Changed task aborts rather than overwriting concurrent work.
- Healthy task: validate/reconcile actual process-bound heartbeat before requiring historical path. Do not downgrade any currently healthy newer task. No fallback to cached status alone.
- Retry: requested old path can remain absent. A previously recovered task root is reused only if independently equal to frozen old payload, not merely because a journal claims it.
- Stop/privacy/disconnect: old behavior retained; explicit files are never cleared. Malformed remote privacy holds; Full/Restricted bytes unchanged. Activation readback is not mislabeled as connection.
- Existing full-suite findings: (1) recovery fixture compared slash variants using includes (runtime stores canonical Windows paths); new fixture compares actual independently verified restored root. (2) scheduled timer fixture omitted process-job.ps1 after shared helper refactor; copy required helper before actual timer test. Original failures retained, no production stop-setting change.
- Still open: actual owner Windows 10 connection after local launch. Missing directory origin unknown while offline. Device authority intentionally prevents second per-user owner runtime, so disposable task restoration does not prove a second live cloud connection.
