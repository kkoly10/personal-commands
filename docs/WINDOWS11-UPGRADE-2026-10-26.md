# Windows 11 in-place upgrade continuation

The owner explicitly authorized the upgrade, required retaining personal files and installed applications, and waived further backup work on October 26. Keep the existing partial backup and its historical receipts, but do not turn backup completion into a new prerequisite.

## Verified prerequisites and repaired maintenance

The installed Personal Commands release is `7c4e5f667a0931149bf35b226b175a013ea8e711`, Full mode, with the existing owner controls and D: folder grant preserved. The screenshot's prior D: path restriction and maintenance lease cancellation are superseded by actual native folder access and fresh completed elevated probe/SFC command receipts. The SFC verification command exited zero; its receipt proves command completion, not an independent file-by-file integrity oracle. See [installed acceptance](WINDOWS-RECONNECT-ROLLBACK-2026-10-25.md).

The actual Microsoft-signed PC Health Check app was opened and its Windows 11 check invoked through the native UI. It reports **This PC meets Windows 11 requirements**: Secure Boot capable, TPM 2.0 enabled, supported Intel Core i5-10400, 16 GB RAM, 512 GB system storage and six CPU cores. This is actual application readback, not inferred from the processor alone.

Before restart, Windows was Pro 1909, build 18363, en-US/x64, and PortableOperatingSystem was zero. Microsoft requires Windows 10 version 2004 or later for its Windows 11 assistant: [official download guidance](https://www.microsoft.com/en-us/software-download/windows11). Use the supported in-place path and verify the retained-files/apps selection before any final setup commitment.

## Update dispatch and current recovery checkpoint

Settings initially showed the last old scan and an existing NoAutoUpdate=1/AUOptions=1 policy. No update policy was changed. Two initial Settings focus attempts failed before input while the elevated legacy maintenance console was foreground. Opening the already installed Microsoft PC Health Check app through the normal first-party app tool restored ordinary focus; the subsequent Settings action succeeded remotely. Do not treat one foreground failure as proof that the owner must sit at the computer, or close the protected maintenance host merely to change focus.

The authorized Check for updates action advanced the previously downloaded **Feature update to Windows 10, version 22H2** to **Pending restart**. Restart now was invoked once. Its next actual UI state warned about another signed-in user; the owner console was active and Asia's session was disconnected. Restart anyway was then invoked once for the authorized upgrade. The final pre-restart heartbeat was 2026-10-26 04:05:12.937711 UTC.

At 04:09:12 UTC the separate Windows 11 host resolved DESKTOP-MROET3A to 192.168.0.35 and received a ping response. TCP 3389 was not accepting connections. A read-only remote Task Scheduler query later timed out with no output or mutation. These observations do not establish the screen state or update result. Desktop Commander has no enrolled Windows target. TeamViewer is installed on Windows 10, but the Mac's TeamViewer browser portal had no signed-in session; no credentials were submitted and the temporary tab was closed.

The exact operation/request identifiers and prerequisites are retained in [checkpoint evidence](evidence/2026-10-26/windows11-upgrade/upgrade-checkpoint.json). Do not repeat the restart or reinstall the agent from a stale heartbeat alone.

## Actual return and rollback

The agent returned automatically by 04:14:43 UTC. Authenticated health showed a new PID 13752 in Full mode at the unchanged installed release; a native desktop read returned EA's application window. Actual OS readback still showed Windows 10 Pro 1909/build 18363, with a new boot time and only the owner console signed in. The prerequisite update therefore did not take effect.

Windows Update history reports result 4 / HRESULT 0xC1900101 for the 22H2 feature update. The readable SetupDiag XML and registry result, generated at 00:12:09 local time, report rollback code 0xC1900101-0x20017. Its metadata also carries an October 23 upgrade start and target build 26100.9445, so do not silently present this mixed historical provenance as a newly identified culprit. Microsoft describes this family as a SafeOS/boot failure often involving drivers, hardware configuration or third-party software: [specific resolution article](https://learn.microsoft.com/en-us/troubleshoot/windows-client/setup-upgrade-and-drivers/upgrade-fails-with-error-0xc1900101-0x20017). No particular driver is proven yet.

The ordinary execution token was denied access to the protected $WINDOWS.~BT Panther error log; its ACL was preserved. SetupDiag's separately readable output was used instead. The WUA COM history Date is documented as UTC; an initial display incorrectly called ToUniversalTime on the COM value and shifted it four hours. Preserve the raw date/UTC contract in subsequent analysis rather than treating that display as a reliable event timestamp.

The agent's next last heartbeat was 04:16:46.910988 UTC. A requested event-log diagnostic did not dispatch and returned DEVICE_REQUEST_TIMEOUT with outcome not_started; no event-log result exists from that request. At 04:20:23 UTC the independent Windows 11 host still received a ping from 192.168.0.35, while ports 135/445/3389/5985 were closed. This is not proof of sleep or of the update being in progress. No additional restart or installer was dispatched. The software inventory includes SentinelOne, NinjaRMM and Tactical RMM; these are relevant environment facts, not a proven cause and not permission to disable them.

A possible large-PowerShell-output trigger was independently challenged on Windows 11 using an owned isolated AgentRuntime at the same 7c source. The real registry-provider serialization emitted 363,269 bytes; the command exited zero, its full bounded capture remained available, a subsequent command and health check succeeded, and the largest observed event-loop delay was about 131 ms. The owned temporary state was removed. This hypothesis did not reproduce an agent failure and is not a diagnosed cause. The [probe source](evidence/2026-10-26/windows11-upgrade/output-probe.mjs) and [actual result](evidence/2026-10-26/windows11-upgrade/output-probe-result.json) are retained; raw registry/license data was not copied into the repository.

Next: recover an existing authorized control channel, collect the actual rollback/driver evidence, correct a demonstrated cause, and then continue the in-place upgrade. A ping, invoked button, downloaded image or pending-restart label is not proof of a completed OS upgrade. If Windows returns at a secure sign-in surface, identify the actual available authentication/control path; do not disable authentication or claim an observed local sign-in requirement without evidence.
