# Windows Edge active-target investigation — October 26, 2026

The complete Windows run at application source `19204bac57c2c7f27deeba98878a845b129badb4` reported `BROWSER_WINDOW_AMBIGUOUS` during the owned Edge test's second-tab/foreground-readback phase. This investigation did **not** reproduce that failure in three fresh owned Edge launches. Its cause remains **unclassified**, and no browser policy or selection behavior was changed. Passing subsequent isolated runs does not erase the original full-suite failure or close its acceptance gate.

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
