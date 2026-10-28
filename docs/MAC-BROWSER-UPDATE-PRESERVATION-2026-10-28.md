# Preserve a managed Mac browser across agent updates

## Trigger and scope

The October 28 owner request was to finish the existing Vercel signer and make agents find and navigate the Mac's authenticated Chrome. Release `d035e80` was locally qualified and installed. Its new discovery/focus tools identified all five Chrome processes and the authenticated Vercel window in process 13057. The existing public session API then recovered that same managed browser and observed its authenticated Vercel page; no new browser or login was required. A stale old page handle caused the existing recovery implementation to add one blank tab, which is recorded separately from the original authenticated page.

That successful adoption exposed an update lifecycle defect: `AgentRuntime.close()` calls `BrowserSessions.shutdown()`, whose default cleanup closes every ready managed browser through `Browser.close`. Another normal update after recovering process 13057 could therefore close the owner's authenticated window. The next rollout was held before any such shutdown occurred.

## Recommendation and adversarial design pass

For an actual Mac GUI runtime, shutdown must drain session work, release held input, invalidate stale observations, preserve controller/human ownership and uncertain operation records, persist recovery-required state, and detach the CDP transport without closing or signaling the browser. Mark recovery state before closing viewer media, because viewer-disconnect callbacks must not alter controller ownership during shutdown. Explicit browser close, default test/cloud manager cleanup, headless runtimes and Windows retain their existing semantics in this scoped repair.

Failure to save or detach must never fall back to closing the browser. New startup/recovery must continue to verify the exact existing browser process/profile and avoid replaying website operations. A detached process is not proof of account state; observe the selected authenticated page again after recovery.

The installed legacy runtime cannot acquire a new shutdown implementation without being retired. A one-time compatibility handoff must therefore be separately qualified before touching it. The proposed first-party launchd service-target SIGKILL skips the legacy cleanup handler; KeepAlive restarts the same old release, whose startup marks persisted sessions recovery-required. A normal release update can then retire that interrupted old runtime without closing the browser. This is an agent lifecycle migration, not a browser signal, security setting change or fabricated session-state edit. An owned disposable LaunchAgent/child fixture must first prove the actual process-group and cleanup behavior on this Mac.

## Current checkpoint

The source implementation drains in-flight opens and session work, invalidates connection callbacks before media teardown, releases held input, persists recovery state and detaches. Failures are aggregated without a browser-close fallback, and runtime authority is released after all teardown outcomes settle. The actual-host/config/headless gate restricts this behavior to the Mac GUI runtime.

Focused source qualification passed 32/32 combined shutdown and routing tests with no skips. A real disposable authenticated Chromium page survived shutdown and recovery with the same process and page ID, its authentication cookie retained and no navigation replay. Save, input-release, media and detach failures, repeated teardown, an interrupted open and human ownership have explicit coverage. This is an owned local fixture, not proof of the installed owner's session.

The [actual disposable LaunchAgent qualification](evidence/2026-10-28/mac-instance-routing/legacy-launchd-owned-preservation-green.json) passed on this Mac. SIGTERM ran its cleanup positive control; exactly one service-target SIGKILL skipped that cleanup, KeepAlive restarted the unchanged worker, and its original detached child retained the same lifetime and advancing heartbeat. The owned job and children were cleaned up. The [machine contract](evidence/2026-10-28/mac-instance-routing/legacy-launchd-machine-contract.json) records the real launchd defaults and independent process groups.

Independent final review, full exact-source Mac qualification and an installed handoff remain in progress. The owner's ready authenticated browser is preserved while that work proceeds. The earlier installed discovery repair and Vercel signer/Windows command acceptance remain verified; this new lifecycle slice is not yet claimed installed.

## Exact-source qualification and legacy installation

Source `3148dc0b27325534505b8f885c9f59f6b7e0a20c` subsequently passed the full actual Mac suite: **1,367 tests, 1,158 passed, 209 declared prerequisite skips, zero failed or cancelled**. Roadmap and dependency/module checks passed; the owned checkout remained clean and its native composition verified. Full stdout SHA-256: `b578dc102aef696be3954af998ed5102650c2fddd34157f063de906bde3104f6`.

The new release was staged before the handoff; all eight first-party preflight checks passed. Independent driver review caught that public process and browser lists are owner-filtered. The final guards therefore combine aggregate process counts, recursive service-descendant inventory and bounded all-owner receipt identity coverage. They verified all five existing Chrome process lifetimes and separate process groups, exact service/source/plan identity, idle state and all four nonclosed managed session receipts. There remains a small concurrent explicit owner-call race between the final check and service retirement; the procedure is not claimed atomic against another active operator.

One exact legacy service-target SIGKILL retired worker 54015. KeepAlive restarted the unchanged old source as worker 59348. Its four nonclosed sessions were verified recovery-required immediately before the ordinary first-party rollout. The rollout then installed `3148dc0` as worker 59371 and verified Full Control, owner trust and the cloud connection. All five original Chrome lifetimes survived. The one-time handoff report SHA-256 is `4b2a32e694e6725eb0ff0b5f284c1a596de02966c49b0894a04a45d02cd5a3eb`.

Fresh recovery reattached to the original authenticated process 13057, window 863307955 and page `0CB81A15C4A39A5D37B319EB42B9CA0A`. This time no replacement target or blank tab was needed; navigation and website operations were not replayed. Semantic observation verified the authenticated Vercel account, team and Personal Commands project. A separate optional fresh-reference project-link click failed with `BROWSER_ELEMENT_UNSTABLE`; it was not repeated, and fresh observation retained the original authenticated page. That click is a retained failure, not a successful navigation claim.

An ordinary shutdown/restart of the newly installed runtime is a separate acceptance step from the legacy hard-stop migration. Its actual result will be recorded separately; owned source fixtures alone do not close that installed gate.

## HTTP launcher teardown race

Final launcher review found a second lifecycle boundary: the HTTP signal handler invoked `runtime.close()` without awaiting it, then exited successfully as soon as `server.close()` returned. Its two-second timer also forced a successful exit, and repeated signals could initiate duplicate teardown. This could truncate asynchronous browser persistence even with the repaired runtime.

A deterministic subprocess regression ran the actual HTTP launcher with only its runtime factory redirected to a disposable slow runtime. A fast HTTP close exited zero with three teardown-start markers after duplicate signals and no persisted/detached completion marker. The [original red](evidence/2026-10-28/mac-instance-routing/http-unawaited-shutdown-original-red.tap) is retained. The scoped launcher fix must memoize shutdown, await both runtime cleanup and HTTP closure, and report timeout/failure truthfully. It must not silently fall back to closing the preserved browser.

The actual owner's one ordinary `3148dc0` stop/start also exposed this defect. Its first observer checked the old PID too soon after the bootout acknowledgement and reported `OLD_PROCESS_STILL_RUNNING`; this timing failure is retained separately. Read-only reconciliation then verified that old worker 59371 had exited and replacement 59951 was healthy, while the untouched authentication receipt was still `ready`, epoch 8 and document generation 15. No recovery or action had rewritten it. Startup only reconstructs recovery-required state in memory, so that unchanged durable receipt demonstrates missing shutdown persistence. Another stop was not issued. The browser remained available, and the new runtime's in-memory session was left recovery-required pending the launcher fix.

The source repair memoizes one HTTP shutdown, awaits both runtime and server closure, and exits zero only after both fulfill. A synchronous/asynchronous stage failure waits for the other stage and exits one. A referenced deadline reports fixed pending-stage metadata and exits one, without exception text or a second exit. The actual Mac GUI caller uses eight seconds, below the existing service/launchd limits; explicit headless and other-platform callers retain thirty seconds. Focused tests include the actual launcher/duplicate signals, slow persistence, both completion orders, failures, timeouts and real HTTP with an owned runtime and independent authority release. Paired source review passed; final combined native qualification and installation are recorded separately.

## Final combined source qualification

Source `5c2019c0394f8ea09fa06864ede029cea1aed2d4` combines the awaited HTTP lifecycle and the separately reviewed click-sampling repair. The full actual Mac suite passed **1,387 tests: 1,178 passed, 209 declared prerequisite skips, zero failures and zero cancelled**. Roadmap and dependency/module checks passed, the owned source stayed clean and native composition remained verified. Full stdout SHA-256: `a906de5f73b72cf5895291073e628bf8c3c39dd4ada1e9054324f9ffc08f24a4`. Installation and the actual normal-shutdown oracle remain separate acceptance records.

## Installed normal-restart preservation

The ordinary update installed `5c2019c` with Full Control, owner trust and the cloud connection verified. A subsequent single ordinary same-release restart independently preserved the durable recovery journal and authenticated browser. Before shutdown, the exact authentication receipt was `ready`, epoch 10/document generation 17; read-only reconciliation after old process exit and before any recovery found `recovery_required`, epoch 11/document generation 18 and the same page. Startup does not write that receipt. All five observed browser process lifetimes survived, and recovery reattached to the same authenticated process/window/page without target replacement or navigation/website replay.

The [raw restart driver remains failed](evidence/2026-10-28/mac-instance-routing/mac-normal-preservation-5c2019-reconciled.json): its overly strict process-command check treated a transitional post-bootout identity as replacement about four milliseconds after acknowledgement. Independent later readbacks qualify the intended preservation outcome; they do not establish the exact before-start write timestamp or HTTP exit code. The original failure is retained, and no second stop was issued to force a green driver report.

The separate live project-link click still failed its stability check. [SCOPE-074](BROWSER-ACTIONABILITY-GUARD-LATENCY-2026-10-28.md) retains that result and its next concrete latency reproduction. Browser preservation and successful website navigation remain distinct claims.

## Final ordinary READY-session update accepted

The final normal update installed source `72479b0ece43cf2a8a63e100e8862df1315aa0f2`, release tree `5b3ac0cfd49b68f40aaab75fca6a752437bc4e641b8d75080bab9061d80eb15a` (1,956 files), after all eight first-party preflight checks passed. Its reviewed observer allowed the exact known ready authentication session, required other nonclosed sessions to remain recovery-required, and checked aggregate idle/source/process identity before one ordinary rollout. No hard-stop or additional same-release restart was needed.

This final observer completed successfully. After old worker 64710 exited and new worker 68070 was healthy, and **before any recovery call**, the on-disk authentication receipt advanced from `ready`, epoch 13/document generation 20 to `recovery_required`, epoch 14/document generation 21 on the same original page. All five original Chrome lifetimes survived; Full Control, owner trust and the cloud connection were verified. This closes the final ordinary-update persistence gate without reclassifying the earlier strict-driver failures.

Recovery retained the same authenticated browser/page, and a single agent click independently reached the actual Vercel Personal Commands project overview. The raw click receipt and subsequent verified URL/account/page content are kept distinct in [the navigation report](BROWSER-ACTIONABILITY-GUARD-LATENCY-2026-10-28.md).
