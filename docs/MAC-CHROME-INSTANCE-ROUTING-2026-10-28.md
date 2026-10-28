# Mac Chrome discovery and exact instance routing

## Owner request and ground truth

The owner asked to finish the existing Vercel administrator-signing setup and repair Personal Commands so agents can find and navigate an already authenticated Chrome window. This scope preserves the existing account, signing authority, Windows helper, Mesh configuration, browser profiles and unrelated development work.

The original installed Mac browser tools addressed `Google Chrome` by application name. Five separate main processes were running: 13057, 16762, 16763, 87320 and 98841. Name-based tab discovery returned only the old Supabase/Vercel-login window in process 87320, and name-based application focus selected that same process. A separate managed-browser session in 98841 also showed Vercel login. Neither result established the authentication state of the other running instances. Mission Control visibly showed the owner's authenticated Vercel team dashboard in another Chrome window. Reporting that Chrome as a whole was signed out was unsupported.

## Recommendation and first adversarial pass

Discover every matching main application instance and return native process identity with every window/tab. Bind navigation and focus to one observed process lifetime, application bundle/executable identity, native window and native tab. A PID alone can be reused; a native tab ID is only meaningful inside its owning process. Missing data, a frozen instance or a failed Apple Event must remain explicit partial/unavailable discovery, rather than an empty successful list.

An explicit target must never fall back to another Chrome profile after disappearance or an uncertain acknowledgement. Stable operation receipts and fresh reads preserve uncertain effects. Window ordering, foreground process selection and physical window focus are separate observations. Generic AppleScript permissions, coordinate input, signing settings, existing login sessions and operating-system protections are not changed by this repair.

The first implementation layer uses the existing signed system Apple Event host and process-addressed ScriptingBridge, with AppKit process activation. This avoids rebuilding or overwriting the installed native Accessibility helper. Broader native AX PID enforcement is not implied by a JavaScript-only browser/focus improvement.

## Initial integration findings

An isolated Mac worktree at baseline `abd6d4d3b1593fc219932fbbc3697e43739f4ede` hosts the candidate probes. Its first read-only probe exposed an important defect in the prototype: ScriptingBridge's timeout is expressed in ticks, so passing 1.5 produced missing titles/URLs and false empty lists. The corrected 90-tick probe observed all five roots and the expected four ordinary browser tabs: the authenticated Vercel tab in 13057, two old tabs in 87320, and the other Vercel login tab in 98841. The two profile-picker roots had no ordinary tabs. These are prototype integration observations, not installed-tool acceptance.

Process-specific AppKit focus selected PID 13057 with the observed start token. An independent snapshot through the installed Accessibility tool then returned PID 13057, window `Vercel - Google Chrome`, URL `https://vercel.com/komlan-kouhikos-projects`, the authenticated account menu and the Personal Commands project link. That call verified the foreground process and current page, without claiming physical exact-window focus from a PID-only result.

## Vercel setup is a separate existing feature

The shared conversation identifies the existing administrator signer and `PC_ADMIN_TICKET_PRIVATE_KEY` production setting. The current Windows helper independently reports signed-ticket and expanded administrator support enabled. The existing Mac RSA key was validated in memory against its adjacent public key: 3072 bits, private file mode 0600, public SPKI SHA-256 `7e35e1e82d56172a1be07f5594832321fcd14e689a2f927db08a604eba356f57`. No private key value was printed or added to source.

The existing authenticated Vercel CLI saved that same key directly through stdin into the existing `personal-commands-connection` project. Independent metadata lists `PC_ADMIN_TICKET_PRIVATE_KEY` as Hidden, Sensitive, Production. Deployment `dpl_9VFV1YQVmuDvkgWwkuXorGXYFHZm` reached READY at the existing `abd6d4d` source with the production alias. The first signed canary then exposed a distinct Windows runtime client-binding defect before execution; see [SCOPE-072](SIGNED-ADMIN-CLIENT-BINDING-2026-10-28.md). Saving a variable alone does not establish administrator command readiness.

## Second adversarial pass and actual native failures

The independent source review identified and corrected index-retained Apple Event specifiers, same-URL tab verification, missing open/invalid-output uncertainty, Safari null-tab guard identity, exact visible-document verification, partial enumeration and deliberate legacy guard migration. Safari still has weaker index/URL continuity, especially after a verification redirect. Missing process-start identity permits observation but cannot establish lifetime-bound mutation authority.

Actual Mac tests found two interoperation gaps that mocked tests initially missed. A truthy Objective-C nil proxy from `lastError` was incorrectly treated as an NSError; unwrapping it before examining the numeric code repaired all five read-only roots. The original failed probe is retained in [native-error-check-original-red.json](evidence/2026-10-28/mac-instance-routing/native-error-check-original-red.json).

The public disposable dual-profile canary then verified a single exact-target navigation and zero effects for a stale lifetime or nonexistent native tab, but failed before insertion when JXA did not expose `initWithProperties` on ScriptingBridge's pseudo-class allocation. It closed only its two owned Chrome lifetimes and independently confirmed that all five preexisting roots and their tab/URL digests were unchanged. This [original failure](evidence/2026-10-28/mac-instance-routing/public-canary-original-red.json) is retained. Constructor diagnosis and fresh native acceptance remain open at this checkpoint. Later `-1712` Apple Event timeouts from the owner's existing process are reported as unavailable discovery; other healthy instances remain usable and are never substituted for it.

Further native canaries rejected three proposed construction routes before shipment. Dynamic ScriptingBridge pseudo-class construction was unavailable, reflective proxy allocation crashed the temporary scripting host, and concrete `SBObject` initialization also crashed it. Objective-C method metadata and passing mocks were insufficient evidence of actual interoperation. No such constructor is qualified for release.

Apple's JavaScript for Automation release notes document numeric-PID application addressing. On this particular Mac, however, `Application(35400)` returned window `1859342437` from preexisting process 87320 instead of the owned test process's expected window `182569473`. The pre-mutation native-window identity check caught this mismatch. The high-level numeric-PID path was withdrawn rather than weakening that check. The replacement creation path must use an explicit process-addressed Apple Event and qualify its actual acknowledgement and exact native tab membership.

Every completed failed canary closed only its owned temporary Chrome lifetimes. The later runs independently preserved all five preexisting process lifetimes and four readable tab digests; the owner's process returned an explicit `-1712` timeout, so its current tab contents were not asserted. One probe also reached the existing managed-process RSS limit; later probes were made serial instead of raising the limit.

## Primary implementation references

The final public-layer review also corrected overstated identity metadata. A missing process-start token permits observation but cannot verify an old pagination snapshot. Safari reports its weaker native-window/index/expected-URL identity and cannot assert stable-tab snapshot continuity, even with a known process lifetime. Fresh offset-only observation remains available. These are truthful metadata and read-continuity corrections, not a claim of Chrome-level Safari identity.

- [NSRunningApplication](https://developer.apple.com/documentation/appkit/nsrunningapplication) and [SBApplication](https://developer.apple.com/documentation/scriptingbridge/sbapplication): process-addressed AppKit and scripting objects.
- [SBObject](https://developer.apple.com/documentation/scriptingbridge/sbobject): object specifiers and public initialization methods. Actual JXA exposure of a dynamic ScriptingBridge pseudo-class must be qualified separately.
- [SBElementArray object(withID:)](https://developer.apple.com/documentation/scriptingbridge/sbelementarray/object(withid:)): native-ID rebinding inside the selected application.
- [XNU proc_info.h](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/sys/proc_info.h) and [libproc.h](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/libsyscall/wrappers/libproc/libproc.h): the size/PID/time-validated process-start fallback is derived from current OS source. It is not a guaranteed future ABI.

## Qualified replacement and remaining acceptance

The fixed replacement uses `NSAppleEventDescriptor` with an explicit `kpid` process address. A `core/getd` read validates the exact window ID before the single `core/crel` create-tab event. Its only variable payload is the validated URL; the class, property and insertion descriptor structure are fixed. The acknowledgement must name a fresh native tab ID with the exact native window/root container, followed by fresh membership and URL readback from the same process. No arbitrary raw Apple Event interface is exposed. The obsolete crashing construction branches were removed. Independent source review passed helper SHA-256 `8608b50ba126d682486a258fdfffd534dd5044933c236256586444dbb6ade2ba`.

An actual single-profile canary passed: one navigation and one native-ID-acknowledged new tab, independent HTTP counts exactly initial 1 / changed 1 / duplicate 1, zero effects for stale lifetime/missing tab, owned-process cleanup, all five original lifetimes and four readable original tab digests preserved. The owner's remaining instance continued to report an explicit Apple Event timeout.

The bounded two-profile canary passed all functional assertions: two distinct native IDs for the same URL, exact-ID switching, explicit PID/window focus, the second owned profile unchanged, and HTTP counts A initial 1 / B initial 1 / A changed 1 / A duplicate 2. It remains an overall preservation **failure** because preexisting process 87320 changed its tab digest during the run. It already had an additional tab before the baseline, and all fixture mutation dispatches targeted only its owned A process; concurrent activity is an inference, not a proven cause. Both owned roots exited. The original failure is retained and no original tab was removed or restored to force a green result.

The fixture had also exposed two test-environment limits. It now waits for the initial independent HTTP request before testing negative-effect counts. A two-profile run exceeded the unchanged RSS guard; the bounded rerun uses `--renderer-process-limit=2` only for its owned temporary Chrome processes. No global setting, owner browser flag or resource limit was changed. Focused final regressions passed 66/66, and the full cloud suite passed 363 with 17 explicit skips, zero failures.

The source checkpoint passed 73 combined browser/runtime regressions with zero skips, plus the pinned-dependency/module check. A final owner-process focus initially exceeded its three-second acknowledgement window and returned an uncertain result. Without repeating the action, fresh installed `ui.frontmost` and a bounded frontmost Accessibility snapshot independently verified PID 13057, the Vercel dashboard, account `kkoly10`, the expected team and Personal Commands project. Its Apple Event tab read remained explicitly unavailable. This [visible readback](evidence/2026-10-28/mac-instance-routing/owner-authenticated-visible-readback.json) proves discovery through the supported foreground inspection path, not exhaustive tab enumeration.

Full applicable Mac suites, installed Mac rollout and fresh installed native catalog/discovery verification remain required. No claim of installed repair, every-browser coverage, every OS surface or commercial acceptance is made at this source checkpoint.
