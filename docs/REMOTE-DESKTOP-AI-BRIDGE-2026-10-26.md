# SCOPE-061 — AI screen and UI bridge on an online computer

This is an isolated source checkpoint from `031d269b9662bb80e0ffc5bde4f5a784d09507bb`. It adds two authenticated cloud MCP tools to the existing Personal Commands hub:

- `remote.desktop.observe` selects one online device ID and calls its native `ui.snapshot` followed by `screen.capture`. The original PNG is an MCP image block when it fits the native inline limit. Otherwise the result keeps the native SHA-256 and `filesystem.read` continuation. The caller chooses a path inside that computer's existing allowed roots; the screenshot remains at that path until the owner removes it. The snapshot and image are sequential, not an atomic frame.
- `remote.desktop.act` accepts only named `ui.*` input tools on that same online device. It requires `expectedApp`; Windows also requires `expectedPid` and `expectedWindowNumber` obtained from a fresh native snapshot. The existing device runtime still enforces Full/Restricted, Stop, Private and coordinate-click settings. The caller retains one `requestId` and reconciles unknown results with `devices.receipt`. Input delivery is never reported as completed application work.

The route does not use Tactical RMM or MeshCentral, does not select another computer when one is offline, and does not confer administrator privileges. An independent Mesh browser cannot prove a stopped/offline computer's current owner controls from a stale hub heartbeat; AI input through that path remains unqualified. Human-initiated provider recovery is a separate workstream.

## Adversarial review

The initial proposal reused direct native screen/UI tools but risked describing input acknowledgement as a verified effect and omitting Windows PID/window binding. The implementation now requires those Windows identifiers and reports `NATIVE_TOOL_RESULT_ONLY` or `NATIVE_ERROR_OUTCOME_UNVERIFIED`. It also distinguishes a native capture that exceeds the inline limit from an image delivered to the model. Tests inject offline, revoked, missing-capability, Private, Stop, invalid-tool, missing-target, pending-receipt, and oversized-image cases. These cases do not establish that an installed ChatGPT connection has refreshed its MCP tool catalog.

## Verification and open gates

The new six MCP tests exercise the actual JSON-RPC `tools/list` and `tools/call` server route with a disposable store. The [complete cloud suite](evidence/2026-10-26/remote-desktop-ai-bridge/cloud-test.log) passed 293 with 12 explicit skips and zero failures on macOS Node 26. The [roadmap integrity check](evidence/2026-10-26/remote-desktop-ai-bridge/roadmap-check.log) and [14 targeted roadmap tests](evidence/2026-10-26/remote-desktop-ai-bridge/roadmap-tests.log) passed. This change has no native agent code. Live native `screen.capture` was independently observed through the existing Windows 10 connection, but the new MCP route has not been published or invoked from ChatGPT. Its target behavior, image rendering, stored-screenshot cleanup, and result readback still require installed acceptance. No cloud service, Mesh agent, owner setting or production computer was changed by this checkpoint.
