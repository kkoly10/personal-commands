# Open gaps repair and installed acceptance — October 23, 2026

Reconciliation note: this maintenance branch originally used `SCOPE-036`, concurrently with the standalone web workspace. The unified register imports this repair as **SCOPE-038**, retaining its original source ID in the unmodified evidence and the register's `importedFrom` record.

## Current result

The reproduced repairs below are privately installed on both existing computers at runtime source **f6ed05ca04ed94df37879e2525d634ef79934a6c**. Fresh actual ChatGPT health and document verification passed on both devices and correlate with four successful agent audit entries. This is scoped qualification. Commercial readiness, universal Office fidelity and the remaining roadmap gates are not accepted.

- Repository: kkoly10/personal-commands, private.
- Branch: fix/chat-scope-findings-20261022.
- Worktree: /Users/komlankouhikocrecyolympe/Documents/PC-Chat-Scope-Repair-20261022/source.
- Prior pushed checkpoint: 088757398554b25fe7c13ca42617d5d6bedf1db6.
- Implementation parent of final browser correction: 163c9099f94ce7456b7438fe0e06a5840f073bd5.
- A subsequent documentation/evidence commit is the branch tip. The installed runtime remains f6ed05c.
- [Machine-readable results](evidence/2026-10-23/open-gaps/results.json).
- Complete local red/green evidence: ~/Documents/PC-Open-Gaps-20261023/.

## Reproduced defects and corrections

### 1. Existing pivot grading accepted incorrect results

Actual grouped/filtered/multi-measure native workbook clones containing a wrong numeric result, wrong row label or contradictory page filter passed the earlier verifier. Expected layout, dimensions, selected members and captions are now frozen from original source bytes. The independent source/cache/result verifier checks actual persisted cells and metadata after refresh. A consistently hashed wrong result is rejected.

The first correction over-rejected Excel's real default/subtotal page-field marker, which lacks a shared-item index. Original metadata established that this is a non-member marker. Its handling was corrected without accepting changed selected members. Hidden-member, caption and harmless ZIP-order controls are retained. Actual filtered column/multi-measure, multiple-row-dimension, repeated-count, retry and partial-publication cases pass. Unsupported grouping/data-model profiles remain explicit.

### 2. Native Excel PDF export received an invalid disposable workbook

The native original contained empty physical rows through 24, while value-based max_row was 8. Appending a footer created a second row 10 after row 24. Original input failed normal native Excel opens at both long and short paths. Removing orphan pivot parts alone still failed.

Reusing/inserting footer rows in physical order corrected the actual normal Excel export. Orphan pivot parts are removed only from the disposable static render copy; the editable source retains its real pivot. Contradictory source row order and occupied footer cells are rejected. Four direct package/footer checks plus actual refresh/export/replay cases pass. Original bad workbook and controlled single-change probes remain intact.

### 3. Large successful captures had an unusable handoff

Windows saved the original PNG, then failed while trying to return it inline. Successful original capture now returns its digest, physical geometry and explicit inline-unavailable state with a bounded source-bound read continuation.

An actual 5,587,805-byte owned PNG exposed a second defect: the proposed file-reader continuation itself returned FILE_TOO_LARGE. Explicit base64 byte ranges now stream/hash a source up to 64 MiB and return bounded chunks, preserving ordinary read limits, protected paths, identity/readback checks, output budgets, cancellation and isolated Stop fences. Real-reader regression reconstructs every byte of its controlled fixture, and the installed large PNG's first and final chunks verify against its full-file hash.

No native capture/resize helper was reintroduced. A resized inline Windows preview and OCR of sources exceeding the ordinary document source limit remain unqualified. Partial chunks are not described as a complete inline image.

### 4. GUI-launched developer process lacked a usable locale

Actual disposable PostgreSQL startup failed with LANG/LC_ALL absent and succeeded with en_US.UTF-8. Mac managed processes now receive that fallback only when the caller/inherited environment has no explicit LANG or LC_ALL. Existing locale preferences and category overrides are preserved.

A real managed PostgreSQL/UTF-8 SQL test passes. An installed GUI-launched check did not set locale in its script, received the fallback, returned Cotonou café:42 and removed the owned database fixture.

### 5. Complete QA could exceed the process-tree budget

The original unbounded Mac run reached 42 processes and 3,389 MiB, exceeding its unchanged 2,457 MiB guard. It was stopped and remains red. Complete test files now execute serially; explicit concurrency tests remain included. PostgreSQL startup diagnostics are retained before teardown.

The Windows consent fixture also depended on an explicitly selected legacy TCP authority port. A controlled unrelated listener reproduced that dependency. The fixture now uses the existing isolated kernel authority namespace, with an occupied-port regression. Installed owner authority code was not changed. A separate 400-key probe did not reproduce the original transient; no claim that TCP reservations caused that historical event is made.

### 6. Visible Windows browser ACK did not mean input reached the page

The actual installed browser typed Unicode but its click produced no HTTP submission. Receipt remained unknown. Cold visible source sessions reproduced this.

Controls:
- Headless Chrome and diagnostic DOM click produced an effect.
- Bring-to-front, explicit mouse buttons, pointer movement, tap gesture, windowsHide:false, layout reads, active lifecycle state and disabling renderer backgrounding alone failed.
- A screenshot could mask the failure by forcing rendering.
- Per-page focus emulation and disabling Windows occlusion backgrounding separately restored trusted events and a real form submission.

The minimal implementation uses Chrome's supported per-page focus/activity emulation when binding a visible Windows managed page, including explicit reconnection. It does not take OS foreground focus, change permissions, enable input for another owner, or retry an uncertain action. Existing controller/epoch/observation/target checks remain intact.

Four real regression cases originally failed and now pass: fresh, same-PID/page recovery, synthetic human handback, and wrong-final-text uncertainty. They deliberately take no screenshot and do not use DOM click. They assert trusted click telemetry, exact nonce/Unicode from the independently written server file, one-effect replay, unrelated-owner refusal and fixture cleanup.

Primary research: [Chromium Windows occlusion](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/docs/windows_native_window_occlusion_tracking.md), [focus emulation protocol](https://chromedevtools.github.io/devtools-protocol/tot/Emulation/#method-setFocusEmulationEnabled), [input protocol](https://chromedevtools.github.io/devtools-protocol/tot/Input/).

## Final executed suites

All final suites ran through Personal Commands on clean f6ed05c source, with source-before/source-after and complete TAP hashes retained. No test file was omitted.

| Check | Total | Pass | Fail | Skip |
| --- | ---: | ---: | ---: | ---: |
| Mac complete configured-backend source suite, Node 26.7.0 | 903 | 878 | 0 | 25 |
| Windows complete configured-backend source suite, Node 24.15.0 | 903 | 829 | 0 | 74 |
| Cloud documented suite | 74 | 65 | 0 | 9 |
| Mac relocated Node 24.19.0 companion/package checks | 21 | 21 | 0 | 0 |

The original instrumented native Windows snapshot test is included and passes (TAP case 885). Platform/licensing/configuration and nine opt-in hosted tests remain skips; they are not successful executions. Companion tests use fresh HOME/PATH and the real matching Node license on this existing Mac, not a fresh OS.

Syntax/dependency checking passes for 381 JavaScript modules with exactly pinned dependencies. Roadmap integrity covers 61 workstreams, 8 gates, 1,169 preserved source fragments and 151 hub tools. Rollback/failure-recovery, isolated stop and consent tests are included in the complete suite. The live owner Stop was not used as a fixture.

Native Swift shipping sources and the 13 installed native/control files are unchanged; no unnecessary Swift rebuild or OS consent change was made. All three Windows native components compiled and passed direct disposable contract/process checks earlier in this continuation. The fresh all-component installation boundary below remains separate.

Exact final TAP SHA-256:
- Mac: 5fc173cc29708ea1ca67ca563a52f80087433e1d4f841a3a4242483e00a18c44.
- Windows: 1ab71c2d5a84fa67efb23cec2c14399877d839cb9e81f88b5101332b7aa5a0ba.
- Cloud: d3ce028473d96c6465aea239eecc07b0823a4902445a4e7986a7263501b5793e.
- Node 24 package: 69a67c5a74f86f7d9d350c8b31b4563b78d4185dfe8fcbb1844569bb1e39c6c8.

Original intermediate stopped/failing suites and corrected passes remain in the local evidence tree. The Windows final log was transferred byte-for-byte and its hash independently recomputed. Normalized text copies of PowerShell red/green output are separately labelled; exact original red/green bytes were also retained.

## Actual installed acceptance

### Mac

- PID 14349; Full, existing owner trust, no Stop/hold, connected, zero failed status writes.
- Immutable release inventory: 1,867 files; tree digest ea11174b38209a43f91165a3a7c874e2ac15c98ba384aa3a1c295a61da29c821.
- Established stage, isolated preflight and rollback-protected rollout completed with phase verified, including cloud readback and desktop shortcut.
- All 13 native/control files and configuration are byte-identical to the prior qualified installation.
- Actual control window: Full Control enabled; Running; Resume disabled. No live control setting was clicked.
- New managed terminal file contains Cotonou café — installed f6ed05c; independently read SHA-256 be8366ea804728ba9a5bc6ba64992388a1631f5446bb0e4c621905788b9d4cdf. Locale was supplied by runtime. Actual Git status returned clean.
- Fresh documents.verify re-read the retained editable workbook/PDF and independently source-bound 27 result cells, five source rows/four filtered rows. File hashes match the earlier independent numeric/readback/render outcome.

### Windows

- PID 17072; Full using the existing owner-selected Windows installation, no Stop/hold, connected, zero failed status writes. ownerTrustActive is false on this distinct Windows authorization model; no Mac trust claim is made.
- Runtime provenance verifies f6ed05c, 253 source files and 23 native files, using the existing source overlay with preserved qualified native executors.
- First-party updater status is verified; its one-time task is absent. This is local composition evidence, not an immutable public publisher attestation.
- Actual installed visible-browser form submitted exact Unicode once; replay left the source-bound result file unchanged, SHA-256 668e5d085cc4f164beaea757ccc31497571be8b2dff35c7da6e9f7ea84292721. Owned browser PID 5652 and server PID 5388 are independently absent; managed session exited with SIGTERM and complete output.
- Fresh documents.verify checks the retained real native Excel workbook and PDF, all 27 result cells, with no unqualified result in this supported fixture. The exact 108,326-byte PDF was independently transferred, hash-checked, rendered and visually inspected: one page, readable totals/headers/footer, no clipping or overlap.
- PDF SHA-256: 2bc53fae2b76918862f182cbadce492a62a2c302c605b614794988423d8b35a1.
- Large capture's current source-bound chunk read succeeds under the final installed runtime.

### Actual ChatGPT client

Fresh calls at 18:47:35/38 UTC (health) and 18:47:46/51 UTC (document verification) appear as successful agent audit entries on the corresponding computers. The rendered response reports both final SHAs, actual PIDs, Full, inactive Stop/hold, connected, zero failed writes, published/reconciled artifacts and 27 verified cells on each device.

Earlier This response couldn’t load remains red evidence. A plain-text read-only follow-up rendered, and the final fresh four-call response also rendered. This does not prove the closed-source host's intermittent renderer/cache behavior permanently fixed.

The final screenshot was checked against the actual foreground ChatGPT result. A separate capture that still showed the control panel was relabelled as private control-UI evidence and is not represented as ChatGPT proof. Neither unrelated private desktop captures nor raw unrelated audit entries are included in the repository evidence export.

## Proven native installation boundary and historical uncertainty

A fresh all-component 041e2ee candidate was stopped by normal native preflight before the live installation changed: DesktopAgent.exe, WINDOWS_NATIVE_LAUNCH_DENIED, UNKNOWN/-4094. Read-only Code Integrity inspection independently matched events 3077 and 3033 for that exact candidate and node.exe, identifying a signing-policy denial. Signature was NotSigned.

The working native executors were preserved through the established private update mode. No endpoint protection, signing policy, loader or permissions were changed. No blocked candidate binary was relaunched through another path.

A later attempt to run a direct post-install preflight through the generic process tool was denied PATH_PROTECTED for the active installed root. That attempt was not retried through another executor. First-party updater status and verified runtime source/native inventories are the installed evidence.

This signing-policy denial is a different incident from the historical October 22 20:51 EDT node.exe exit 0xC0000409. Current bounded first-party Application/WER diagnostics work; no matching retained fault module, fail-fast subcode or dump establishes that older crash's exact cause. [Microsoft fast-fail reference](https://learn.microsoft.com/en-us/cpp/intrinsics/fastfail), [WER dump capture reference](https://learn.microsoft.com/en-us/windows/win32/wer/collecting-user-mode-dumps).

## Files changed

The complete implementation diff is 22 files, 543 insertions and 28 deletions against 0887573; later reporting changes are additional.

| Area | Source and tests |
| --- | --- |
| Pivot verification and static export | agent/src/documents/codecs/{office-codec,pivot_refresh_verify,pivot_verify,xlsx_refresh}.py; agent/src/documents/tools.mjs; documents-pivot-refresh-broad and static-pivot-render-package tests |
| Capture result and byte continuation | agent/src/tools/saved-capture-result.mjs; agent/src/tools/filesystem.mjs; agent/src/platform/windows.mjs; windows-capture-result tests |
| Visible browser | agent/src/browser/sessions.mjs; managed-browser-visible tests |
| Locale, process budget and diagnostics | agent/src/process-resource-policy.mjs; agent/scripts/run-tests.mjs; process-locale/test-runner tests; two cloud PostgreSQL fixture tests |
| Isolated consent and updater caller | simple-full-control tests; agent/scripts/launch-windows-runtime-update.ps1; windows-overlay-arguments tests |

Local code/test diff: ~/Documents/PC-Open-Gaps-20261023/IMPLEMENTATION-DIFF.patch. Exact changed-file hashes are retained in the accompanying source hash record.

## Preservation and cleanup

- Original 277-file recovery and 1,342-file chat-scope evidence manifests reverify with zero errors. Their manifest hashes remain 71f5b267da1aa72b415e3389777d165204b4f0d361054a0413c41539c417ceb9 and 928562763a42843e80796a51316b82dddac19759b81138d692caa6f059d09941.
- Failed candidates, original red cases, rollback releases and qualified native composition records are retained.
- Only owned fixture resources/processes were closed. No blanket process kill or unscoped cleanup was used.
- The Mac control panel remains available: app.quit returned LOCAL_OWNER_CONSENT_REQUIRED; no alternate close was attempted. Chrome was normally activated for final result viewing.
- Other research/commercial/browser worktrees and original requirement maps remain separate. No resets, merges or unrelated untracked-file commits.
- All 50 research requests remain in their original research denominator; this shipping-runtime repair does not relabel unrun requests or establish broad native semantic acceptance.
- No production data, external messages, purchases, permissions, main merge, public plugin release or cloud deployment. Existing private plugin 1.0.8 and cloud catalog 151 remain separate versions.
- Final native discovery confirms 145 Mac and 124 Windows tools. These internal execution fixes do not add tool names or argument fields; no Platform package refresh is needed to install them. Fresh actual ChatGPT calls used the installed repairs. A push to this private repair branch does not update main, the public installer or other computers automatically.
- Push target is the existing repair branch only. Remote verification is recorded with the final documentation checkpoint; main must remain 4686b38ef5df81acb02b63cfb51085fa0567be91.

## What remains

| Remaining qualification/work | Concrete boundary or next evidence |
| --- | --- |
| Physical G2, real reboot/login and phone cellular | Owner presence and Wi-Fi-off confirmation are pending. No unattended restart was performed. |
| Native Windows publication and clean OS recipients | Enforced signing-policy denial; no authenticated Windows publisher artifact. Mac Developer ID distribution/notarization is also unqualified. Existing hosted runner jobs were refused at the account billing gate. No purchase or policy change. |
| Historical 0xC0000409 diagnosis | Original subcode/stack/dump is absent from the retained evidence; do not conflate it with today's signing denial. |
| Large inline preview and ordinary OCR/document source limits | Original large capture plus chunks work; resized preview and universal large-source OCR are not qualified. |
| General Office/OCR/native UI coverage | Supported grouped/filtered pivots and actual exports pass. Arbitrary existing Office/PPTX objects, Mac native Microsoft Office, OCR accuracy and full MMC/semantic coverage remain engineering/qualification work. |
| Browser B1–B5 | Actual chat media/mobile IME, cloud execution/migration, broader frames/dialogs, performance and long soaks remain open. Local B0 fixes do not qualify these. |
| Host branding/render/cache behavior | Support case 17835085 remains open. Read-only Mail retrieval found the existing support request for a naturally occurring recording; no confirmed engineering handoff. No external follow-up was sent here. |
| Reliability and broader original roadmap | Sustained daily use/100-task acceptance, physical human handback and unqualified original research requests remain open. Prior controlled catalogs are not relabelled as a long soak. |

These open items are retained in the roadmap. Passing suites and the fresh installed outcomes do not establish 10/10 reliability or complete Desktop Commander parity.
