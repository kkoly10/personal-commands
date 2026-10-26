# Windows TLS startup and Reconnect feedback

## Incident evidence

The owner reports that Reconnect failed repeatedly and an OS reboot restored the connection. Actual authenticated readback at 05:06 UTC confirms source `7c4e5f667a0931149bf35b226b175a013ea8e711`, Full mode, Stop absent and a working command channel. The OS booted at 05:01:12 UTC; the new worker is PID 14344. Retained lifecycle records independently show repeated exit-code-1 starts between 04:58 and 05:00. No matching Node/PowerShell Application Error was found in the bounded OS event query.

The previous health reader returned `UNCLASSIFIED_FAILURE`. A temporary version of the same fixed-file diagnostic reader was staged in an owned Documents folder; its classifier was expanded using only public repository/Node error categories. It returned the exact retained failure **SELF_SIGNED_CERT_IN_CHAIN**, at 05:00:23.947 UTC, PID 324. It read no encrypted enrollment or helper stderr. The live worker and its immutable release were not modified to obtain this evidence. [Actual observations](evidence/2026-10-26/reconnect-startup/live-before-correction.json).

This establishes the TLS failure in that startup record. It does **not** identify the historical issuer, prove that every earlier outage had this cause, or prove that the root was already trusted by Windows at that time. Current public-hub HTTPS verifies successfully with a Google Trust Services chain. Actual Node v24.15.0 reports 145 default/bundled certificates and 94 system certificates; its default set excludes the Windows store. Do not disable TLS validation, import an unknown root or blame a particular security product.

## Design and first adversarial pass

1. Supplement Node's existing defaults with certificates already trusted by Windows for ordinary hub connections. Preserve any explicitly supplied private-hub CA exactly. Leave hostname and chain verification enabled. Do not change Windows' stores, permissions or other platforms' trust behavior. An unavailable optional system store keeps existing default verification.
2. Move initial announcement into the existing DeviceWorker retry loop. Do not poll or execute until announcement is acknowledged. Retry only the same session's repeatable metadata; retain terminal authentication/revocation behavior and uncertain command-result rules. No new connection service or workflow engine is introduced.
3. Preserve fixed TLS/helper failure categories in health. Never publish arbitrary error codes, stderr, tokens or encrypted enrollment. Add local panel feedback separating request acceptance, startup failure and an actual fresh worker heartbeat. Preserve Stop, privacy, Full/Restricted and Disconnect.

The design challenge explicitly checked private pins, an untrusted root, hostname mismatch, unavailable system stores, another platform, announcement ACK loss, terminal enrollment, Stop during startup, command duplication, stale failure records and UI completion before a heartbeat. A transient TLS failure is not authority to accept an untrusted certificate.

## Source correction and current verification

The fixed reader's original red case is retained in `evidence/2026-10-26/reconnect-startup/original-red.log`. The combined original TLS/startup failures are retained in `tls-startup-original-red.log`. Initial implementation review also found a fixture bug: Node can clear `response.socket` by the end event. The test now freezes its observed TLS authorization at the response event; assertions and validation remain unchanged.

Fresh focused Mac checks: **16 passed, four explicit Windows skips, zero failures** in `tls-startup-green.log`. Actual local TLS accepts the supplied approved fixture root and rejects no trust, an explicit empty pin and a wrong hostname; rejected requests never reach the HTTP handler. Same-session announcement retries, lost ACK, terminal enrollment and command-effect controls pass.

Native Windows panel, complete source regressions, packaged artifact publication and installed candidate acceptance are pending at this source checkpoint. No source-only result closes the incident or the broader restart/session/background-service gaps. The original hardware eligibility and Windows upgrade rollback remain recorded separately in [the upgrade report](WINDOWS11-UPGRADE-2026-10-26.md).

At application source `2ebccb45b024f832883ed98baf750477a23be18f`, the complete Mac suite passed **973 / 1,148**, with 175 explicit skips and zero failures; source checks validated 439 JavaScript modules. The first native Windows run passed **42 / 43**. Its only failure was the fixture's assumption that PowerShell 5 serializes a null object as JSON `null`; it actually emits no text. The fixture now supplies that JSON literal explicitly, preserving every null/refusal assertion. All three actual owned Reconnect-panel cases, scheduler rollback controls, process-tree cleanup and the independent minute-timer recovery passed. Original failed output is retained. A new actual Windows bootstrap test uses public synthetic certificates and an owned encrypted enrollment to exercise rejected TLS, restoration of a trusted chain and a single authenticated file effect without replacing the process.

The installed Windows 10 executor was initially stale after reboot, but the existing maintenance tool woke that already-enrolled executor. Operation `post-reboot-existing-maintenance-probe-20261026-0530` completed with `elevatedObserved:true`; no enrollment, permission change or task-time prompt occurred. This does not provision administrator execution on the separate Windows 11 laptop.

## TeamViewer and preservation

The existing Windows 10 TeamViewer now opens normally and reports ready. The official one-time Windows 11 client was launched, but an actual ID-based outgoing attempt displayed **Account required**: this installed version requires a verified TeamViewer account for outgoing connections. No account was created and no connection was established. Private host/client screenshots are outside the repository and must not be committed. No unattended-access setting was enabled.

All source changes remain on `fix/windows-maintenance-lease-20261025`; the live installation, existing releases, enrollment, owner controls and unrelated worktrees are preserved until separately verified delivery. Cleanup is limited to owned QA artifacts.
