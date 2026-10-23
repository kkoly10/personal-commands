# Browser continuation — October 23, 2026

Scope SCOPE-041 resumes B1 at source 55d7162f4faab70801bc53dbbd8ffff0cb464954. SCOPE-040 remains reserved for the separate authentication branch. Preserve the installed f6ed05c native repairs, Full preference, B0 journals and fixed-device MCP contracts. All qualification is local Windows/Mac or the actual temporary DigitalOcean VM; GitHub CI is not an acceptance dependency.

## Recommendation and pre-implementation adversarial pass

Use the existing managed Chromium engine for both computers and a browser-only Linux worker. Add an MCP App resource and one explicit executor interface. Stream viewport JPEG over an outbound HTTPS/WSS connection as the first qualified media profile. This avoids exposing laptop localhost and keeps frames out of SQL/device receipts. WebRTC, audio, whole-desktop streaming and automatic cross-device profile recovery remain separate gates.

The owner approved a disposable NYC1 Ubuntu 24.04 Basic/Regular 2 vCPU, 2 GB worker at $0.027/hour ($18/month cap), without paid add-ons, and its dedicated public SSH key. Delete the test VM after verification; power-off is not cleanup. Provider resource 612072013 was created once and reconciled through its actual detail page. The key is private local output, never a source artifact. Billing activation supersedes the historical account blocker.

| Attack | Expected behavior / implementation requirement |
| --- | --- |
| Cloud selected while a local device is offline | Resolve the explicit executor; never redirect a fixed-device command or silently reuse another profile. |
| Chat iframe cannot reach laptop loopback | Agent opens outbound WSS to an operator-configured relay. No model-selected relay/CDP endpoint. |
| Frame flooding or slow viewer | Bounded payload/backpressure and latest-frame delivery; no SQL frames or recordings. |
| Model asserts human or obtains a viewer token in text | Only authenticated relay viewer traffic enters the existing runtime human adapter. Viewer authority stays in MCP `_meta`; visibility alone grants nothing. |
| Wrong role, target, expired or replayed relay ticket | Signed, short-lived, role/channel/session/device-bound tickets. One agent/viewer per channel. No owner/provider credential in widget or worker. |
| Human takeover, disconnect, Stop or target change during queued input | Existing runtime fences, generation-bound v2 input and release of held input. Disconnect retains human control until explicit handback. |
| Worker crash after a website effect | Preserve native durable receipts; no automatic replay or claimed cross-device recovery. |
| Cloud works but chat host lacks new tools/resource | Record separate protocol and actual host acceptance. Refresh is host-owned. |
| Linux starts only with sandbox disabled | Fail qualification; run Chromium as an unprivileged OS user with sandbox enabled. |
| Lost provider creation reply | Read the concrete provider inventory before another create. Delete only this owned disposable resource after saving bounded evidence. |

The existing development viewer uses fixture human identities and is not a production authentication path. The continuation must use ClientRegistry/AgentRuntime verification, retain native ownership checks and exercise the actual Linux browser. No OpenAI inference API is needed for this transport.

## Implementation, second pass and verification

Research: [MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/), [OpenAI UI bridge](https://developers.openai.com/plugins/build/chatgpt-ui), [Google signed Linux packages](https://www.google.com/linuxrepositories/), [DigitalOcean pricing](https://www.digitalocean.com/pricing/droplets). The WSS fallback uses the same CDP viewport as semantic tools; a separate X display would show the wrong headed browser. The temporary 2 GB worker admits one managed session. This is a development admission limit, not measured commercial capacity.

Second pass findings (all scoped to SCOPE-041):

- BC-01 / CODE_DEFECT / P1 / REMOTE-04: disconnect while takeover waited for an old action left `controller=transitioning`. Preserved failing `viewer-transition-red.tap`; retain the human owner, bump epoch, invalidate refs and release input on disconnect or failed transition. Regression and actual runtime/relay tests pass in `lifecycle-green.tap`.
- BC-02 / INTEGRATION_GAP / P1 / CONN-01: Windows platform availability omitted the new portable viewer connector. Actual runtime test failed before relay attach. Add the exact shared tool; the real runtime/Chromium/relay test then passed. Mac and Linux qualification remain separate.
- BC-03 / CODE_DEFECT / P2 / REMOTE-03: advertising a connector name alone would enable an unconfigured local viewer and could open an orphan session. Probe actual native executor media configuration before presenting readiness/opening. Preserve exact device and fail without substitution.
- BC-04 / CODE_DEFECT / P2 / QA-02: URL pathname conversion retained `%20` in a Windows build directory; use `fileURLToPath`. Insert bundled script through a replacement callback so literal `$` replacement sequences cannot corrupt the resource.
- BC-05 / INTEGRATION_GAP / P1 / FS-8: a pending opening must retain device/request receipt identity. Preserve unknown outcomes for read-only reconciliation; never invent another logical operation. The UI retains its opening request until reconciled.
- BC-06 / DEPENDENCY / P2 / QA-02: the existing Zod 4.6.5 pin has the published constrained-collection memory advisory. Pin the compatible 4.6.7 patch in agent/cloud and preserve the existing lockfiles. Both dependency audits now report zero vulnerabilities; this is not a repository-wide security claim.
- BC-07 / CODE_DEFECT / P1 / PRIV-01: review of the human adapter found that hashing a public constant for a registry-only identity accidentally made that constant an ordinary HTTP bearer credential. The actual registry authentication regression fails in `viewer-identity-red.tap`. Generate an unpredictable digest with no issued raw credential, retain opaque internal proof verification and durable revocation, and re-run actual relay/human tests. This candidate was not installed or published with that defect.
- BC-08 / CODE_DEFECT / P2 / QA-02: actual Linux archive verification failed the UI build check even though the same build ran on Windows. A dependency template includes literal CRLF that Git normalized in the committed bundle. Normalize bundle line endings before embedding and declare JS/CSS LF attributes; re-test the real archive rather than accepting a locally rebuilt replacement as source-bound proof.

The cloud candidate suite passes 93 with 11 explicit skips at this implementation checkpoint, including real Windows Chromium/relay Unicode, one independently observed server write, handback, reconnect with human ownership retained, Stop, real WebSocket role/session/replay/origin checks and actual MCP structured/hidden metadata/resource reads. This is not yet installed acceptance, actual Linux, HTTPS-over-Internet, ChatGPT/Claude host or mobile qualification. Those checks and provider cleanup are still in progress.
