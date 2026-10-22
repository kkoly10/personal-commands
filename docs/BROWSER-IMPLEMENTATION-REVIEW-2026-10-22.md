# Browser implementation serial review

Owner authorized the architecture implementation on October 22, 2026. Work starts from ec91daa on a separate implementation branch; the architecture PR and installed executors are preserved. DigitalOcean account does not yet exist, so actual paid worker provisioning remains an external prerequisite, not a local-development blocker.

## Recommendation and first adversarial pass

Implement the native Chromium runtime, real event subscriptions, durable local operation receipts and a local viewer first. Reuse existing authenticated agent calls and stop/privacy fences. Then connect the MCP UI resource and portable worker packaging. Existing browser tools stay compatible.

| Finding | Type / severity / owner | Attack and required result |
| --- | --- | --- |
| BI-01 | INTEGRATION_GAP / P1 / REMOTE-01 | CDP notifications without request IDs must reach subscribers; disconnect rejects pending commands and invalidates page observations. |
| BI-02 | INTEGRATION_GAP / P1 / FS-8 | Replay a saved click, alter its arguments, interrupt its ACK and restart. Same logical operation never blindly re-executes; conflicting payload fails. Persist hashes and outcome, not entered text. |
| BI-03 | INTEGRATION_GAP / P1 / REMOTE-04 | Human takeover during a queued agent action invalidates the old epoch and clears held input before new input starts; model cannot assert actor=human. |
| BI-04 | INTEGRATION_GAP / P1 / REMOTE-01 | Navigate, replace a target or resize after observation. Old refs/frames fail before input; exact small and large target windows remain independent. |
| BI-05 | INTEGRATION_GAP / P1 / PRIV-01 | Private Human, stop, revocation and close can happen between any two CDP awaits. Carry the runtime fence into effect segments; discard late captures and release held input. |
| BI-06 | GUARANTEE_LIMITATION / P1 / FS-7 | A delivered click is not website success. Report observed success only after an explicit independent predicate; require actual server/file readback in acceptance. |
| BI-07 | INTEGRATION_GAP / P1 / REMOTE-06 | Failed launch/close leaves Chromium or a profile locked. Own subprocesses explicitly; close them without affecting existing personal browsers. |
| BI-08 | GUARANTEE_LIMITATION / P2 / REMOTE-03 | A localhost test viewer is not an actual ChatGPT/Claude panel or mobile remote stream. Maintain separate acceptance results. |

## Implementation and second pass

The second pass exercised real Chromium and independently observed the owned server/files. It found and corrected the following implementation defects; evidence is scoped to these paths, not broad commercial qualification.

| Finding | Type / severity / owner | Reproduction, correction and closure |
| --- | --- | --- |
| BI-09 | CODE_DEFECT / P1 / PRIV-01 | New AX observations initially missed the existing sensitive-surface interceptor. [Red](evidence/2026-10-22/browser-sensitive-red.tap); same established classifier now runs before AI observations, captures and effects. [Green](evidence/2026-10-22/browser-sensitive-green.tap). Ordinary owned forms remain usable. |
| BI-10 | CODE_DEFECT / P1 / REMOTE-01 | Raw Enter key-down delivered an event but did not submit the actual form. [Red viewer readback](evidence/2026-10-22/browser-viewer-red.json) showed typed text with zero writes. Enter now sends the proper character-bearing key-down; [real viewer acceptance](evidence/2026-10-22/browser-viewer-local.json) proves one server write, Unicode and handback. |
| BI-11 | CODE_DEFECT / P1 / FS-8 | Artifact digest initially hashed Buffer JSON rather than file bytes. [Red independent digest](evidence/2026-10-22/browser-files-red.tap). Hash actual bytes; reconstruct paged download independently and verify ownership/path boundaries in managed-browser-files.test.mjs. |
| BI-12 | CODE_DEFECT / P1 / FS-8 | A single per-profile journal could lose older logical-operation identity. Archive per-session metadata, serialize writes and restore closed/uncertain receipts. Actual manager reinitialization does not repeat the interrupted operation. Hard-crash browser reconnection stays unbuilt and reports recovery_required. |
| BI-13 | INTEGRATION_GAP / P1 / REMOTE-04 | Treating all managed browser writes as background would weaken existing visible-window takeover protection. Headed writes keep the foreground resource; only trusted configured headless isolation uses session-only locks. Legacy browser locks remain unchanged. |
| BI-14 | CODE_DEFECT / P1 / REMOTE-01 | A queued viewer event must not gain a fresh deadline when finally sent. Capture the deadline and epoch at the UI event; drop expired/old-epoch work. Validate strict v2 envelopes on the worker; shared and agent schema copies are identical. |
| BI-15 | CODE_DEFECT / P1 / PRIV-01 | Existing emergency stop denied new calls but did not actively fence a browser controller. [Red](evidence/2026-10-22/browser-stop-red.tap). Existing stop/private cleanup now suspends applicable browser input, bumps epochs, clears refs and releases held input. Explicit existing handback resumes with fresh epochs. |
| BI-16 | INTEGRATION_GAP / P1 / REMOTE-03 | Viewer assets outside agent would be omitted by private installers. Move canonical assets under agent/src; repair the development-host asset map and re-run actual rendering/input. This does not claim a production MCP App transport. |
| BI-17 | CODE_DEFECT / P1 / DIAG-01 | Reopening the same operation in one process returned its cached initial ready state after close. [Red](evidence/2026-10-22/browser-open-state-red.tap). Return the same session identity with fresh current state, never relaunch it. Replay after closure now reports closed and is tested alongside retained receipts. |

Re-attack includes two exact page/process/window identities, physical small/large windows, change of URL/viewport, duplicate/conflicting operations, takeover during mouse-down, stale/missing deadlines, a second manager's kernel lock, actual registry credentials, forged actor rejection, duplicate human input, credential revocation, stop/private transitions, byte-exact files and cleanup. Synthetic tokens and owned local fixtures only.

The first broad Windows run failed because the new worktree lacked the installed native executors (622 passed, 38 failed, 128 skipped). Copying identical installed bytes and passing native preflight corrected that prerequisite; the subsequent suite passed 660 with 128 skipped. After upstream Office fixes were preserved, another suite passed 660 with 132 skipped. Final protocol/asset verification and Mac activation remain separate, recorded in the local-core report.

No DigitalOcean account exists yet. Actual cloud execution, real chat rendering, media relay, phone input, profile restoration, distributed recovery and full-stack preview/database acceptance remain open. No new security-product or approval workflow was introduced.

## Local recovery extension — pre-implementation adversarial pass

BI-18: recovery_required alone leaves an owned browser unusable after a runtime interruption. Add explicit local-only recovery, without replaying navigation or website operations. Acquire the existing kernel mutex and verify the loopback endpoint, exact profile command line and browser PID before adoption. A live unrelated/reused PID must fail without a signal. If the browser is gone, open a blank page and report that navigation is needed.

Acceptance: kill the manager while its Chromium survives; reconnect to that exact process/page and retain an uncertain server write exactly once. Persist human control, increment epochs, reject old observation/input bindings and retain operation identity. Also kill the browser and recover blank without requesting the old URL. A substituted process record must not close or signal the unrelated browser. Re-attack concurrent recovery, lost replies, privacy/stop fences and cleanup. This extension does not implement cloud recovery or a distributed execution lease.

Local recovery re-attack found that a Windows manager crash also terminated Chromium. Giving the owned browser its own process group corrected that behavior. The hard-kill test now reconnects to the same PID/page, preserves human ownership, retains one uncertain server write without repeating it, rejects stale observations/input/control epochs, handles concurrent duplicate recovery, and returns blank after the browser itself is killed. A substituted process record fails without closing the other browser. All nine browser checks pass in browser-recovery-final.tap. Mac parallel qualification was terminated by the existing memory guard; serial qualification identified only a fixture canonical-path error, corrected without changing path policy. Mac re-qualification remains pending.

## Cloud worker packaging — pre-implementation pass

Prepare the browser-only Linux worker through the existing enrolled-device transport. Reuse its verified principal, private credentials and result receipts; advertise only the nine native browser tools plus health. Reject task, shell, filesystem and arbitrary tool dispatch even if a malformed job reaches the worker. Run a real owned-browser startup canary before announcing readiness. No model-selected human actor, new computer permissions, provider token on the worker, media through SQL, account creation or paid resource is part of this package step. A Linux runner must exercise the actual browser; Windows/Mac package tests alone do not qualify Linux.

Attack startup failure/cleanup, unsupported dispatch, an actual authenticated hub-principal command, wrong principal and source-package omissions. The source package must exclude local profiles, dependency folders, native executables and every .env, and carry independent file hashes plus the exact source commit. Enrollment and the DigitalOcean VM/media pipeline remain pending until the account exists. This prepares B1 and does not pass it.

BI-19 (CODE_DEFECT / P1 / FS-8): the artifact tool returned bounded chunks but first buffered the entire file. The inherited native download limit can be several GiB, so this could exhaust memory. Hash/read through one file handle with a reused 1 MiB buffer, cache only an in-memory version-bound digest, return at most 64 KiB, and check file identity/change and existing stop fences. A 40 MiB fixture verifies independent SHA256, first/last chunks, changed-file rejection, size limits and cancellation. The five-test final file/worker re-attack passed. Do not persist/expose the internal digest cache.

Worker packaging re-attack: actual startup canary, verified principal dispatch, unsupported task/shell rejection, bad principal, failed startup/mutex cleanup, relocated archive, independent file hashes, required viewer/protocol assets, excluded private state, no overwrite and dirty-source refusal passed. This is portable fixture acceptance with a synthetic hub transport; it is not a live DigitalOcean, database, media or chat pass. Linux workflow acceptance remains pending. B0 full suites at 2e3ae27 passed Mac 718/81 skip and Windows 667/132 skip; final artifact/package source awaits its updated full checks and activation.
