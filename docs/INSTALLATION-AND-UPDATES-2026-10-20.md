# Installation and updates — October 20, 2026

Isolated continuation of `research/commercial-foundation-20261019` at
`fcfd571c5b3955a7a56a4da52c8abc91a97716d2`. No live installation, deployment,
publication, push, merge or permission changes are part of this slice.

## Observed distribution state before changes

- Freshly fetched GitHub `main`: `4686b38ef5df81acb02b63cfb51085fa0567be91`.
  This research branch is 53 commits ahead, zero behind. The remote has no
  `research/commercial-foundation-20261019` branch. Committing is not pushing.
- Live Mac health: `1b2e906ebdbec3761d1dacebd904223792210472`, same PID 63070,
  Full Control, stop inactive. Source development does not change that release.
- ChatGPT's actual private **Personal Commands Mac** plugin detail page shows
  **1.0.1**. This is plugin metadata, not the version of either desktop runtime.
  Its connection is working; the current source-only compact/bound routes have
  not been deployed. No fresh public publication status is established here.
- The Mac currently has an Apple Development signing identity, not a Developer
  ID Application distribution identity. Public notarized delivery is unfinished.
- GitHub's release API currently returns an empty release list. There is no
  published companion release channel for a new computer to inherit today.

## Update layers

| Layer | What changes it | What it does not do |
| --- | --- | --- |
| Git checkout/branch | Commit, then push the chosen branch | Install or run it elsewhere |
| Desktop companion | Install a tested, platform-specific release on each device | Update the hosted relay or plugin skills |
| Cloud relay/MCP service | Deploy compatible server code | Replace a device's local executable |
| Plugin package | Update/import/review/publish that package as applicable | Copy the companion onto a computer |
| Tool definitions | Runtime announces its real tools; relay exposes them; client refresh/review accepts metadata | Grant new OS permissions or create an unsupported platform adapter |

For a custom direct ChatGPT MCP connection, OpenAI documents deploying/restarting
the server, refreshing the connection and testing a new conversation. Published
plugins use continuous review for tool metadata. Imported skills and submitted
plugin information require a new version/review/publication. Backward-compatible
server implementation changes can run behind the existing contract.

Sources: [OpenAI connect/refresh](https://developers.openai.com/plugins/deploy/connect-chatgpt),
[published metadata maintenance](https://developers.openai.com/plugins/deploy/app-review),
[GitHub releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases).
Desktop Commander's [documented remote setup](https://github.com/desktop-commander/remote-desktop-commander/blob/main/docs/SETUP.md)
also requires a running local agent; installing its connector alone does not
install the host software. Its public remote service implementation is closed.
No assertion about its undocumented internal updater is made here.

## Proposed next slice and adversarial design pass

Reuse the existing portable companion and release-integrity verifier. Add a
development-only managed directory with immutable version folders, one stable
launcher, a current selector, retained previous version, and a durable selection
journal. A local operation copies and verifies a package, probes its startup,
then switches the selector atomically. Running processes remain untouched;
the new version is selected on the next launch. Existing runtime coordination
still prevents competing executors. This is a component for the public installer,
not an automatic update service or a new service/daemon.

| Adversarial challenge | Design correction |
| --- | --- |
| Checksums are presented as publisher trust | Keep development-only labels and `publisherAuthenticated:false`; no automatic download/execution. Public Developer ID/notarization/update trust remains required. |
| Update overwrites credentials, Stop, permissions or journals | Only owned package folders and selection metadata are written. Runtime state remains outside this directory and is never restored from backup. |
| A client is pinned forever to a versioned executable | Stable launcher and stable client-config point at the managed directory, selecting the current immutable package at each start. |
| Concurrent installers or abrupt exit leave a stale lock | Reuse existing kernel-released DeviceAuthority mutex with a separate installation key. Never share the runtime's authority key. |
| Crash before/after selection creates an untraceable version | Persist intended transition before selector change; status reports pending reconciliation; recovery reads the actual selector and verified package before finalizing. Never guess or retry a task. |
| Failure silently switches an unexpected concurrent selector | Compare actual selector to the recorded expected version before mutation/rollback; preserve an unknown selector and report recovery required. |
| Packaging changes bytes after initial verification | Verify the copied staging directory and final retained version, not merely the source's completion claim. |
| A target directory contains unrelated work | Refuse nonempty unmanaged directories, symlink roots/unknown selectors, nested source/target paths and collisions; remove only the operation's own staging paths. |
| A successful startup probe is claimed as runtime health | Probe only startup/import viability; report that scope. Actual runtime/file/replay checks are separate owned experiments. No claim of state migration, installed-service rollback or fresh-machine GUI acceptance. |
| Rollback erases tasks completed by the newer version | Roll back executable selection only. Keep shared state and uncertain effects intact; cross-version schema compatibility remains unqualified. |

Public delivery still needs account pairing/recovery, signed platform artifacts,
a published stable release channel, state/protocol compatibility, a controlled
background update coordinator, and separate Mac/Windows fresh-device acceptance.
Apple's [distribution guidance](https://developer.apple.com/macos/distribution)
distinguishes developer-managed outside-App-Store software updates from App Store
delivery. Do not interpret GitHub's source ZIP as a ready-to-run installer.

## Execution evidence

Raw logs: `~/Documents/PC-Install-Update-Evidence-20261020/`.

- Original missing-capability red: `original-red.tap` (installer module absent).
- Actual implementation adversary reproduced an interrupted initial-layout
  recovery failure. `adversarial-red.tap` retains it; the second failure in that
  log is the not-yet-added before-publication fault-injection hook, not another
  historical product defect. Initialization now publishes a complete staged
  layout atomically, with conservative repair of recognized partial model
  layouts. `adversarial-green.tap` / `second-adversarial-green.tap` pass.
- The first actual package MCP run was correctly refused by the installed
  user's executor mutex (`real-package-first.tap`). A synthetic user's HOME
  isolates that owned fixture without modifying or bypassing the real runtime.
  `real-package-green-attempt.tap` confirms actual transport, runtime health,
  append/readback, restart/replay, stable configuration and synthetic Stop refusal.
- CLI inspection reproduced misleading pairing advice for a missing package
  path (`cli-diagnostic-red.tap`). The diagnostic is now scoped to its action.
- Initial complete source suite: **598 total, 585 pass, 13 Windows-only skips**, zero
  failures/cancellations. Twelve entries were initially added relative to the 586-entry
  foundation checkpoint: 11 installer/CLI transaction entries and one actual
  packaged MCP integration subtest. The original suites remain included.
- Cloud regression: **69 total, 60 pass, 9 hosted-live skips**, zero failures.
  No cloud source was changed. These are local tests, not cloud deployment.
- Syntax/pinned dependency/native build-consistency check passes for 279 JS
  modules. Roadmap check preserves 61 workstreams and 1,169 original fragments.
  No Swift/C# source changed; no new native compilation is claimed for this slice.
- Owned crash tests exit an actual child process before and after selector
  publication. Recovery examines the real symlink and verified retained bytes;
  a different concurrent selector is preserved and recovery is refused.
- Candidate copy corruption and startup failure retain the previous selector.
  Rollback changes executable selection only, without restoring runtime state.
- A subsequent actual-process adversary found a mutable-selector race: the
  already-starting A process read B's file after an update (`immutable-process-red.tap`).
  The stable launcher now resolves the physical immutable release directory once
  before executing any version-specific path. A regression requires A to finish
  with A's bytes while a new launch observes B. It does not stop either process.

### Final code, archive and complete owned acceptance

- Initial implementation checkpoint: `c6bd4e68e4e48c5cd2703eff672f987140dccd27`,
  parent `fcfd571c5b3955a7a56a4da52c8abc91a97716d2`.
- Corrected code checkpoint: **`16be21844af730437575ff7e5b68c7e5133bdd54`**,
  parent `c6bd4e68e4e48c5cd2703eff672f987140dccd27`, same isolated research branch.
- Following the immutable-process race fix, the fresh complete source suite is
  **599 total, 586 pass, 13 Windows-only skips**, zero failures/cancellations.
  This is 13 added entries relative to the foundation checkpoint: 12 installer
  transaction/CLI/process entries and one packaged MCP integration subtest.
  `final-agent-after-race-fix.tap` and `final-check-after-race-fix.log` are final.
- Clean-source runtime-accepted package: `companion-16be218/`, initial archive
  `PersonalCommands-darwin-arm64-development-16be218.tar.gz`, in the evidence
  directory above. Package tree digest:
  `788821c2e71eb5f9862acc14dffa2d005d244314b26ad7b4506e6b6eaa7783da`.
  `sourceDirty:false`, Darwin arm64, bundled Node v24.19.0. Development/ad-hoc
  provenance is explicit; this is not a notarized public download.
- `upgrade-acceptance.mjs` independently starts actual MCP stdio processes from
  the retained October 19 `bbafc22` archive, then the clean new package, then
  rolls back. Each version replays the same durable append against real shared
  fixture state. A different Python observer reads the final file: the nonce
  appears **once**. This proves the specific tested state/operation transition,
  not arbitrary cross-version schema compatibility or universal exactly-once.
- Two further real MCP stages update and roll back while an isolated synthetic
  Stop remains active. Both deny new writes with `KILL_SWITCH_ACTIVE`. All five
  processes report the actual selected release SHA; the synthetic existing Full
  record remains byte-identical and health reports its expected local-consent
  basis. No live owner-control action is performed.
- `observe-upgrade.py` imports no product verifier. It checks old/new inputs and
  both actual retained installed copies: **1,498 old and 1,499 new inventory
  entries**, with **99 old and 100 new shipped source files** compared directly
  to the corresponding Git objects. It reads the real selector, install record,
  full-selection bytes, stop bytes and actual output. It rejects unlisted bytes
  and leaves no pending selection. The separate archive check subsequently
  rejected the manually created compressed deliverable as described below.
- `fixture-cleanup.json` records absence of every logged owned test fixture;
  `upgrade-cleanup.json` independently confirms removal of the complete upgrade
  fixture. Inputs, red/green logs, scripts and receipts remain. The superseded
  owned `c6bd4e6` intermediate build was removed after retaining its commit,
  build metadata and red reproduction. No unrelated cleanup was performed.
- Final live observations at 23:36 UTC: Mac remains on `1b2e906`, PID 63070,
  Full, Stop inactive. Windows remains healthy, PID 9212, Full, Stop inactive;
  its health still reports `release:null`, an explicit release-provenance gap.
  Neither installed executor was replaced or restarted. The temporary plugin
  inspection tab was closed; the original Chrome tab remains.

Machine summary: [installation-and-updates.json](evidence/2026-10-20/installation-and-updates.json).
No remote branch, main, OpenAI plugin package, relay deployment or production
data was changed. Earlier work on GitHub and the private plugin's existing 1.0.1
version are separate from these new local commits.

### Archival follow-up

The first archive observer used random access inside gzip, causing repeated
decompression. Only that owned diagnostic Python process was terminated; a
one-pass streaming observer replaced it. The observer then correctly rejected
unlisted macOS AppleDouble `._` metadata files in the manually created archive.
That archive is retained as superseded evidence, not an accepted deliverable.
`archive-original-red.json` preserves its hash, unexpected-entry samples and
the diagnostic performance correction.

The builder now supports `--archive /absolute/new-file.tar.gz` using the existing
release verifier and system tar. It verifies a private snapshot, excludes
AppleDouble sidecars during construction, leaves source/Gatekeeper attributes
untouched, and publishes without replacing a concurrent output file. A real
extended-attribute fixture verifies archive reopen/readback, collision and nested
output refusals. The complete suite after this correction is **600 total,
587 pass, 13 Windows-only skips**, zero failures/cancellations.

**Final code checkpoint:** `dea0fbfee95a9c1e0f3443871fa947e3d8f5f62c`, parent
`16be21844af730437575ff7e5b68c7e5133bdd54`. The clean final package is
`companion-dea0fbf/`, archive `PersonalCommands-darwin-arm64-development-dea0fbf.tar.gz`.
Archive size: **42,354,850 bytes**; SHA-256:
`636a5fbac2ea77ff1f556645cdde33dd8ab18214838fac88bbbeddb45a6a45d6`.
Tree digest: `dcdfbf8038370958ddc85b812493d24c4cebbb7100d46debce3f4d3f90472f80`.
The one-pass independent archive observer verifies all **1,499 inventory entries**,
with no extra sidecars. The complete five-stage real MCP upgrade/replay/rollback/
Stop experiment was rerun from `bbafc22` to this final code and passed the separate
Python observer. It again checks 100 new shipped source files directly against
Git, actual retained copies, final output, selector and unchanged fixture controls.
The prior `16be218` acceptance is preserved under `prior-16be218/`.

**126 logged owned test paths** are independently absent, plus the complete final
upgrade fixture. The final and historical review inputs/receipts remain explicitly
retained. Final syntax/native consistency and roadmap checks pass. No native
rebuild, Windows fresh installation, hosted CI run or production update is claimed.
Subsequent evidence-only commits change no agent/cloud implementation; this final
artifact remains bound to `dea0fbf`. New version selection is effective on next
launch, and the running installed systems remain on their observed prior versions.

### Remaining delivery gaps

The new operation is a **managed development package selector**, not a finished
automatic updater. Running services are not handed off, stopped or restarted.
Public installer, verified account pairing/recovery, signed platform delivery,
stable release publication, automatic update download/coordination, state/protocol
migration, combined local/cloud consumer service, and fresh Mac/Windows GUI
acceptance remain open. Native Control UI is still not bundled/qualified in this
portable archive. CI publication and Node-24-specific package acceptance still
need dedicated release-job qualification; local tests are not hosted CI evidence.

Mac-only adapters do not become Windows capabilities by copying source. Each
platform must announce the tools it can actually execute. New machines will need
their own pairing and required OS grants. Source is preserved in branches;
qualified work must be reconciled into a release before customers inherit it.
No part of this checkpoint certifies all-fifty research, native Office support,
the reliability benchmark, or public commercialization. The separate R&D and
connection-repair worktrees and main checkout remain clean and preserved.

## Subsequent authorized delivery

The completed branch was subsequently pushed, the existing private plugin updated to 1.0.2, the compatible cloud routes tested and promoted, and the verified Mac archive published as a development prerelease. See [PUBLICATION-AND-PLUGIN-2026-10-20.md](PUBLICATION-AND-PLUGIN-2026-10-20.md) for final remote/deployment evidence and the GitHub Actions account billing blocker. This supersedes earlier local-only delivery statements while preserving the qualification limits above.
