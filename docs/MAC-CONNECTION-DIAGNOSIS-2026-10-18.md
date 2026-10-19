# Mac connection and Windows capability check

Scope SCOPE-018. Checked against pushed source `de5b2fd0fa6850a7d864d6caacb3322abb0135ce`, the live cloud registry, and the connected Mac health tool. See [captured evidence](evidence/2026-10-18/device-parity-and-mac-diagnosis.json).

## Push and capability status

The remote branch `feat/multi-device-windows-20261018` matches the local checkpoint. [PR 4](https://github.com/kkoly10/personal-commands/pull/4) is open and draft; this is not a merge into the default branch.

Windows is online and advertises 87 tools; the last Mac announcement advertises 122. All 87 Windows tool names also appear in the Mac catalog. Identical names do not establish identical behavior or completed qualification. Windows supports native desktop observation and interaction, Edge/Chrome browser control, files, processes, terminal, Git and downloads.

The 35 missing Windows providers include portable work still to do (ZIP operations, app installation/update/recovery, notifications, volume, menu control and an HTTP probe) as well as Apple-specific Mail, Messages, FaceTime, Keychain and AppleScript integrations. General shell capability does not qualify these missing dedicated providers as implemented. Full parity and commercial acceptance remain open.

## Sleep versus persistent disconnection

[Apple documents closing a Mac laptop's display as a way to put it to sleep](https://support.apple.com/guide/mac-help/put-your-mac-to-sleep-or-wake-it-mh10330/mac). The agent cannot offer continuous interactive control during normal sleep. The source installer configures `RunAtLoad`, `KeepAlive` and a ten-second throttle; [launchd's KeepAlive setting maintains the process](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html). Process supervision is not a promise to wake the computer or keep it awake with its lid closed.

The owner confirmed the Mac is awake during this check. The bound health call still returns `DEVICE_OFFLINE`. Its last cloud presence remains `2026-10-19T00:38:21.122605Z`. Neither its current release nor its power/sleep/launchd logs can be inspected through the disconnected route. Do not attribute the persistent outage solely to closing the lid or claim that a particular wake event has been verified.

## Reproduced startup defect and source repair

PCD-29: the previous installed integration starts the outbound cloud worker from `registerDeviceTools`, reached when the local MCP server is first used. A restarted local service can therefore remain alive with no cloud worker. Retiring the old Mac-hosted tunnel removed the incidental local discovery request that had masked this dependency. This is a defect in the migration/startup path. The latest observed outage followed the Mac rollout/restart acceptance attempt; it is not established as a lid-only failure.

Commit `6724b9a1f494f30b9906fe590e650b780a2dfef0` starts the cloud worker during runtime initialization. The overlay installer also injects startup into the installed HTTP entry point while preserving the native executor. The retry loop tolerates transient network errors with bounded backoff. None of that substitutes for installed sleep/wake acceptance.

PCD-31: rollout verification previously accepted local health without proving a functioning cloud route. The pushed rollout now checks the worker belongs to the candidate release and makes a real cloud health call. Rollback also bootstraps the old local MCP path before verifying cloud readiness.

Four focused startup, TLS dispatch and owner-migration regressions passed again during this check, including a separate runtime that announces without any local MCP traffic. These are source checks on Windows. They do not prove that the Mac has received the fix.

## Required installed acceptance

1. Restore the Mac's local MCP discovery path using the published [recovery helper](https://personal-commands-connection.vercel.app/setup/Recover%20Mac.command). Downloading alone does not execute it. The helper starts the existing connection; it does not install the permanent repair.
2. Inspect the actual active release, rollout journal and recent power/service/connection logs. Preserve the existing native executor, Full setting, owner namespace and unrelated WIP.
3. Install the source repair with cloud readiness and rollback verification. Verify cloud discovery and a real Mac health request after a service restart with no local MCP request.
4. Close the lid, observe offline presence, then reopen/wake and verify automatic return and an actual command without manual MCP bootstrap. Repeat with a temporary network interruption. Keep these acceptance items OPEN until performed.

Serial adversarial passes checked (a) process-alive versus cloud-reachable, (b) old discovery masking startup, (c) source versus installed fix, (d) stale advertised capabilities versus current execution, and (e) sleeping versus awake-but-disconnected. No new execution approvals, power preferences or security features were introduced. The physical Mac test remains blocked on local connection recovery, rather than being called complete from source tests.
