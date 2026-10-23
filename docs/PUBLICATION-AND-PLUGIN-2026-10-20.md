# GitHub, private plugin and cloud delivery — October 20, 2026

## Delivered

- Pushed `research/commercial-foundation-20261019` through Personal Commands `git.push`, with independently verified remote SHA. Review: [PR #5](https://github.com/kkoly10/personal-commands/pull/5). Main was not merged.
- Updated the existing private **Personal Commands Mac** plugin to **1.0.2**. ChatGPT showed the new version and two skills. A fresh server download independently matched the existing app binding, four icons and both tracked skill files byte for byte. The connected app description now accurately covers Mac and Windows.
- Staged and then promoted cloud source `4a6a74771cdf2b040abf88f6c05b5d2c8a4fbca6` as deployment `dpl_87XfWp9BLFCiqYA9b4KgGiuhyw2x`. Canonical origin remains `https://personal-commands-connection.vercel.app`; credentials, tunnel identity and database schema were preserved. Previous production `dpl_BRGMiC7aCozKotwi88gKRRpVsRsy` is the recorded rollback target.
- Published the tested Mac archive and checksum as a [development prerelease](https://github.com/kkoly10/personal-commands/releases/tag/dev-companion-20261020-dea0fbf), targeted at clean artifact source `dea0fbfee95a9c1e0f3443871fa947e3d8f5f62c`. GitHub's uploaded asset digest matches local SHA256 `636a5fbac2ea77ff1f556645cdde33dd8ab18214838fac88bbbeddb45a6a45d6`.

## Actual failure and correction

The first staged deployment preserved the legacy connection but rejected both new device-bound catalogs with `DEVICE_TOOL_FILTER_INVALID`. The Vercel `/mcp/:path*` rewrite supplies its unused capture as query metadata; the new strict query filter rejected that metadata. A local regression reproduced the 400 before the fix. The handler now accepts a single capture only if it exactly matches the URL's bound device. It neither selects a target from query data nor changes permissions.

Adversarial controls reject wrong-device capture, duplicate captures, duplicate tool filters and unknown keys, with zero tool execution. The original hosted failure, local red log, corrected green logs and production outcomes are preserved and hashed in the evidence record. The rejected stage was not promoted to the canonical connection.

## Fresh verification

| Check | Actual result |
| --- | --- |
| Agent source suite, Node 24.19.0, isolated state | 600 total; 587 pass; 13 Windows-only skips; 0 fail |
| Cloud source suite after route correction | 71 total; 62 pass; 9 hosted-live skips; 0 fail |
| Registered-package builder regressions | 5 pass; 0 fail |
| Both updated skill schemas | 2 pass |
| Corrected staged and canonical production outcomes | 13 checks each, all pass |
| Catalog readback | Legacy 128; hub 6; bound Mac 125; bound Windows 109 |
| Exact-device health | Both online; native health completed on each selected device |
| Negative hosted controls | Unauthenticated 401; unknown device refused; duplicate filter refused |
| GitHub-hosted Actions | Account billing/spending limit prevented jobs from starting; no hosted test pass claimed |

ChatGPT's first **Refresh tools** attempt returned a generic error. A subsequent attempt returned to its enabled control without the error. Live plugin `system.health` and `devices.list` calls then succeeded. The first refresh failure is retained as a transient observation, not attributed to a proven cause.

The runtime on the Mac remains `1b2e906ebdbec3761d1dacebd904223792210472`, PID 63070, Full mode, human Stop inactive. No computer runtime was replaced in this delivery: these cloud additions use the tools already advertised by the installed runtimes. Windows health succeeded, but its installed release SHA remains unreported.

## What another computer receives

| Layer | How it changes | What this delivery changed |
| --- | --- | --- |
| GitHub source | Commit and push a branch; review/release explicitly | Branch and development release are available |
| Private plugin | Upload a complete increasing-version package; preserve app mapping | v1.0.2 skills and metadata |
| Cloud connection | Deploy tested source, verify, promote | Native-schema device routes plus compatible existing endpoint |
| Installed computer | Install a qualified platform package, pair, grant required OS access | Existing installations preserved |

GitHub push, plugin upload and tool Refresh do not upgrade a computer automatically. The managed selector/rollback is implemented and exercised with actual disposable processes; automatic download, migration and running-service handoff remain open. The archive is development/ad hoc, not a signed/notarized public installer. No public plugin directory approval, native Office certification or all-fifty research completion is claimed.

GitHub Actions requires an owner account billing/spending-limit resolution before hosted runs can execute. No payment settings were changed. New machines still require their own pairing and OS grants. The task-created Vercel `.env.local` was removed after deployment; account-bound ZIPs and screenshots remain outside tracked source.

Machine-readable results and original artifact hashes: [publication-and-plugin.json](evidence/2026-10-20/publication-and-plugin.json). Earlier immutable package/process acceptance remains in [INSTALLATION-AND-UPDATES-2026-10-20.md](INSTALLATION-AND-UPDATES-2026-10-20.md).
