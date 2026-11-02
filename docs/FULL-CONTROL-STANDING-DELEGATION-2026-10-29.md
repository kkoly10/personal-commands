# Full Control standing delegation — October 29, 2026

## Status and source boundary

**Installed and live-verified on the Mac.** The qualified runtime source is `d1cbc14a6e406b89dd1461590e91ba0f7a910ee5`. Windows qualification is recorded separately and does not claim a Windows runtime update.

- Original request: “I want you to remove the authorization layer so that agents can fully carry out tasks.”
- Subsequent scope: investigate the other internal blockers, including actual Supabase inspection, rather than fixing only one error message.
- Isolated branch: `fix/full-control-authorization-20261029`.
- Base: `f64df466b4961e5940b128533e28c7def395e397`.
- Previous Mac source: `72479b0ece43cf2a8a63e100e8862df1315aa0f2`, with Full Control and local owner consent already active.
- Installed Mac source: `d1cbc14a6e406b89dd1461590e91ba0f7a910ee5`; immutable staging, isolated preflight and rollback-capable activation all completed. The active connected worker reports that exact source.
- Final source inventory: **26** files. Final module/syntax inventory: **515 JavaScript modules; pinned dependencies**.

Existing worktrees, installed owner preferences, and unrelated repairs were preserved. Source qualification, Git publication, native builds, installation, and live tool acceptance are separate evidence.

## Problem established

The connected Mac audit recorded `process.exec` for `supabase db --help` failing with `AUTHORIZATION_REQUIRED` despite active Full Control. Native inspection of the Supabase sign-in page also returned `SENSITIVE_UI_BLOCKED`. These were different execution paths; a successful policy unit test alone could not resolve both.

The investigation identified repeated task authorization, executable-list restrictions, classification of ordinary argument data as dangerous commands, declared-scope handling, login metadata filtering, and browser verification/focus defects. The candidate treats verified local Full Control as standing delegation for ordinary authorized work while retaining explicit owner restrictions and accurately distinguishing execution failures.

## Implemented corrections

### Standing delegation and effective configuration

The [profile gate](../agent/src/authorization/policy-gate.mjs) derives the Full delegation from independently verified owner state and `controlBasis: local_user_consent`. A profile name or model argument cannot create that state. The [decision engine](../agent/src/authorization/decision-engine.mjs) no longer turns an ordinary opaque command or missing cloud registration into a second request for the same consent. It does not fabricate verified target identity.

The [effective configuration](../agent/src/authorization/effective-config.mjs) derives the internal `allowUnlistedExecutables` grant on each call. Existing verified local Full can run ordinary installed developer executables beyond the historical short allowlist. Revocation, Restricted/Observe mode, other profiles, and inactive enforcement clear a stale derived grant. Stored configuration is not mutated, and public arguments/environment variables do not grant this permission. Status reports the effective execution state.

Direct process classification examines the invoked primitive and its literal operands. Searching for words such as `reboot`, or passing a filename containing a policy keyword, is not execution of that primitive. Actual privileged/system-destructive invocations retain their checks; documented Windows help forms are distinguished from operative flags. Shell tools retain their separate execution contract.

### Source inspection, test selection, and declared cloud scopes

Inspection helpers distinguish supported source-reading syntax from executable scripts. Standalone `git grep`, qualified `git diff`, ordinary readers, and npm test selectors can contain policy-related words without being mistaken for live browser-verification automation. Git search operands named `push`, `-f`, or resembling refspecs do not acquire push authorization requirements. Actual pushes, including those following global options, retain target and force/protected-branch handling.

The parsers keep execution-capable helpers, shell expansion, compound commands, and unknown syntax outside their narrow inspection exceptions. An npm test selector remains execution of the owner's package script; it is not mislabeled as a read-only sandbox.

The [target registry](../agent/src/authorization/target-registry.mjs) now distinguishes an applicable declared scope from a satisfied one. Verified project identity plus the matching declared environment can satisfy standing Full delegation, including an explicitly declared production scope. Mismatched environments, changed project markers, protected targets, routing overrides, and explicit standing ASK/BLOCK choices retain their restrictions. Tool arguments cannot assert scope satisfaction.

### Native and managed login inspection

The [native adapter](../agent/src/native-ui.mjs) normalizes its established omitted snapshot-value option to explicit `includeValues: false` before classification and helper execution. The [surface classifier](../agent/src/sensitive-surface.mjs) permits ordinary password-visibility metadata only with independent masked-field evidence and no exposed values. Duplicate icon/static-text labels additionally require a matching visibility control.

Narrow browser metadata exceptions cover explicit API-key/access-token documentation links and the exact ordinary “Sign in with passkeys” title. Saved-secret actions, vault applications/destinations, exposed values, and token-like content remain classified separately. Rejections now include a fixed `reasonCode`, without matched text or credentials.

Managed-browser observation identifies actual password inputs through DOM metadata bound to the AX backend nodes. Checks include textboxes, comboboxes, and returned value-bearing nodes. On a detected password form, it removes all field values, including a revealed sibling's value. Chromium can also repeat input contents as named AX descendants: those content nodes and their action references are removed.

Ordinary pages retain their normal values. Password-form control metadata does not authorize an unredacted image: AI capture retains a refusal before `Page.captureScreenshot`. Existing authenticated human viewing remains separate.

### Verification metadata and exact browser instance

`browser.verification_status` excludes clearly bounded provider attribution/legal footer text and explicit documentation/legal link labels from challenge detection. Names and descriptions are checked separately. Real prompts, interactive challenge controls, unknown text, bare provider-brand links, and challenge-bearing URLs/titles still pause automation. Empty values do not prove a challenge solved, and benign metadata cannot clear an unrelated document's guard.

After independently verifying the selected browser's foreground PID, the native snapshot reads that foreground window rather than selecting a potentially different Chrome instance by application name. PID, process lifetime, window/tab identity, URL, and foreground state are checked around the observation. Background or changed targets do not earn a successful verification result.

## ADP and adversarial findings

1. **Understand → Challenge:** confirm existing Full consent and separate policy rejection, sensitive-surface filtering, target selection, and tool failure.
2. **Research → Challenge:** inspect live audit evidence and implementation call paths; reproduce concrete benign counterexamples.
3. **Plan → Challenge:** make standing consent effective without another consent mechanism, preserve explicit scopes, and isolate changes from other worktrees.
4. **Implement → Challenge:** independent review found that one masked field could conceal a revealed sibling. The correction requires value-free metadata. Further review caught the screenshot disclosure path; AI image capture remains denied for that form.
5. **Test → Challenge:** use policy/runtime regressions, native contracts, actual browser execution, and cross-platform source comparison. The real Chromium fixture exposed named AX input descendants, which required removal in addition to values.
6. **Correct → Retest:** retain original failures and rerun the exact candidate after corrections. The complete final Mac suite passed after correcting the earlier failures.
7. **Release review:** require final regression, final source equality, roadmap validation, and installed outcome checks before claiming delivery.

## Qualification and outstanding work

The real Chromium fixture exercises a masked login, a mixed revealed/masked form, ordinary project settings, and a credential-vault negative control. It verifies usable control references, omission of synthetic secrets, ordinary-value preservation, and an actual CDP dispatch counter showing no password-form screenshot request.

Focused qualification used matching Mac/Windows source files verified by exact SHA-256 comparison. The final 26-file inventory has exact matching SHA-256 values on both machines, including the final corrections.

| Recorded checkpoint | Result |
| --- | --- |
| Windows final focused qualification | 122 passed, 0 failed, 0 skipped |
| Mac focused qualification | 107 tests: 106 passed, 1 Windows-only skip |
| Earlier expanded Mac regression | 1,502 tests: 1,280 passed, 3 failed, 219 skipped |
| Final complete Mac regression | **1,504 tests: 1,285 passed, 0 failed, 219 skipped** |

The earlier three failures were corrected: literal Windows path separators are retained for exact PowerShell readers; a filename containing shutdown is treated as data while an actual compound shutdown remains guarded; and an inactive configuration retains its prior identity while a stale true executable grant is cleared. A new test initially overclassified a quoted filename; its assertion now checks rejection from the narrow reader exception without inventing a destructive invocation. All cases are covered by the final passing suites.

The Mac module check passed for all 515 JavaScript modules with exactly pinned dependencies; native and local Control builds passed. Windows qualification used a ProcessHost helper built in the isolated checkout and includes actual harmless npm selector execution and PowerShell syntax analysis. It is not a Windows runtime update. The 219 Mac skips are platform or optional runtime conditions, not accepted live capabilities. Mac used Node 26.7.0; Windows used Node 24.15.0. The cloud package declares Node 24 and emitted an engine warning; its dependencies and service code were not changed.

Evidence: [qualification.json](evidence/2026-10-29/owner-full-delegation/qualification.json), [complete Mac output](evidence/2026-10-29/owner-full-delegation/mac-final-suite.txt), [Windows focused output](evidence/2026-10-29/owner-full-delegation/windows-focused-suite.txt), and [original regressions](evidence/2026-10-29/owner-full-delegation/original-regressions.json).

The roadmap validator passed before the source commit. The supported staging and preflight checks passed, and activation reached its verified journal phase with the exact Mac cloud connection and existing Full consent preserved.

## Installed acceptance

The [installed acceptance receipt](evidence/2026-10-29/owner-full-delegation/installed-acceptance.json) records the active source, preflight, rollout journal and actual tool outcomes:

- The formerly rejected `supabase db --help` completed with exit code 0 and returned the database command help.
- `/usr/bin/printf`, outside the old configured executable list, executed and returned the expected marker with exit code 0. Live policy reports the derived unlisted-executable permission as true.
- Native inspection returned 138 Supabase sign-in elements, including the masked field and Show password control, with values omitted. Verification reported no human challenge and no automation pause.
- Continue with GitHub reused the existing signed-in session, without new credentials or a consent prompt, and reached the authenticated Organizations dashboard.
- A subsequent organization Projects page returned 256 elements and four project cards, again through the installed native inspection path.

One initial native focus query timed out. Independent foreground and PID/lifetime observations confirmed the correct target, so the mutation was not repeated. OAuth added a `method=github` query parameter; a stale-URL verification request was rejected, fresh tab discovery recovered the exact URL, and verification then succeeded. These transient observations are retained in the receipt rather than hidden.

No account credentials or raw browser snapshots were committed. No cloud resources were changed. Windows 11 remains source/native-process qualified, and the Windows 10 device under separate repair was untouched. Existing Stop, privacy, revocation and explicit narrower owner choices remain effective. This evidence does not promise that external service authentication, paused projects, account permissions or network failures can never interrupt future work.

This documentary follow-up records installation of the qualified source commit above; it does not change runtime source or require a second installation.
