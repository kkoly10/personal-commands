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
