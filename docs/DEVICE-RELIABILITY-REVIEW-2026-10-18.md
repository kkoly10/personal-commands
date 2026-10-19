# Device reliability follow-up review

Scope SCOPE-018. Serial code review after the live cloud and downloaded Windows installation, followed by focused regression and physical checks. No execution approvals or security-product features added.

| ID | Class / severity | Reproduction and consequence | Fix and closure evidence |
| --- | --- | --- | --- |
| PCD-21 | CODE_DEFECT / high | Fail task registration after stopping the previous Windows task: setup exited without restoring it. | Wrap activation in restoration on every exception. Actual injected Task Scheduler registration failure restored the original task arguments and reconnected; windows-failed-upgrade.json. |
| PCD-22 | CODE_DEFECT / medium | Interrupt Node extraction after node.exe appears but before npm files: retry incorrectly skips runtime installation. | Validate the complete runtime, verify download and stage/exercise it before moving into place. Partial tree retained with an incomplete suffix. Physical downloaded-runtime installation passed before this fix; interrupted extraction re-test still required. |
| PCD-23 | INTEGRATION_GAP / high | Cloud owner was assigned a new client namespace; legacy Mac task/routine/process ownership could become inaccessible despite preserved files. | Explicit local migration aliases only the matching configured owner principal to legacy-mcp. No actor-kind change. Regression tests cover configured owner, unconfigured owner and mismatched principal; installed acceptance remains pending Mac recovery. |
| PCD-24 | CODE_DEFECT / medium | Existing setup page opened without invitation, then navigated to an invitation fragment: the page stayed disabled. | Handle hashchange and re-read/clear the fragment. Syntax check passes; actual deployed same-tab navigation and download passed. |
| PCD-25 | CODE_DEFECT / medium | Poll and heartbeat status writes could be read halfway through a JSON file by the local status window. | Unique private temporary file and atomic rename. Device worker TLS and privacy/retry regressions pass. |
| PCD-26 | CODE_DEFECT / high | Worker was launched before assignment to the supervisor's kernel job; early descendants could race the assignment. | Create suspended, assign job, resume. Actual owned-worker/descendant launch-and-stop regression passes on Windows. |
| PCD-27 | INTEGRATION_GAP / medium | An early standalone Mac cloud-worker LaunchAgent could return at sign-in alongside the in-process worker. | Retired its owned plist to protected backup and verified inactive through the actual bound Mac tool. |
| PCD-28 | GUARANTEE_LIMITATION | Public-beta cloud daemon hosting and incomplete reboot/new-Mac/browser acceptance cannot justify a commercial certification. | Recorded explicitly in cloud evidence and current device documentation. Remains open. |

The previously committed LAN evidence is retained as historical and explicitly superseded. Current cloud evidence identifies actual devices, installed compositions, live results and remaining acceptance. Tests do not stand in for physical reboot or full Windows parity.

| PCD-29 | INTEGRATION_GAP / high | Retire host ingress, then restart Mac: its in-process cloud worker starts only when local MCP is first called, leaving no path to that first call. | Source starts the worker at runtime boot; overlay injects boot startup while preserving the existing executor. Regression reproduces the old failure and passes after the fix. Mac installed recovery and restart acceptance remain OPEN. |
| PCD-30 | CODE_DEFECT / medium | Stop a device during long polling: the server kept updating lastSeen while checking its database queue, extending presence beyond the real device heartbeat. | Presence is refreshed only at an incoming poll; disconnected polls are aborted. Actual database regression passes. Both-host-offline live re-test follows deployment. |

The live expiry tests originally used deadlines one millisecond before the Windows clock. Cross-host clock differences made those two cases flaky; explicit expired fixture deadlines now use a one-minute margin. All 12 actual database tests pass after the scoped migration. Existing rental public table count remains 128.

| PCD-31 | INTEGRATION_GAP / high | Mac rollout readiness checked only local health, allowing a cloud-disconnected release to be called healthy. | Source now verifies that the cloud worker belongs to the new release and executes a real cloud health call. Rollback bootstraps the older local MCP compatibility path before cloud verification. Syntax and 14 release transaction regressions pass; physical installation acceptance remains OPEN until local Mac recovery. |

Post-fix live acceptance: with both physical executors offline, the shared cloud MCP still advertised all 128 tools. An explicit offline Windows call returned DEVICE_OFFLINE. The Windows task was restarted in a finally block and reconnected. See both-computers-offline.json.
