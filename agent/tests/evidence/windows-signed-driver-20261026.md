# Isolated Windows signed-driver maintenance evidence — 2026-10-26

Scope: source and disposable native checks only. No protected broker was updated, no driver was installed, and no Windows 10 upgrade was started by this worktree.

## Actual owner Windows 10 read-only observations

- Official ASRock archive `ASRock-INF-10.1.18295.8201.zip`: SHA-256 `fcedb37da836083325fbc614a137d265d9c209fbbdd354f610e130f8a30e67d2`.
- Exact Windows10-x64 `CometLakePCH-VSystem.inf`: 60 distinct Intel PCI model IDs; exact live scope for either A3A1 or A3A3 is six devices: A3A1/A3A3 Code 28 and A3EA/A392/A398/A3C8 Code 0. Exact Windows10-x64 `CometLakePCH-VSystemThermal.inf`: one model ID, matching A3B1 Code 28. The corrected `Get-InfDeviceScope` returned these counts on the actual archive and device inventory.
- Both pinned INFs contain `Include=machine.inf` and specific `Needs` lines in install sections. The first proposed implementation wrongly rejected all Include/Needs; the corrected protected allowlist matches only those exact frozen directive multisets. A new reference is rejected.
- `CometLakePCH-V.cat` from that Windows10-x64 archive entry: SHA-256 `482c8582633858adf1d96856b850a946918dd131af5eed8f306929dfa9038dea`; `Get-AuthenticodeSignature` returned `Valid`, signer `Microsoft Windows Hardware Compatibility Publisher`. The temporary catalog extract was deleted.
- After a concurrent ordinary-agent update, read-only recheck still found the same archive hash, four healthy Code 0 and three Code 28 devices. Existing protected maintenance broker remained ready, source SHA-256 `85fe5b4467e3abe5e5a391ceb8fb87542cb0aa9cbf581609bab92741c61b4a59`. No driver association changed.

## Disposable native Windows 11 checks

Fixture root: `C:\Users\Komlan\Documents\PC-Driver-Plan-Fixture-20261026` on device `cdd440c8-12f0-4ef0-9dfe-f021f012c8cf`. The folder contains copied candidate scripts and owned fixture outputs, not installed broker files.

- PowerShell parser: zero errors across broker, worker, signed-driver helper, readiness, installer, updater, and three fixture scripts.
- `windows-signed-driver-fixture.ps1 -SourceRoot <fixture root> -OutputRoot <fixture root>\driver-test4`: positive binding, exact six-device and one-device scopes, unexpected model rejection, unexpected Include rejection, archive traversal rejection, Stop control and no-outside-write checks all true. `driverInstalled:false`, `installedBrokerChanged:false`.
- `windows-maintenance-orphan-fixture.ps1 -BrokerFile <fixture root>\windows-maintenance-broker.ps1 -OutputRoot <fixture root>\orphan-test5`: missing/running receipts become unconfirmed, incomplete protected claim is explicit, completed receipt remains untouched, pending update blocks dispatch, committed update releases it, heartbeat precedes update gate, busy effect mutex defers reconciliation, and unresolved driver history blocks another attempt. All checks true; `installedBrokerChanged:false`.
- `windows-maintenance-interruption-fixture.ps1 -WorkerFile <fixture root>\windows-maintenance.ps1 -OutputRoot <fixture root>\interruption-test1`: clean prelaunch cancellation has no attempt, a provisional attempted receipt precedes ProcessHost, and attempted cancellation is unconfirmed. All checks true; no driver install.

## Mac checks

- `npm run build:native` and `npm run build:control`: completed in the isolated worktree only.
- `npm test`: 1,163 total, 985 passed, 0 failed, 178 skipped (full suite after generated catalog and local build repair). Full log: `/tmp/pc-driver-plan-final2-mac-suite-20261026.log`.
- Focused maintenance and related regressions after the latest history/receipt changes: 51 total, 47 passed, 0 failed, 4 native skips. `npm run check`: 441 modules checked. `npm run roadmap:check`: passed.

## Qualification boundary

The installed Windows 10 broker is an older protected source and cannot execute `signed_driver_install` until the new administrator-owned updater is enrolled locally. No administrator-authorized live updater transaction, forced swap-failure rollback, actual PnPUtil effect, reboot, or post-install driver association readback has been performed. The disposable fixture does not qualify those live steps. Existing fixed maintenance plans remain available against a verified old broker by using its protected source hashes; the new driver plan is gated until the new broker is verified.
