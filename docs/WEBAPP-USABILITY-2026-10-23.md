# Standalone workspace usability and authentic product media

## Scope and frozen starting point

Owner request: apply the observed UX recommendations through the serial protocol, and use available Mac resources for product screenshots and video. Starting source is `c7159e2eabab9c8bbf4f56f936067f0bc71ea57f`; the tracked worktree was clean. PR #9 remains open, all earlier reconciled PR heads are retained, and other worktrees remain separate. The latest remote repair head remains `0887573`. The Mac separately reports a newer installed source `163c909`; it is not in the fetched Git history and is not overwritten by this web task.

The approved visual target is the existing navy/teal product and the four observed improvements from the current audit, not a new visual direction. The fresh comparison and eight inspected screenshots are retained privately under `output/ui-audit-20261023/`. No competitor private account screenshot is a public product asset.

## Recommendation

Make the first public explanation concrete, show authentic product media, distinguish first-time connection guidance from returning to the workspace, prioritize common tasks, provide folder browsing and readable file/command results, and tuck optional native controls behind Advanced. Preserve the complete native catalog and existing endpoint/authority contracts.

## First adversarial pass — expected behavior before implementation

1. **Wrong computer or stale folder results — CODE_DEFECT risk, AUTO-04/FS-8.** A delayed browse/read from Windows must not populate the selected Mac, and directory continuations must bind the original snapshot. Changing selection, disconnecting or expiring the browser session clears private previews and invalidates outstanding view updates. No action is replayed automatically.
2. **Untrusted filenames/results — CODE_DEFECT risk, AUTO-04/SEC-01.** Render file names and preview content as text, never markup. Preserve Unicode, empty files, output truncation and continuation information. A received command result with a nonzero exit must not look successful.
3. **Draft loss or leakage — CODE_DEFECT risk, AUTO-04/PRIV-01.** Preserve typed form fields in bounded memory for the same device/tool across a request. Do not put arguments, file content, results or keys in persistent browser storage. Clear drafts, folder state and invitation material on disconnect/expiry.
4. **Setup truthfulness — INTEGRATION_GAP, AUTO-04/COMM-02.** The current service represents one existing personal owner workspace; customer account provisioning is not implemented. Guide connection to that workspace and actual device selection, rather than fake Google/email signup. Windows has an existing installer; a new Mac installation is explicitly unfinished. Do not issue a Mac invitation leading to a misleading success state. A device is ready only after its exact identity is online and its catalog is observed; label matching alone is not verification.
5. **Invitation lifecycle — CODE_DEFECT risk, AUTO-04/PRIV-01.** Clear static dialog fields/results on logout, and discard late invitation replies. The preexisting dialog lived outside the rerendered main view, making this an explicit review target.
6. **Media authenticity, cost and privacy — QA-02/COMM-04.** Capture real UI and owned sample data only; exclude owner keys, setup fragments, personal directories, notifications and third-party account screens. No simulated cloud browser, live desktop stream, made-up testimonials or adoption counts. Keep native controls, a poster and a transcript; do not autoplay or precache large video. Verify codec support, actual playback and final asset hashes.
7. **Mac resource boundaries — observed limitation.** Existing Chrome, QuickTime and Homebrew FFmpeg are present. The native agent returned `EXECUTABLE_DENIED` for FFmpeg. Preserve that policy and do not wrap that executable in another launcher. Investigate the permitted browser's native recording capability; no paid tool or service is needed merely to prepare assets.

## Implementation and second adversarial pass

Implemented in the existing workspace rather than replacing its native catalog. The public page now has a concrete Mac/Windows promise, separate Get started/Open workspace paths, actual screenshots, a captioned video and a readable transcript. Common tasks precede capability counts. The existing-workspace guide observes the exact selected device's online status and catalog before offering its first file task. The add-computer dialog explains Windows preparation/run/verification and states the unfinished fresh Mac installer before issuing any link.

Files now use actual native folder rows, common locations derived from the selected computer's reported home, snapshot-bound pagination and readable text previews. A path editor and the complete native tools remain available. Generic action forms keep essentials visible, put optional controls/JSON into Advanced, and retain bounded per-device/tool drafts in memory. File and command results are readable by default; technical details remain available. No new actor, approval flow, owner key or database schema was introduced.

Second-pass findings and corrections:

| Finding | Class / workstream | Resolution and evidence |
| --- | --- | --- |
| Static invitation dialog could outlive the main private view, and a late reply could repopulate it | CODE_DEFECT, PRIV-01/AUTO-04 | Dialog generation fence; close/reset on logout/expiry/cancel; actual-browser deferred synthetic invitation released after logout remains absent |
| Folder and file responses can arrive after a computer or folder selection changes | CODE_DEFECT risk, AUTO-04/FS-8 | Exact-device and epoch checks; actual Mac read held at the browser response boundary, selected Windows, then released; no Windows preview was populated |
| Partial-file UI initially enabled continuation without independently requiring its source hash | CODE_DEFECT, AUTO-04/FS-8 | Require a valid source hash, progressing line/character cursor and advertised native fields; pure cursor cases plus synthetic malformed response through actual UI; no continuation button is offered |
| Optional command working-folder field is now inside Advanced | Expected UX change, not product failure | Updated the browser driver to open the observed Advanced control before targeting it; retained the earlier driver failure |
| Browser fault injection originally patched an isolated observation world, not the app world | TEST_DRIVER_DEFECT | Explicit main-world injection only in the owned test fixture; preserved timeout evidence; no product browser isolation was weakened |
| A regression driver asserted the old explanatory sentence rather than the current setup button | TEST_DRIVER_DEFECT | Updated the assertion to the real setup button; retained the five-boundary failed report; final six boundaries pass |
| Initial localhost run had no developer server | TEST_ENVIRONMENT | Retained the startup failure separately and restored earlier accepted evidence before starting an owned loopback server |
| An empty command result reused the empty-file sentence | CODE_DEFECT, AUTO-04/QA-02 | Visual review of the actual exit-3 result caught the misleading copy; distinct file/command/document empty states now have a formatter regression and an actual-browser assertion |

## Verification and hosted acceptance

- Complete cloud suite: 98 cases, 87 passed, 11 explicit environment skips, zero failed. Nine new flow checks cover target epochs, folder snapshots, root navigation, in-memory drafts, native fields, Unicode/empty previews, unknown/nonzero outcomes and source-bound continuations.
- Actual browser journey: 12 checks passed. These include existing owner login, the real first-task Documents button, Mac/Windows folder and Unicode previews, independently matching file hashes, retained draft/visible primary action, actual command output and nonzero exit, mobile layout, the stated Mac-install limit and late-result/logout cases. Two deliberately synthetic response cases test malformed cursors and late invitations; neither creates a live device or qualifies an installer.
- Existing live browser regression: six boundaries passed, including native writes/readbacks on both computers, the 49-asset generic offline shell, disconnect, and unchanged action count through reconnect. No media or private/API response enters the worker cache.
- Public/media browser: five checks passed, including desktop/mobile images, actual AVC MP4 decode and seek, correct captions, byte-range delivery and the real Get started link. Earlier mobile capture showed transient loading controls; the accepted capture explicitly waits for actual playback before pausing/capturing.

Local evidence: `docs/evidence/2026-10-23/usability/04-cloud-final.tap`, `final-journey/journey.json`, `local-regression-final/live-acceptance.json` and `public-local-final/public-acceptance.json`. Browser journey evidence records exact source-file hashes. The empty-output correction produces final worker cohort `83daf67d4f200439bb72`.

The READY Git preview at source `741d1b1b67b322791c5305cac0cce6ba09b3abc6` passed all 12 hosted journey checks, all six hosted regression boundaries and all five public/media checks. The corrected empty-command copy was asserted and visually reviewed. Real Windows/Mac Unicode writes matched independent readbacks. Native action posts remained four before and after offline/reconnect; the owned file was not modified again. The actual worker held 49 generic assets, zero private responses, and no queued commands. All owned test browsers/profiles were closed/removed.

Authoritative final reports are `hosted-journey/journey.json`, `hosted-regression/live-acceptance.json`, `hosted-public/public-acceptance.json` and `hosted-deployment.json` in the same evidence directory. The hosted public hero, mobile player and corrected nonzero-command screenshots were saved and opened. Physical phones and full accessibility certification are not inferred from responsive Chromium captures.

## Authentic local media

The Mac ran the checked-in developer encoder using its existing Chrome MediaRecorder. It produced an AVC/H.264 MP4 at 1280 × 800, 14.8858 seconds and 535,149 bytes. SHA-256 is `4dd10a345cbfbc10354018b3aa7289a1b12671d82d4c300a1eadddec8a5b57f0`. Native Mac decoding and seeking near the end passed; the transferred file's hash and actual Windows Chromium playback match. Actual hosted Mac Chrome playback separately advanced to 0.309964 seconds and sought to 14.2858 seconds, with readyState 4 and no media error; `hosted-media-mac.json` records the matching hosted hash. FFmpeg was not launched and no policy was changed.

The first extra Mac hosted probe failed an aggregate assertion after a fixed 650 ms wait without recording individual playback fields. Its diagnostic repeat passed. The accepted probe replaces that fixed wait with observed time advancement bounded at ten seconds, and passed. Both earlier attempts and the final reproducible probe are retained; a product codec failure or a root cause is not inferred from the incomplete first observation.

The six reviewed frames were captured in an owned Windows Chromium session using real hub responses from Mac and Windows. The Mac did the video encoding; this is not described as a continuous Mac desktop recording. Holds/cuts and omitted waiting/private-folder navigation are disclosed below the player. Only task-owned sample notes, app chrome and computer display labels are visible. Captions and an HTML transcript describe the actual sequence. The source-frame hashes and native encoding metadata are in `media-encoding-mac.json`; the Mac retains its MP4 in `Documents/PC-Product-Media-20261023/`.

No paid tool, AI-generated pretend UI, microphone capture, third-party account screenshot or new cloud resource was used. Public media is outside the app's offline asset cohort; the video does not autoplay and uses preload=none. Both input and output pipelines bound sizes and verify hashes. Owned acceptance browsers and temporary profiles were closed/removed; sample files and the dedicated Mac media workspace remain for the owner.

## Rollout and remaining boundaries

The [updated public page](https://personal-commands-connection-k20fziunf-komlan-kouhikos-projects.vercel.app/) and [workspace](https://personal-commands-connection-k20fziunf-komlan-kouhikos-projects.vercel.app/app/) are verified on deployment `dpl_6kRaYDQkkgVUNBS7Uzq7zkLgknJx`, source `741d1b1`. [PR #9](https://github.com/kkoly10/personal-commands/pull/9) contains the implementation, media and evidence. Vercel build and Preview Comments checks pass. The latest GitHub Actions attempt remains at earlier source `c7159e2`; its jobs have no executed steps because GitHub reports account billing/spending limits. Full hosted native CI is not represented as passing.

Original FS-0 through FS-9, physical phone, Safari, cloud execution, continuous desktop media, fresh Mac installation and commercial release gates remain open. Customer account provisioning is still absent; this is an improved connection journey for the existing personal workspace. Windows setup reuses its existing installer and was not executed again on either installed device. No native release was installed, no other worktree or main branch was overwritten, and no production hub promotion or database mutation is implied. Subsequent evidence-only commits do not alter the verified application code at the immutable preview above.
