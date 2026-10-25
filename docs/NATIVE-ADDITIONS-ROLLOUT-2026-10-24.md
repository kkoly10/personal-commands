# Installed developer browser additions — October 24, 2026

The connected Windows PC, Mac, and DigitalOcean browser worker now execute source
`9a1c158205a8e0a6c8f2fff139905b9ba73ff170`. Their live device catalogs advertise
`browser.session.select_page` and `browser.session.diagnostics`. The input-target
and source-output repairs are included. This is the installed follow-up to
[SCOPE-044](DEVELOPER-BROWSER-WORKFLOWS-2026-10-24.md), whose original source
qualification remains a separate historical checkpoint.

The owner requested installation and a renewed TinyFish comparison. Work occurred
October 24 in America/New_York; the receipts use October 25 UTC. The offline
“home desktop windows 10” was unreachable and was not updated. No GitHub-hosted
CI established any result.

[Acceptance](evidence/2026-10-24/native-rollout/acceptance.json),
[live device checks](evidence/2026-10-24/native-rollout/devices.json), and
[manifest](evidence/2026-10-24/native-rollout/manifest.json) bind the evidence.

## What is installed

| Runtime | Current catalog | Installation evidence |
| --- | ---: | --- |
| Connected Windows PC | 127 tools | Source overlay verifies 259 source files and 23 native inventory entries. All four existing Windows binary/build-manifest files remain identical; the locked Acorn dependency was installed in a separate candidate. Private updater reached verified, reconnected, and removed its temporary task. |
| Mac | 148 tools | Immutable release inventory: 1,906 files, tree digest `ef4f577c97856541c4a7847249013fcfe5a91e2f330fe3eaf64aeddbafcf6b83`. Existing configuration and all 13 native artifact inventory entries remain identical. Stage, isolated preflight, rollback checks, live cloud reconnection and rollout journal passed. |
| Cloud browser worker | 13 tools | Versioned source package `/opt/personal-commands-browser-9a1c158/agent`; 2,129 package files, archive digest `9fca5a311b5b25002e502d491095ec8bf841ab5d82260c90856390dd52e5c71a`, tree digest `694b6fca69742ca3ce21e8cfea1c44160884330a9f30331cafdf569f93c567f8`. Source was verified before activation and the new worker announced its catalog after its Chromium readiness canary. It remains browser-only, with one managed cloud session. |

The counts describe announced capabilities, not complete certification of every
tool. All three report healthy Full mode. The Mac and Windows retain their
existing owner choices; no new authorization setting was selected. Existing
native executables were reused where unchanged. This was an agent-source update,
not a claim that new OS drivers or publisher-signed binaries were installed.

Windows reports verified local runtime provenance. The Mac's generic provenance
field still says unrecorded; its independently verified immutable release and
rollout journal supply the evidence. Cloud generic health also lacks a source
revision; the package inventory, effective service directory, process identity,
fresh readiness canary and announced catalog supply its installation evidence.
These reporting gaps remain explicit. None is claimed publisher-authenticated.
The [compressed cloud package inventory](evidence/2026-10-24/native-rollout/cloud-package-manifest.json.gz)
retains all package file hashes; the [evidence consistency check](evidence/2026-10-24/native-rollout/verification.json)
records the final cross-checks.

## Actual installed acceptance

The disposable fixture was created and started through the connected native
tools on each local computer. The agent used the newly installed tools through
the live cloud device route, rather than invoking a source-only manager.

Both Windows and Mac passed this sequence:

1. Trigger a real browser console error, JavaScript exception and HTTP 404.
2. Click and type into a closed shadow-root field; observe the actual page update.
3. Open a synthetic sign-in popup. Confirm the original page remains selected
   until an explicit page-ID switch.
4. Select the popup, enter public disposable code `584213`, and verify the form.
5. Replay the identical native operation ID using a fresh transport request.
   The native result reports replay rather than dispatching another click.
6. Select the original page. Its authenticated request succeeds using the same
   browser context and HttpOnly demo session.
7. Independently read the fixture backend: exactly one authorization and the
   expected shadow-field value on each computer.
8. Read selected-page diagnostics: console/exception/HTTP evidence is present;
   test query/header/request-body/response-body markers are absent.
9. Close only the owned fixture browser and stop its server. Both server roots
   are observed exited and both browser sessions closed.

[Live acceptance](evidence/2026-10-24/native-rollout/live-local-acceptance.json)
and [tool receipts](evidence/2026-10-24/native-rollout/tool-receipts.json)
record the calls. The diagnostic ring can replay browser log events after
reattachment; its entries are bounded observations, not unique event counts or a
complete network trace.

The existing Release Board server was also read through each installed
filesystem/runtime/device/MCP path. Independent local hashing of the actual
returned text matched the raw file and its declared digest on both computers:
`a709fe18496b07a6adc2a51f58a68e7862a6195e42b2b274ac9f343e9b3cbbd8`.
Both reported `outputTransformed: false`. This verifies that particular complete
JavaScript file; complex or partial source still requires checking transformation
metadata or transferring exact source through Git.

The Mac rollout/consent suite passed 20/20. Linux source/browser/transport checks
passed 17/17, with no skips; its installed startup canary separately confirmed
semantic Unicode input and viewport capture. The frozen source qualification in
SCOPE-044 remains the evidence for the broader input guards and output cases.
The earlier broad Windows harness Git-ENOENT failure was not relabeled fixed:
this rollout's actual installed `git.status` returned exit 0, but the entire agent
suite was not rerun or claimed clean by this installation.

## Preserving the live browsers

The two existing Mac sessions and the existing cloud owner session were under
human control. All three recovered ready with their original browser process,
session ID, selected page and human ownership. Authentication remains in each
saved browser profile; recovery attaches to the same browser.

The ordinary Mac shutdown closes managed browsers. An initial disposable
launchd trial exposed a race: disabling and killing a loaded KeepAlive job can
allow the old worker to restart before unload. Another early harness checked
cleanup before launchd finished removing the test job. Both failures are retained
in [handoff checks](evidence/2026-10-24/native-rollout/mac-handoff-checks.json).

The corrected Mac sequence waits for idle commands, verifies worker/browser
identities, suspends the old worker, unloads its job, finishes retiring that exact
worker, switches the staged release and explicitly recovers the browser
sessions. Two real native-browser trials passed, including synthetic cookie,
local-storage, page, PID and human-control preservation and test cleanup. The
live rollout then preserved browser PIDs 87320 and 29483.

Linux uses a different service manager. Its source, focused tests and two
disposable systemd/browser handoff trials passed before installation. The
one-update runtime override limited restart termination to the worker process
and used an immediate worker restart signal. After the new worker reconnected,
the override was removed and the original control-group/SIGTERM behavior was
verified restored. This follows the documented distinction between service
process and control-group termination.
[systemd killing procedure](https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html)

The cloud owner browser stayed PID 55421, session
`37339a48-4563-4d7f-92e0-460d6d18acb7`, and retained human control. The worker
changed from PID 42155 to 84113. The existing enrollment and configuration were
preserved. The development VM and its paid resource selection remain unchanged.

These were controlled operator handoffs. The general product updater does not
yet automatically provide this complete session-preserving path. The retained
operator scripts and evidence are not presented as a finished commercial OTA
updater. [Session preservation](evidence/2026-10-24/native-rollout/session-preservation.json)
records the independent before/after checks.

## Comparison after installation

| Area | Personal Commands now | Assessment against documented TinyFish |
| --- | --- | --- |
| Agent browser navigation, clicking and typing | Live on Windows/Mac; Linux source and startup qualified | Core building blocks are present on both. No paid TinyFish performance benchmark was run. |
| Authentication/session reuse | Persistent per-computer profiles; actual synthetic popup authorization and same-browser continuation; existing human sessions survived this update | Comparable purpose to TinyFish saved Browser Context Profiles; provider-specific equivalence is unqualified. |
| Local developer work | Files, Git, processes, native apps and browser inspection share explicit Windows/Mac routing | Personal Commands has broader reach into the owner's native development environment. TinyFish's cited APIs are browser services. |
| Preview debugging and popups | New explicit page selection plus bounded selected-page console, exception and failed-request diagnostics are installed | The previous concrete native gaps are closed for the tested scope. TinyFish exposes CDP for custom controllers; no universal advantage is asserted. |
| Managed cloud runs, histories and recordings | One development browser worker, operation receipts and scoped tests | TinyFish documents a fuller run lifecycle, step screenshots and recordings. Personal Commands has not demonstrated equivalent commercial operations or capacity. |
| ChatGPT human takeover | Existing v10 interactive panel plus newly installed backend guards | Fresh physical-iPhone input/Done/provider authentication still needs acceptance. TinyFish's generic read-only preview iframe does not define all behavior of its separate ChatGPT plugin. |

Primary comparison sources:
[TinyFish Browser Context Profiles](https://docs.tinyfish.ai/agent-api/browser-context-profiles),
[Browser API](https://docs.tinyfish.ai/browser-api/reference),
[run lifecycle/steps/recordings](https://docs.tinyfish.ai/key-concepts/runs), and
[ChatGPT plugin](https://docs.tinyfish.ai/plugins).
Its generic [live-preview iframe](https://docs.tinyfish.ai/live-preview) is
documented read-only; profile setup separately supports manual sign-in over CDP.
The owner chose publications and demos without paying for a live TinyFish run.

For development on the owner's computers, Personal Commands now has a broader
tool scope and the specific popup/debugging/source defects have installed
repairs. TinyFish remains the stronger documented reference for managed cloud
browser operations. This evidence does not justify a 10/10 commercial claim.

Remaining gates include physical ChatGPT iOS/provider acceptance, cross-origin
iframe controls, a human popup/tab picker, durable unified task progress,
automatic upgrade handoffs, general customer provisioning, and commercial
load/reboot qualification. The offline Windows 10 device remains outside this
rollout. Cloud fallback uses its own saved profile and remains browser-only.
