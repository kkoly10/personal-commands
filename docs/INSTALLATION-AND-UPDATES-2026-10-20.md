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

A retained clean-code archive and old-package → new-package → rollback experiment
will be recorded after the source checkpoint exists, so its provenance can bind
to an actual clean commit rather than dirty worktree bytes. Public installer,
automatic delivery, service handoff, state-schema migration and fresh Mac/Windows
acceptance remain open. The existing all-fifty research scope is unchanged.
