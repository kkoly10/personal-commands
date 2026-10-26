# Managed browser actionability repair — October 26, 2026

## Scope and observed defect

Owner requested investigation and correction of BROWSER_ELEMENT_OBSCURED on the Supabase Table Editor schema picker. This is an existing browser reliability repair, not an authorization expansion or a new remote-control feature.

Source base: 60592e39880bf3ac5d94685c872411d4f26bd8d8. Installed Mac at reproduction: f30ca0a04aa87ab9fa418666611f168329e8df38. Their browser implementation matched before this change.

The exact authenticated local Mac session 875f0f7a-3f2c-4117-ba5e-a3216d539866 was preserved. Direct navigation to the editor allowed the picker to open; navigating by clicking the left Authentication and Table Editor links reproduced BROWSER_ELEMENT_OBSCURED. Clicking the neutral Recent items heading outside the sidebar then allowed the same picker to open. This establishes an input/layout-dependent failure rather than a missing schema. The observed schema contains hubs, sessions and workspaces. No row contents, authentication settings or database records were modified.

Original connected evidence requests (device 944ba56a-aa36-4e55-90d5-e3c143c5f5d5):
- Direct navigation/picker passed: af2198cc-c628-452e-9e9e-e39016940004 through ...0007.
- pc_web table list observed: af2198cc-c628-452e-9e9e-e39016940011.
- Sidebar sequence followed by picker refusal: ...0012 through ...0016; failure code BROWSER_ELEMENT_OBSCURED.
- Neutral heading followed by successful picker: ...0018 through ...0020.

## Root cause and correction

The click implementation scrolled the element into view, checked only the center of its content box, and immediately dispatched mouse press/release. It did not prepare pointer hover, wait for stable geometry, select another genuinely visible target point, or recheck after hover/layout changes. An isolated hover-expanded sidebar fixture reproduces the same failure; partial-center coverage also fails although the target has a visible clickable edge. A hover-triggered overlay and moving-target fixtures expose the missing pre-press recheck.

The shared click/download path now:
- Inspects a bounded set of viewport-clipped client rectangles and interior points, checking actual DOM hit targets including closed shadow roots.
- Moves the pointer only to a verified visible point, then resamples hover/layout until two consecutive measurements are stable.
- Rechecks the same target after saving held-input state and immediately before mouse press.
- Bounds readiness waiting to 1.5 seconds / 32 samples and stops for disabled, detached or truly obscured targets.
- Revalidates owner/controller/epoch/Stop and document/viewport generations throughout waiting.
- Dispatches at most one press/release pair. Once dispatch begins it never retries the click.

No force-click, DOM click(), overlay removal, style mutation, synthetic website event workaround, arbitrary script tool, new permission, or credential access is introduced. Layout inspection returns geometry/status only, never page text or credentials. Existing operation replay, target ownership and downloads remain governed by the original session implementation.

## Verification checkpoints

The original implementation failed eight of nine new scenario subtests; the parent aggregate failure is not a separate defect. The original full-cover negative case correctly passed. The red log is retained.

After correction, 14 scenario subtests plus the parent and existing closed-shadow/input test passed (16 counted tests). Cases include visible edges, hover sidebar, transient cover, permanent cover, hover-created cover, moving target, disabled target, cancellation, same-operation replay, clipping, last-moment journal race, removed target, control-epoch change and navigation while waiting.

The broader Mac managed-browser selection passed 50 tests from 15 files, zero failed/skipped. Results overlap; they are not a customer-task success rate. Full-agent, Windows native browser and installed same-session acceptance are separate pending gates at this checkpoint.

## Release boundaries

Changes are isolated in PC-Browser-Obscured-20261026 on branch fix/browser-obscured-target-20261026. Concurrent Windows maintenance, installer and upgrade work is untouched. The real Supabase session must be preserved through any installed acceptance, with exact browser PID, page, profile, controller and session verification. Source-only tests do not establish an installed correction.

A truly covered target, continually moving target, changed document, or user takeover must remain a refusal. This bounded candidate-point strategy cannot guarantee every page shape is clickable. The existing main-frame scope remains unchanged.

Primary engineering references: Playwright actionability documentation (https://playwright.dev/docs/actionability) and the Chromium DOM protocol (https://chromedevtools.github.io/devtools-protocol/tot/DOM/). No external library or package version was changed.

## Final installed acceptance — supersedes pending checkpoints above

The corrected runtime `3f49c1e6b9c369ae9665df08d564a051ecbcbcb8` is installed on the Mac and returned by fresh system.health. Its existing Full mode, Stop state, allowed roots and privacy controls were preserved. The installed update was accepted by the existing immutable-release preflight and rollout verifier. The repository's previously qualified operator handoff preserved the three original managed browser processes; it did not close/recreate their profiles or replay website operations. Exact session, PID, page IDs, profile and controller comparisons passed afterward.

The authenticated Supabase session is still `875f0f7a-3f2c-4117-ba5e-a3216d539866`, browser PID 87320, selected page A3000DC01B6C5022BAC307C27B5AE297. Three consecutive installed-tool cycles passed at 14:04:00, 14:04:09 and 14:04:18 UTC:

`Authentication sidebar -> Table Editor sidebar -> schema picker -> pc_web -> observed hubs/sessions/workspaces table names`

The first cycle started with Schema public; later cycles used Schema pc_web. There was no neutral-heading click, direct-navigation workaround, forced click or JavaScript click. Each effect was followed by a fresh browser observation. The acceptance process exited naturally with code 0. No Supabase settings or database records were changed.

| Verification | Pass | Fail | Skip |
| --- | ---: | ---: | ---: |
| Mac managed-browser selection, 15 files | 50 | 0 | 0 |
| Windows development computer, same 15-file selection | 48 | 0 | 2 |
| Mac complete agent suite | 962 | 0 | 152 |

The Windows skips are the platform-specific browser-child cleanup and native tab-list pagination cases. The full Mac skips include Windows-specific and separately configured document-runtime cases. Test selections overlap; skips are not passes. Both computers' source/test hashes match. Windows installed runtime and the Windows 10 upgrade workstream were not changed. The cloud browser executor and plugin package were not updated in this scope.

One health request during rollout returned CONNECTION_DATABASE_TIMEOUT. A subsequent fresh check succeeded and the existing rollout receipt was reconciled; installation was not repeated. No root cause or repair for that separate intermittent cloud issue is claimed.

Final machine-readable evidence: `docs/evidence/2026-10-26/browser-actionability/installed-verification.json`. It includes source hashes, Windows native test-log hash/counts, Mac logs, original failure request, three passing connected cycles, browser-preservation readbacks and rollout records. The final evidence commit makes no further runtime source changes relative to the installed revision.

Release review outcome: verified correction for this reproduced workflow and its covered actionability cases. Source is published on `fix/browser-obscured-target-20261026`; merge status is reported separately. This is not a claim that every obstructed website control is now automatable.
