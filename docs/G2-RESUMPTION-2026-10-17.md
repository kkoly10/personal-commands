# G2 resumption — October 17, 2026

The owner resumed G2 after entering a Mac password. The previous deferral is historical and has been revoked. The password is not evidence that a specific retired Keychain check completed or that a reboot/cellular test passed.

## Current readiness

Actual Personal Commands MCP reports installed `c5928eb17540a58cd73ee80cdeed2e7610a427fe`, healthy, Full Control and owner trust enabled, with no stop marker or abnormal hold. Authenticated local tools/list returns 115 tools. Both agent and tunnel LaunchAgents are running. Native tunnel doctor reports 14 passing checks; loopback liveness/readiness return 200, and control-plane and response-delivery components report OK. The stable native HTTP tunnel runner matches source. Native HTTP mode's MCP observation reports unknown; it is not treated as discovery proof. Actual authenticated discovery and a connected tool invocation provide that separate evidence.

No managed process session was running at the initial check. FileVault is on. The current boot-session UUID and Full Control preference hash are preserved in [readiness evidence](evidence/2026-10-17/g2-resumption-readiness.json), for comparison after an actual restart.

## Next acceptance

1. Owner confirms the phone is using cellular with Wi-Fi disabled. Then run a fresh connected tool request and disposable file readback while that condition is confirmed.
2. Obtain explicit permission to interrupt the Mac for a real restart after readiness checks. The owner must unlock FileVault/log in locally after restart. Then compare boot-session UUID, LaunchAgents, tunnel health, Full Control, and actual permitted tool execution. A process restart is not counted as a Mac reboot.
3. Continue separately scoped transport/provider recovery and remaining FS-6/FS-8 qualification. Reuse the already accepted hosted app and protected Preview/cleanup evidence from the [latest G2/FS-9 report](G2-PREVIEW-QA-2026-10-17.md). Longitudinal daily use and the owner-deferred real Stop/Resume test remain separate.

The two physical/restart questions were pending at this readiness checkpoint. No reboot, network interruption, extra AI session, cloud deployment or paid-resource action occurred during this readiness pass. At that point G3's real ChatGPT/Claude trial approval was separate and pending.

## Subsequent owner instruction and execution

The owner authorized using ChatGPT and continuing G2, then confirmed being away
from the Mac. The actual ChatGPT trial, controlled tunnel stall and lost-response
replay passed in the [continuation report](G2-CHATGPT-RECOVERY-2026-10-17.md).
No reboot was attempted; cellular confirmation and physical login remain
pending. Actual distinct Claude authentication and physical human G3 acceptance
are still separate open criteria.

## Latest owner deferral

The owner subsequently said: “Okay let’s defer G2 again I’m not at the mac.”
G2 is deferred again, with all completed evidence and the reboot checkpoint
preserved. No further G2 acceptance test or reboot will run until the owner
resumes it. See [current project status](PROJECT-STATUS.md).
