# Reconciled reliability release — October 25, 2026

Base main: 5e69cba4d5b628078ea714ebc42837a912fba7b0. Origin fixes: 8f0be72531bb8be319655da2bce093d67b4d768c.

The four fixes preserve explicit nested operation IDs, failed-command outcomes, task diagnostic recovery and read-versus-execute semantics. Reconciliation retains PR 30 consent metadata, its immutability, maintenance-receipt handling and effective-authority checks. No installed permission settings are changed.

Mac validation: 48 focused tests passed, and full agent suite 933 passed / zero failed / 152 explicitly skipped. Windows native validation and installed acceptance remain pending at this checkpoint. Skips are not passes.

The owned-device harness is agent/scripts/qualify-reconciled-workflows.mjs. It requires an exact installed source SHA and one of two explicit development devices. It never selects the Windows upgrade computer. Three catalogs: code/test/Git/browser/API/SQLite; one-time migration plus partial-failure diagnosis/replay; local app release/restart with preserved database readback. These are complete bounded development fixtures, not qualification of every hosted provider, physical phone network transition or production deployment.

Release records will distinguish repository publication, installed runtime, connected tool tests and actual application postconditions. No false-success or duplicate-write claim extends beyond the observed cases.

At the start of this turn, actual cloud calls and Vercel polling logs showed CONNECTION_DATABASE_TIMEOUT/UNAVAILABLE. Connectivity later recovered without configuration changes. No root cause or repair is claimed for that transient outage. This remains an operational reliability observation.

## Fresh native-block diagnosis, 20:28–20:33 UTC

The first full Windows candidate run completed with 910 passed, four failed and 162 skipped (1076 total). The three UtilityAgent tests fail before native code executes: the owned process host returned exit 125 and PROCESS_CREATE_FAILED_4551. A read-only Win32 lookup reports Application Control blocked the file. Matching CodeIntegrity 3077/3033 events identify the newly compiled UtilityAgent.exe. The separate custom-stop installer fixture has matching events at 16:14:32 local for its staged installer.exe. All four are native signing/trust acceptance failures, not evidence of a broken ZIP algorithm. They remain failed/unqualified; they are not silently converted to skips or successes.

The runtime wrapper was also hiding that OS diagnosis behind WINDOWS_OPERATION_FAILED. A narrow correction now returns a fixed policy-block code, component and numeric OS code without raw command/output data or automatic retry. Installer startup preserves its actual Win32 exception and reports policy refusal. Eight new focused diagnostic cases plus existing preflight and task cases passed 44/44 locally on Mac. Windows negative-contract checks are pending at this checkpoint.

No Windows security policy, allowed-executable rule or permission was changed. No denied image was renamed, rebuilt to evade detection or executed through an alternative loader. The intended delivery remains the existing supported JavaScript/runtime overlay: its already-installed native binaries are preserved byte-for-byte and independently preflighted. Newly compiled native distribution remains a separate signing gate; a source-only update cannot be advertised as qualification of those rejected images.

The installed acceptance harness now checks Windows runtimeProvenance.sourceCommit and requires sourceVerified/nativeVerified, rather than assuming RELEASE.json exists. The existing human-owned Mac browser must retain its process, page IDs, profile, session and controller through any operator handoff. The repository contains a previously qualified session-preserving operator sequence; general automatic OTA preservation is not claimed.

## Final installed acceptance

The final review supersedes the earlier pending activation checkpoints: `docs/RECONCILED-RELIABILITY-ACCEPTANCE-2026-10-25.md`. Runtime f30ca0a04aa87ab9fa418666611f168329e8df38 is installed on both development computers. All three defined workflows passed on each, with independent persisted-state verification and confirmed cleanup. Both existing human-owned Mac browser sessions were preserved. The fresh unsigned Windows native-distribution gate remains explicitly open; no broad fresh-installer certification is claimed.
