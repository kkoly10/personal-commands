# Native Windows signed-driver QA, 2026-10-26

Source commit: `53a1791b5bc5c402f7347063a307b80e50d3f40b` (GitHub branch `fix/windows-signed-driver-main-20261026`).
Device: Windows 11 `DESKTOP-GK1O0VJ`; disposable checkout `C:\Users\Komlan\Documents\PC-Driver-Main-NativeQA-20261026`.
No installed agent, broker, driver, Windows Update, or permissions were changed.

## Original failed invocation (harness error)

First invocation omitted creation of the heartbeat fixture's `OutputRoot`. Parser and earlier fixtures passed, then heartbeat failed before its test ran. The fixture's caller corrected this by creating the declared output directory; no source change was needed. Original Personal Commands process session `b7c05840-5a4c-4467-ab61-cef144306d1e`, exit code `1`, request ID `10f6f21f-bd39-4bc8-b3fe-6e1e4a60aa86`:

```text
[stdout] PARSER_OK 12
[stdout] {"positiveBinding":true,"unapprovedInfRejected":true,"fingerprintRejected":true,"hostnameRejected":true,"qualifiedHardwareMatched":true,"wrongPrefixRejected":true,"ambiguousRejected":true,"exactInfScope":true,"extraTargetRejected":true,"includesRejected":true,"sixDeviceScope":true,"unapprovedMatchRejected":true,"exactInf":true,"traversalRejected":true,"noOutside":true,"stopCalled":true,"stopped":true,"installedBrokerChanged":false,"driverInstalled":false}
[stdout] {"missingResultUnconfirmed":true,"runningResultPreserved":true,"incompleteClaimExplicit":true,"completedUntouched":true,"pendingUpdateBlocks":true,"committedUpdateUnblocks":true,"heartbeatBeforePendingGate":true,"busyEffectDefersReconciliation":true,"releasedEffectReconciles":true,"unknownDriverBlocksRetry":true,"cleanRefusalDoesNotBlock":true,"installedBrokerChanged":false}
[stdout] {"cleanPrelaunchHasNoAttempt":true,"attemptedCancellationUnconfirmed":true,"provisionalBeforeProcessLaunch":true,"driverInstalled":false,"protectedBrokerChanged":false}
[stderr] C:\Users\Komlan\Documents\PC-Driver-Main-NativeQA-20261026\agent\tests\fixtures\windows-maintenance-heartbeat.ps1 : 
[stderr] Exception calling "Open" with "4" argument(s): "Could not find a part of the path 
[stderr] 'C:\Users\Komlan\Documents\PC-Driver-Main-NativeQA-20261026\qa-output\heartbeat\status.json'."
[stderr] At C:\Users\Komlan\.personal-commands-device\runtime\shell-scripts\a95b19b7-2e1c-434e-9a71-087ed786de4f.ps1:2 char:1663
[stderr] + ... ruption') ; & (Join-Path $agent 'tests\fixtures\windows-maintenance-h ...
[stderr] +                 ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
[stderr]     + CategoryInfo          : NotSpecified: (:) [windows-maintenance-heartbeat.ps1], MethodInvocationException
[stderr]     + FullyQualifiedErrorId : DirectoryNotFoundException,windows-maintenance-heartbeat.ps1
[stderr]  
```

## Corrected invocation

Process session `0e208262-25e2-4fb4-9eab-4333936e3468`, exit code `0`, request ID `a58fe8c7-0892-4cd9-bebd-7d8f88cbb46b`:

```text
[stdout] {"updates":20,"finalSequence":20,"temporaryFiles":0,"productionReplacementExecuted":true,"administratorInstallationTested":false}
[stdout] {"scriptsParsed":6,"boundedRead":true,"oversizeRejected":true,"userSpoolRejected":true,"administratorAclTemplate":true,"atomicFileSecurityConstructor":true,"administratorInstallationTested":false}
[stdout] UPDATER_NONADMIN_REFUSAL WINDOWS_ADMINISTRATOR_SETUP_REQUIRED
[stdout] ?? qa-output/
```

Additional first-invocation passing outputs: parser 12 files; signed-driver fixture 17 true checks, no driver installed; orphan fixture 11 true checks; interruption fixture 3 true checks. Exact original output is in the red session above. The heartbeat passed 20 replacements with no temporary files after the caller made its output directory. IO fixture parsed six source scripts and passed five behavior checks. The updater refused the nonadministrator Windows 11 token before any installation with `WINDOWS_ADMINISTRATOR_SETUP_REQUIRED`.

## Existing Windows 10 broker compatibility

Device `DESKTOP-MROET3A`, existing protected broker source SHA-256 `85fe5b4467e3abe5e5a391ceb8fb87542cb0aa9cbf581609bab92741c61b4a59`. Read-only `probe` operation `nativeqa-old-broker-probe-20261026-53a1791` was submitted and then completed. Final readback:

```json
{"plan":"probe","state":"completed","steps":[],"pending":false,"reasonCode":"","operationId":"nativeqa-old-broker-probe-20261026-53a1791","completionScope":"OS_COMMAND_EXIT","elevatedObserved":true,"requestedOutcomeVerified":false,"requestId":"a05d03a2-637f-4e3c-9a2b-4acb4500200e","requestState":"completed"}
```

A separate fresh `system.privileges` readback after the probe showed `fixedMaintenanceReady:true`, `administratorExecution:"ready"`, `storageVerified:true`, and the same broker source SHA. No DISM, SFC, driver plan, or protected update was run.

## Source identity

The Windows checkout reported the exact Git commit above. Windows Git has `core.autocrlf=true`, so four physical PowerShell file hashes differ from the Mac checkout only by CRLF serialization. Normalizing CRLF to LF produced exact Mac source hashes:
- `windows-maintenance.ps1`: `338d188d9179db2c2caa0ec3b4406b70b08e5732df318ae5e09d2c5b3e86fba0`
- `windows-maintenance-broker.ps1`: `6ba339299a5de527830f6cead0e91d2d8b218a8cd1524fdde2ae908a3e9b45a4`
- `windows-maintenance-readiness.ps1`: `42f0790a24fa66358924b5402add741974a2f5618b62a68e134b6a53b8155a03`
- `windows-portable-os.ps1`: `c20eb8ecf09a7955a200c151e9095a41352382a42d49bf14d87453b936196f97`
- `windows-signed-driver.ps1`: `8cf75fc3495659c4ccba1ce85564d7c74de84361a9323c5ebc06522feb7cc2a8`

## Cleanup and preservation

Removed only the owned checkout and output directory at `C:\Users\Komlan\Documents\PC-Driver-Main-NativeQA-20261026` after guarding the exact path, commit, and absence of reparse points. The removal reported 512 entries, no reparse points, `existsAfter:false`, and `priorFixturePreserved:true`. A separate readback returned `{ "ownedFixtureExists": false, "priorFixtureExists": true }`. Windows 11 `system.privileges` still reports no enrolled administrator executor and the same standard user process, confirming that native QA did not install one. Cleanup request ID: `286c38d0-6b77-477c-8e19-f18b8d8c13f2`; independent readback request ID: `6def74d1-1c81-4555-9dc9-b8f9976fdc8e`.

