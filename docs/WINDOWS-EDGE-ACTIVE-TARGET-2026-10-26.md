# Windows Edge active-target investigation — October 26, 2026

The complete Windows run at application source `19204bac57c2c7f27deeba98878a845b129badb4` reported `BROWSER_WINDOW_AMBIGUOUS` during the owned Edge test's second-tab/foreground-readback phase. Initial reconnaissance did **not** reproduce that failure in three fresh owned Edge launches; a later real native acceptance run reproduced the same stage/code. Its cause remains **unclassified**. SCOPE-056 adds actionable recovery details while preserving the refusal and selection rules. Passing later isolated runs does not erase either failure or close the foreground-acceptance gate.

## Reproduction and observations

Work used the separate `fix/windows-edge-active-target-20261026` branch/worktree from the frozen source above. Its dependency junction points to the already-installed main-worktree dependencies; Windows native executables were copied into this separate worktree. The [qualification record](evidence/2026-10-26/edge-active-target/qualification.json) records source/native hashes and the original full-suite log digest. The [original failure excerpt](evidence/2026-10-26/edge-active-target/original-fullsuite-excerpt.txt) is retained; the complete original log remains with the parent authorized-local-control acceptance evidence.

| Run | Method | Result |
| --- | --- | --- |
| [Original isolated file](evidence/2026-10-26/edge-active-target/original-browser.tap) | Unmodified `windows-browser.test.mjs`, Google Chrome then Edge, fresh isolated profiles. | 2 passed, no failures or skips. Edge completed in 15.66 seconds. |
| [Diagnostic Edge launch 1](evidence/2026-10-26/edge-active-target/instrumented-1.tap) | Same Edge test, read-only observation wrapper around `active()`. | 1 passed, no failures or skips, 16.08 seconds. |
| [Diagnostic Edge launch 2](evidence/2026-10-26/edge-active-target/instrumented-2.tap) | Another fresh isolated Edge profile with the same diagnostic wrapper. | 1 passed, no failures or skips, 16.46 seconds. |

Each fixture controls only its own temporary browser profile and local HTTP pages. The original test's cleanup requests `Browser.close` on that verified owned connection, closes its local server and removes only the checked fixture directory. No owner browser was closed. Both additional diagnostic browser PIDs were absent after completion.

Commands used Node `v24.15.0` on Windows with `agent/tests/isolate-state-env.mjs` preloaded. The unmodified test command was:

```powershell
node --import ./agent/tests/isolate-state-env.mjs --test --test-reporter=tap agent/tests/windows-browser.test.mjs
```

The [diagnostic generator](evidence/2026-10-26/edge-active-target/prepare.mjs) makes an ignored copy of that exact source test with only Edge selected. It observes each active-target round, reads `Browser.getWindowForTarget` for the owned targets and attempts native foreground metadata at entry/exit. It does not retry an activation, replace a selection result or change the provider source. The two [raw traces](evidence/2026-10-26/edge-active-target/edge-trace-1.jsonl), [second trace](evidence/2026-10-26/edge-active-target/edge-trace-2.jsonl) contain only owned target IDs, fixture path labels, CDP window mappings, focus/visibility observations and native error codes. Instrumentation adds timing overhead, so these runs are supplemental observations, not substitutes for the unmodified run.

In both diagnostic runs, all three owned page targets mapped to one normal CDP window. The front-URL read, tab switch verification and title read each selected the intended tab after two consecutive matching observations. The inactive fixture page also reported `visible:true`, while its `focused` value was false; the selected fixture reported both values true. Visibility alone would therefore have been insufficient to choose a tab in these actual observations. Explicit stale target requests still returned `BROWSER_TAB_STALE` as the existing test requires.

The native `ui.frontmost` provider returned `TARGET_REPLACED` for every supplemental foreground observation. No native HWND or OS foreground identity was obtained, and these runs do not prove that the browser was the OS foreground window. The failed native observations are retained in the raw traces. Their relationship to the earlier Edge failure is unknown.

## Design review and decision

Current `WindowsBrowser.active()` uses bounded read-only settling: enumerate actual targets, observe focus/visibility, require a unique candidate twice, and enforce an expected tab ID after a requested switch. If the caller supplies an explicit stable `tabId`, it checks that target still exists rather than inventing foreground evidence. Missing targets and permanent ambiguity remain errors.

The [official CDP Target contract](https://chromedevtools.github.io/devtools-protocol/tot/Target/#method-activateTarget) describes activation, while [Browser.getWindowForTarget](https://chromedevtools.github.io/devtools-protocol/tot/Browser/#method-getWindowForTarget) identifies the window containing a target. Neither mapping alone proves settled document focus. The [HTML focus specification](https://html.spec.whatwg.org/multipage/interaction.html#dom-document-hasfocus) separately defines document focus. These contracts and the observed traces support keeping identity and observed focus distinct; they do not establish the historical failure's cause.

No arbitrary-first-tab fallback, expected-tab assumption, fabricated foreground claim, added product retry or skipped acceptance check is justified by the available evidence. A future failed-attempt trace must distinguish competing focused/visible tabs, observation failures, target replacement and actual native foreground/window state before choosing a fix. Environmental/fixture timing remains a hypothesis, not a proven diagnosis. The original full-suite failure remains OPEN.

No runtime deployment, account setting, permission, provider authentication, protected maintenance-worker code or commercial/full-stack gate changed in this investigation. Documentary roadmap validation passes, but that validates this evidence's integrity rather than browser correctness.

## SCOPE-056 — Actionable read recovery

The separate reproducible code gap was that a failed selection returned only an error code, even though the provider had observed actual target identities. The Windows tool schema already supports `tabId`/`windowIndex` for `browser.front_url` and `browser.front_title`; these explicit reads can inspect an existing nonfocused target without activating it. `browser.switch_tab` may have dispatched one activation before its independent verification fails. Returning its operation stage and historical identities lets an agent inspect fresh state before deciding what to do next.

The implementation adds these bounded error details to `BROWSER_WINDOW_AMBIGUOUS` and `BROWSER_SWITCH_UNVERIFIED`: operation stage, whether activation was acknowledged, conservative effect outcome, expected tab identity when applicable, at most 50 last-observed target IDs/indices and focus/visibility booleans. Unavailable observations remain null; page URLs and titles are excluded. Details explicitly mark foreground as unverified, observations as historical, require a fresh `browser.list_tabs`, and prohibit automatic mutation replay. No target is chosen by this error path. A completed explicit read returns its selected data without claiming foreground verification.

Three new regressions initially failed because recovery details were missing ([original red](evidence/2026-10-26/edge-active-target/recovery-details-original-red.tap)). The final [eight provider/runtime checks](evidence/2026-10-26/edge-active-target/recovery-runtime-final.tap) pass, including current schema validation, fresh named-read recovery, stale/wrong-window rejection, explicit Stop, one acknowledged activation without a second activation, permanent ambiguity, wrong settled target, unavailable observations and bounded output without URLs/titles. These use synthetic provider observations and real runtime dispatch; they are not physical foreground acceptance. An independent peer reviewed the final selection/recovery design and found no blocking regression within this scope.

The real native sequence is preserved separately:

| Run after adding recovery details | Result and scope |
| --- | --- |
| [Chrome and Edge acceptance](evidence/2026-10-26/edge-active-target/recovery-native-browser.tap) | Chrome passed the new actual nonfocused-tab read and independent HTTP-count check. Edge reproduced the original ambiguity before reaching that block. One pass, one failure; it remains a failure. This test variant did not yet print custom error details. |
| [Edge with error-detail capture](evidence/2026-10-26/edge-active-target/recovery-native-edge-detail.tap) | Passed actual nonfocused-tab read, retained the other selected tab and did not reload/recreate either fixture page. No ambiguity occurred, so no failing-attempt details were obtained. |
| [Final Edge fixture](evidence/2026-10-26/edge-active-target/recovery-native-edge-final.tap) | Passed the same native checks. Its failure path now attempts only a fresh exact-ID/URL-matching read after ambiguity, records independent counts and rethrows the original foreground failure. No ambiguity occurred in this run, so that real failure-path recovery remains unobserved. |
| [Controlled minimized-window probe](evidence/2026-10-26/edge-active-target/recovery-controlled-native.tap) | Failed its precondition: CDP acknowledged minimizing the owned fixture window, but bounded readbacks never reported minimized. It stopped before claiming blur, ambiguity or recovery. No root cause for that window-state result is established. |

The controlled probe's [exact source](evidence/2026-10-26/edge-active-target/controlled-native-probe.test.mjs) is retained as evidence rather than registering an unsupported minimization assumption in the normal test suite. It originally ran from `agent/tests/windows-browser-recovery-native.test.mjs`; the preserved relative imports retain that original execution location. This move preserves a failed probe and its unqualified precondition, not a passing product test or a skip. Every probe closed only its own verified fixture browser connection. No further repeated-launch attempt was used to erase the intermittent failure.

The [recovery qualification record](evidence/2026-10-26/edge-active-target/recovery-qualification.json) binds these tests to actual source hashes and states the unobserved cases. Source implementation and targeted checks are complete; installed rollout, physical/actual ChatGPT acceptance and original intermittent foreground-cause closure remain **PENDING/OPEN**. No universal “all browser edge cases fixed” claim is justified.
