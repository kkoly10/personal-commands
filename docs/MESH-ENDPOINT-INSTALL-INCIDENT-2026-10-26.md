# Windows 10 Mesh enrollment incident and install runbook — 26 October 2026

This records an operational failure on the owner's Windows 10 desktop. It does not establish that MeshCentral itself, the installer bytes, or a particular SentinelOne detection caused the network isolation. An audit of `agent/` and `cloud/` at base commit `1f15445` found no first-party Personal Commands endpoint installer invoking MeshCentral `-fullinstall`; both launches below were manual remote commands. This correction is therefore an install procedure and a testable contract for a future installer, not a claim that shipping source now prevents a repeat.

## Retained red sequence (UTC)

| Time | Observed result |
| --- | --- |
| 18:39:20 | The approved official Mesh agent (SHA-256 `2bf242544c55a3104b15175317dbc1d4c152e1e7c7f79a9a48b76d8461dcb632`) was launched with `-fullinstall`. PID 12996 and that digest were recorded by 18:39:27. |
| 18:40:01–18:40:11 | **The same installer digest was launched a second time with `-fullinstall` and `-Wait`; that process exited 0.** No reconciliation of the first launch's service, agent identity, or network outcome preceded this replay. |
| 18:41:17.113 | Last observed Personal Commands heartbeat from the Windows 10 computer. |
| 18:41:18 | The new `KocreRecoveryAgent` service was observed Running and its installed executable hash matched the approved artifact. This proved a service existed, not that the computer remained reachable. |
| 18:46:48 | The owner first showed Chrome blocked with `ERR_NETWORK_ACCESS_DENIED`. |
| By 18:48:24 | The new Mesh node was offline. The Personal Commands and Mesh remote routes could no longer command the computer. |

The owner's subsequent Windows Network Diagnostics identified `S1-WFP-PROV` (`SentinelOne WFP Provider`) with filter `Block All Rule`; SentinelOne's local window said, “This endpoint is disconnected from the network in accordance with your organization's cybersecurity policy.” Wi-Fi association was successful. These are direct evidence of endpoint network isolation. The Sentinel management incident reason and timing have not been read, so the trigger remains unproven. The second install is a demonstrated procedure defect regardless of whether it triggered that isolation. The operator session retains the original command receipts and the owner's diagnostic photos; this document omits credentials, full node IDs, and device secrets.

## Corrected one-attempt procedure

1. Before launch, bind the exact Personal Commands device and Mesh enrollment group. Record the approved installer digest, current Mesh service names, executable paths and hashes, existing node identity, current Personal Commands heartbeat, target HTTPS reachability, and endpoint-protection status. Preserve the old agent identity for rollback. An already running expected service and a reachable exact node are a verified no-op, not a reason to reinstall.
2. Launch the approved artifact **once**. Retain the request ID, launch acknowledgement, process ID and time. A timeout, lost acknowledgement, or installer exit code 0 is not permission to launch it again.
3. Reconcile the original attempt from actual target state: exact service name/path/status and installed hash; one exact node in the intended group, online and responding; Personal Commands heartbeat and an independently observed outbound HTTPS check from the target; and current endpoint-protection/network status. The service, node and network checks must all pass before reporting enrollment complete.
4. If any readback is missing or contradictory, mark the attempt **outcome unknown** and stop. Do not rerun `-fullinstall`, remap by hostname alone, or try another remote product. Preserve the original receipt and use the existing independent recovery route or local administrator investigation. An offline endpoint cannot attest its current Stop/Private state.
5. For the present incident, use the SentinelOne management console to review the endpoint's incident and isolation timeline. Restore network access through its supported reconnect action only after the responsible administrator establishes that this enrollment is authorized. Do not disable or uninstall SentinelOne, reset firewall rules, or assume removing Mesh will release a policy isolation. Verify Chrome/HTTPS, Personal Commands and Mesh independently after release.

## Future first-party installer acceptance

When Personal Commands adds a Mesh endpoint installation path, it must persist an attempt keyed by device, artifact digest and request ID **before** process launch; serialize concurrent requests; reconcile an earlier attempted or confirmed install from the service, executable digest, exact Mesh node and target network before considering any new launch; and stop on uncertain or missing readback. A process exit code or cloud command acknowledgement alone cannot mark success. Regression cases must cover lost acknowledgement after commit, second identical request, changed digest or node, running service with offline node, online node with isolated network, and a healthy already-installed no-op. Neither an installer nor a test may auto-disable endpoint protection to satisfy these checks.

This checkpoint changes no native agent, Mesh service, endpoint policy, deployed cloud route, or Windows installation. The Windows 10 network recovery and Windows 11 upgrade remain open until live readback succeeds.
